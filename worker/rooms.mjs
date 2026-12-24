/*
 * AI 即時遊玩的房間。每個房間是一個 Durable Object，操作依序處理，再推送給所有觀看者。
 *
 *   POST   /api/rooms            開房 { level, public }，回傳 { id, key }；key 只會出現這一次
 *   GET    /api/rooms?...        直播紀錄，見 records.mjs
 *   GET    /api/rooms/:id        目前的盤面（給 AI 看）；用 WebSocket 連線就是觀戰
 *   POST   /api/rooms/:id/ready  AI 讀完規則後送出 { model }，這時才給地圖並開始計時
 *   POST   /api/rooms/:id/moves  操作 { move, note }；和 ready 一樣要附 X-Play-Key
 *   PATCH  /api/rooms/:id        開房的人更正 { model, public }，要附 X-Author-Key
 *   DELETE /api/rooms/:id
 */
import E from '../js/engine.js';
import G from '../js/game.js';
import { Refusal, answer, authorKey, cleanText, json, readBody, sha256 } from './http.mjs';
import { KEEP, listRecords } from './records.mjs';
import { submitRoom } from './solutions.mjs';

const DAILY_ROOMS = 100; // 全站每天最多開幾個房間，保護和網站共用的免費額度
const MAX_ACTIONS = 500; // 一個房間最多操作幾次，復原和重新開始也算
const MAX_VIEWERS = 50;
const MAX_NOTE = 200;
const MAX_MODEL = 40;
const SYNC = 60 * 1000; // 遊玩途中最多多久更新一次紀錄列表

const newId = () => crypto.randomUUID().replaceAll('-', '');
const roomOf = (env, id) => env.ROOMS.get(env.ROOMS.idFromName(id));

async function openRoom(request, env) {
  const owner = await authorKey(request, false);
  const { level: data, public: listed = true } = await readBody(request);
  let level;
  try {
    level = E.parseLevel(data);
  } catch (err) {
    throw new Refusal(400, err.message);
  }
  level.name = cleanText(data.name, 60) || '未命名關卡';
  const error = E.check(level).find((i) => i.level === 'error');
  if (error) throw new Refusal(422, error.text);
  if (E.start(level).won) throw new Refusal(422, '這個關卡一開始就已經通關了。');

  const now = Date.now();
  const { meta } = await env.DB
    .prepare(`INSERT INTO daily_rooms (day, opened) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET opened = opened + 1 WHERE opened < ${DAILY_ROOMS}`)
    .bind(new Date(now).toISOString().slice(0, 10)).run();
  if (!meta.changes) throw new Refusal(429, '今天全站的 AI 房間名額已經用完了，請在台灣時間早上 8 點之後再試。');

  const id = newId().slice(0, 16);
  const key = newId();
  const made = await roomOf(env, id).fetch('https://room/', {
    method: 'PUT', body: JSON.stringify({ id, level, keyHash: await sha256(key), expires: now + KEEP }),
  });
  if (!made.ok) throw new Error('開房失敗');
  const hash = await sha256(JSON.stringify({ floor: level.floor, objects: level.objects, fences: level.fences }));
  await env.DB
    .prepare('INSERT INTO rooms (id, owner, public, level_name, level_hash, created_at, last_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(id, owner, listed === false ? 0 : 1, level.name, hash, now, now).run();
  return json({ id, key }, 201);
}

/** 開房的人更正模型名稱、切換公開，或刪除。 */
async function manageRoom(request, env, id) {
  const key = await authorKey(request, true);
  const row = await env.DB.prepare('SELECT owner FROM rooms WHERE id = ?').bind(id).first();
  if (!row) throw new Refusal(404, '找不到這筆紀錄，可能已經被刪除了。');
  if (row.owner !== key) throw new Refusal(403, '只有開房的人可以修改這筆紀錄。');
  if (request.method === 'DELETE') {
    await roomOf(env, id).fetch('https://room/', { method: 'DELETE' });
    await env.DB.prepare('DELETE FROM rooms WHERE id = ?').bind(id).run();
    return json({ id });
  }
  const { model, public: listed } = await readBody(request);
  if (model !== undefined) {
    const res = await roomOf(env, id).fetch('https://room/', { method: 'PATCH', body: JSON.stringify({ model }) });
    if (!res.ok) return res;
  }
  if (typeof listed === 'boolean') await env.DB.prepare('UPDATE rooms SET public = ? WHERE id = ?').bind(listed ? 1 : 0, id).run();
  return json({ id });
}

/** 處理 /api/rooms 底下的網址；不屬於這裡的回傳 null。 */
export async function routeRooms(request, env) {
  const url = new URL(request.url);
  const match = /^\/api\/rooms(?:\/([0-9a-f]{16})(\/moves|\/ready)?)?$/.exec(url.pathname);
  if (!match) return null;
  const [, id, play] = match;
  const { method } = request;
  if (!(play ? ['POST'] : id ? ['GET', 'PATCH', 'DELETE'] : ['GET', 'POST']).includes(method)) throw new Refusal(405, '不支援這個操作。');

  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!play && method !== 'GET') {
    if (!(await env.WRITE_LIMIT.limit({ key: ip })).success) throw new Refusal(429, '操作太頻繁了，請過一分鐘再試。');
    return id ? manageRoom(request, env, id) : openRoom(request, env);
  }
  if (!(await env.PLAY_LIMIT.limit({ key: play ? `${id} ${ip}` : ip })).success) {
    throw new Refusal(429, '太頻繁了，每分鐘最多 60 次，請稍後再試。');
  }
  return id ? roomOf(env, id).fetch(request) : listRecords(request, env, url);
}

