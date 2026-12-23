/* 各個 API 共用的小工具。 */
const MAX_BODY = 32 * 1024;

export class Refusal extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export const json = (data, status = 200) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

/** 執行一個請求，把拒絕和意外都變成看得懂的 JSON。 */
export async function answer(handle) {
  try {
    return await handle();
  } catch (err) {
    if (err instanceof Refusal) return json({ error: err.message }, err.status);
    console.error(err);
    return json({ error: '伺服器發生問題，請稍後再試。' }, 500);
  }
}

export async function sha256(text) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** 瀏覽器自己產生的作者金鑰，換成資料庫裡存的雜湊。 */
export async function authorKey(request, required) {
  const key = request.headers.get('X-Author-Key') || '';
  if (/^[\w-]{32,64}$/.test(key)) return sha256(key);
  if (required) throw new Refusal(401, '缺少作者金鑰，請重新整理頁面再試。');
  return null;
}

/** 去掉控制字元與隱形的排版字元，並把連續空白縮成一個。 */
export const cleanText = (value, max) => (typeof value === 'string'
  ? [...value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replace(/\s+/g, ' ').trim()].slice(0, max).join('').trim() : '');

export async function readBody(request) {
  if (Number(request.headers.get('Content-Length')) > MAX_BODY) throw new Refusal(413, '資料太大了。');
  const text = await request.text();
  if (text.length > MAX_BODY) throw new Refusal(413, '資料太大了。');
  try {
    return Object(JSON.parse(text));
  } catch {
    throw new Refusal(400, '收到的資料不是有效的 JSON。');
  }
}
