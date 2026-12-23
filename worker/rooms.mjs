/*
 * AI 即時遊玩的房間。每個房間是一個 Durable Object，操作依序處理，再推送給所有觀看者。
 *
 *   POST /api/rooms            開房 { level }，回傳 { id, key }；key 只會出現這一次
 *   GET  /api/rooms/:id        目前的盤面（給 AI 看）；用 WebSocket 連線就是觀戰
 *   POST /api/rooms/:id/moves  操作 { move, note }，要附 X-Play-Key
 */
import E from '../js/engine.js';
import G from '../js/game.js';
import { Refusal, answer, cleanText, json, readBody, sha256 } from './http.mjs';

const DAILY_ROOMS = 100; // 全站每天最多開幾個房間，保護和網站共用的免費額度
const MAX_ACTIONS = 500; // 一個房間最多操作幾次，復原和重新開始也算
const MAX_VIEWERS = 50;
const MAX_NOTE = 200;
const KEEP = 30 * 24 * 60 * 60 * 1000; // 開房 30 天後刪除

const newId = () => crypto.randomUUID().replaceAll('-', '');

async function openRoom(request, env, ip) {
  if (!(await env.WRITE_LIMIT.limit({ key: ip })).success) throw new Refusal(429, '操作太頻繁了，請過一分鐘再試。');
  const { level: data } = await readBody(request);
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

  const today = new Date().toISOString().slice(0, 10);
  const { meta } = await env.DB
    .prepare(`INSERT INTO daily_rooms (day, opened) VALUES (?, 1) ON CONFLICT (day) DO UPDATE SET opened = opened + 1 WHERE opened < ${DAILY_ROOMS}`)
    .bind(today).run();
  if (!meta.changes) throw new Refusal(429, '今天全站的 AI 房間名額已經用完了，請在台灣時間早上 8 點之後再試。');

  const id = newId().slice(0, 16);
  const key = newId();
  const made = await env.ROOMS.get(env.ROOMS.idFromName(id)).fetch('https://room/', {
    method: 'PUT', body: JSON.stringify({ level, keyHash: await sha256(key) }),
  });
  if (!made.ok) throw new Error('開房失敗');
  return json({ id, key }, 201);
}

/** 處理 /api/rooms 底下的網址；不屬於這裡的回傳 null。 */
export async function routeRooms(request, env) {
  const match = /^\/api\/rooms(?:\/([0-9a-f]{16})(\/moves)?)?$/.exec(new URL(request.url).pathname);
  if (!match) return null;
  const [, id, moves] = match;
  const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (request.method !== (id && !moves ? 'GET' : 'POST')) throw new Refusal(405, '不支援這個操作。');
  if (!id) return openRoom(request, env, ip);
  if (!(await env.PLAY_LIMIT.limit({ key: moves ? `${id} ${ip}` : ip })).success) {
    throw new Refusal(429, '太頻繁了，每分鐘最多 60 次，請稍後再試。');
  }
  return env.ROOMS.get(env.ROOMS.idFromName(id)).fetch(request);
}

export class Room {
  constructor(ctx) {
    this.ctx = ctx;
    this.kv = ctx.storage.kv;
    // 閒置時會休眠，記憶體會清空，連線還在；醒來就從紀錄重播。沒開過的房間不會寫入任何東西。
    this.room = this.kv.get('room'); // { level, keyHash }
    this.log = this.room ? this.kv.get('log') : []; // [{ move, note, at }]
    if (this.room) {
      this.game = G.create(this.room.level);
      for (const { move } of this.log) G.act(this.game, move);
    }
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // 不用醒來就能回應
  }

  fetch(request) {
    return answer(async () => {
      if (request.method === 'PUT') return this.open(await request.json());
      if (!this.room) throw new Refusal(404, '找不到這個房間。房間會在 30 天後刪除。');
      if (request.method === 'POST') return this.play(request);
      if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') return this.watch();
      return json(this.view());
    });
  }

  open({ level, keyHash }) {
    this.room = { level, keyHash };
    this.log = [];
    this.game = G.create(level);
    this.kv.put('room', this.room);
    this.kv.put('log', this.log);
    this.ctx.storage.setAlarm(Date.now() + KEEP);
    return json({});
  }

  view() {
    const view = G.describe(this.game);
    const actionsLeft = MAX_ACTIONS - this.log.length;
    if (!actionsLeft && view.status !== 'won') view.status = 'ended';
    return { ...view, actionsLeft };
  }

  async play(request) {
    if (await sha256(request.headers.get('X-Play-Key') || '') !== this.room.keyHash) throw new Refusal(403, '操作密碼不對。');
    const { move, note } = await readBody(request);
    // 從這裡開始沒有 await，同時送來的操作不會互相插隊
    if (this.log.length >= MAX_ACTIONS) throw new Refusal(409, `這個房間的 ${MAX_ACTIONS} 次操作已經用完了。`);
    const problem = G.act(this.game, move);
    if (problem) throw new Refusal(422, problem);
    const entry = { move, note: cleanText(note, MAX_NOTE), at: Date.now() };
    this.log.push(entry);
    this.kv.put('log', this.log);
    this.send(this.ctx.getWebSockets(), { index: this.log.length - 1, entry });
    return json(this.view());
  }

  watch() {
    if (this.ctx.getWebSockets().length >= MAX_VIEWERS) throw new Refusal(503, '觀看的人數已滿。');
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    this.send([server], { level: this.room.level, log: this.log, maxActions: MAX_ACTIONS });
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

  async alarm() {
    for (const ws of this.ctx.getWebSockets()) ws.close(1000, '房間已經到期');
    await this.ctx.storage.deleteAll();
    this.room = undefined;
  }
}