export class Room {
  constructor(ctx, env) {
    this.ctx = ctx;
    this.env = env;
    this.kv = ctx.storage.kv;
    // 閒置時會休眠，記憶體會清空，連線還在；醒來就從紀錄重播。沒開過的房間不會寫入任何東西。
    // room = { id, level, keyHash, expires, readyAt, model, aiModel, misses, pending, syncAt }
    //   pending 是上一個成功的操作之後失敗了幾次；syncAt 是預定更新紀錄列表的時間
    // 加入計時之前開的房間只有 level 和 keyHash：不用 ready 就能玩，也不在紀錄列表裡
    this.room = this.kv.get('room');
    this.log = this.room ? this.kv.get('log') : []; // [{ move, note, at, misses }]
    if (this.room) {
      this.game = G.create(this.room.level);
      for (const { move } of this.log) G.act(this.game, move);
    }
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // 不用醒來就能回應
  }

  get waiting() {
    return Boolean(this.room.id && !this.room.readyAt);
  }

  fetch(request) {
    return answer(async () => {
      const { method } = request;
      if (method === 'PUT') return this.open(await request.json());
      if (!this.room) throw new Refusal(404, '找不到這個房間。它可能已經被刪除，或超過 30 天了。');
      if (method === 'DELETE') return this.remove('這場直播已經刪除');
      if (method === 'PATCH') return this.rename(await request.json());
      if (method === 'POST') {
        if (await sha256(request.headers.get('X-Play-Key') || '') !== this.room.keyHash) throw new Refusal(403, '操作密碼不對。');
        const body = await readBody(request);
        return new URL(request.url).pathname.endsWith('/ready') ? this.ready(body) : this.play(body);
      }
      if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') return this.watch();
      return json(this.view());
    });
  }

  open(room) {
    this.room = { ...room, misses: 0, pending: 0 };
    this.log = [];
    this.game = G.create(room.level);
    this.kv.put('room', this.room);
    this.kv.put('log', this.log);
    this.ctx.storage.setAlarm(room.expires);
    return json({});
  }

  /** AI 看到的盤面。準備好之前不能透露任何和關卡有關的事。 */
  view() {
    if (this.waiting) return { status: 'waiting', message: '讀完規則後，請送出 ready 和你的模型名稱，才會收到地圖並開始計時。' };
    const view = G.describe(this.game);
    const actionsLeft = MAX_ACTIONS - this.log.length;
    if (!actionsLeft && view.status !== 'won') view.status = 'ended';
    return { ...view, actionsLeft };
  }

  /** 給觀看者的完整內容。now 用來校正觀看者裝置的時鐘。 */
  hello() {
    const { level, readyAt, model, aiModel, misses, pending } = this.room;
    return this.waiting ? { waiting: true }
      : { level, log: this.log, maxActions: MAX_ACTIONS, readyAt, model, aiModel, misses, pending, now: Date.now() };
  }

  async ready({ model }) {
    if (!this.waiting) return json(this.view()); // 重送不會重新計時
    const name = cleanText(model, MAX_MODEL);
    if (!name) throw new Refusal(400, '請在 model 填寫你的模型名稱。');
    this.room.model = name;
    this.room.aiModel = name;
    this.room.readyAt = Date.now();
    this.kv.put('room', this.room);
    this.send(this.ctx.getWebSockets(), this.hello());
    await this.sync();
    return json(this.view());
  }

  async play({ move, note }) {
    if (this.waiting) throw new Refusal(409, this.view().message);
    // 從這裡到推送之間沒有 await，同時送來的操作不會互相插隊
    if (this.log.length >= MAX_ACTIONS) throw new Refusal(409, `這個房間的 ${MAX_ACTIONS} 次操作已經用完了。`);
    const over = G.now(this.game).won;
    const problem = G.act(this.game, move);
    if (problem) {
      if (!over && this.room.id) this.miss();
      throw new Refusal(422, problem);
    }
    const entry = { move, note: cleanText(note, MAX_NOTE), at: Date.now(), misses: this.room.pending || 0 };
    this.log.push(entry);
    this.kv.put('log', this.log);
    if (this.room.pending) {
      this.room.pending = 0;
      this.kv.put('room', this.room);
    }
    this.send(this.ctx.getWebSockets(), { index: this.log.length - 1, entry });
    const view = this.view();
    if (['won', 'ended'].includes(view.status)) await this.sync();
    else this.syncLater();
    if (view.status === 'won' && this.room.id) {
      await submitRoom(this.env, this.room.id, this.game.moves).catch((err) => console.error(err)); // 失敗不影響遊戲
    }
    return json(view);
  }

  miss() {
    this.room.misses++;
    this.room.pending++;
    this.kv.put('room', this.room);
    this.send(this.ctx.getWebSockets(), { misses: this.room.misses, pending: this.room.pending });
    this.syncLater();
  }

  async rename({ model }) {
    if (this.waiting) throw new Refusal(409, 'AI 還沒有開始，等它填好名稱再更正。');
    const name = cleanText(model, MAX_MODEL);
    if (!name) throw new Refusal(400, '請填寫模型名稱。');
    this.room.model = name;
    this.kv.put('room', this.room);
    this.send(this.ctx.getWebSockets(), { model: name });
    await this.sync();
    return json({});
  }

  // ---------- 紀錄列表 ----------

  /** 把目前的進度寫進 D1。失敗時不影響遊戲，稍後再試。 */
  async sync() {
    const { id, model, aiModel, misses, readyAt } = this.room;
    if (!id) return;
    const { status, steps } = this.view();
    try {
      await this.env.DB
        .prepare('UPDATE rooms SET model = ?, ai_model = ?, status = ?, steps = ?, actions = ?, misses = ?, ready_at = ?, last_at = ? WHERE id = ?')
        .bind(model, aiModel, status, steps, this.log.length, misses, readyAt, this.log.at(-1)?.at ?? readyAt, id).run();
    } catch (err) {
      console.error(err);
      this.syncLater();
    }
  }

  /** 每次操作都寫一次太浪費額度，所以集中起來，最多一分鐘寫一次。 */
  syncLater() {
    if (!this.room.id || this.room.syncAt > Date.now()) return;
    this.room.syncAt = Date.now() + SYNC;
    this.kv.put('room', this.room);
    this.ctx.storage.setAlarm(this.room.syncAt);
  }

  async alarm() {
    if (!this.room) return;
    if (!(this.room.expires > Date.now())) { // 舊房間沒有 expires，鬧鐘響就是到期
      if (this.room.id) await this.env.DB.prepare('DELETE FROM rooms WHERE id = ?').bind(this.room.id).run();
      await this.remove('房間已經到期');
      return;
    }
    this.room.syncAt = 0;
    this.kv.put('room', this.room);
    await this.ctx.storage.setAlarm(this.room.expires);
    await this.sync(); // 失敗時會把鬧鐘改早
  }

  async remove(reason) {
    this.room = undefined;
    this.log = [];
    for (const ws of this.ctx.getWebSockets()) ws.close(1000, reason);
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
    return json({});
  }

  // ---------- 觀戰 ----------

  watch() {
    if (this.ctx.getWebSockets().length >= MAX_VIEWERS) throw new Refusal(503, '觀看的人數已滿。');
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    this.send([server], this.hello());
    return new Response(null, { status: 101, webSocket: client });
  }

  send(sockets, message) {
    const text = JSON.stringify(message);
    for (const ws of sockets) {
      try {
        ws.send(text);
      } catch { /* 對方剛好斷線 */ }
    }
  }

  webSocketMessage(ws) {
    ws.close(1008, '觀戰連線不接受訊息');
  }

  webSocketClose(ws, code) {
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code);
    } catch { /* 已經關閉 */ }
  }
}
