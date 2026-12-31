import { createHash, timingSafeEqual } from "node:crypto";
import { eventIds, parseRsvp, requestIdPattern } from "./rsvp-data.mjs";

const prefix = "responses/";
const pageSize = 30;

function json(body, status = 200, extra = {}) {
  return Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", "X-Robots-Tag": "noindex, nofollow", ...extra },
  });
}

function adminAccess(request) {
  if (new URL(request.url).protocol !== "https:") return json({error: "请使用 HTTPS 登录。"}, 403);
  const password = process.env.WEDDING_ADMIN_PASSWORD;
  if (!password) return json({error: "请先在 Netlify 中设置新人后台密码。"}, 503);
  const auth = /^Basic ([a-z0-9+/]+={0,2})$/i.exec(request.headers.get("Authorization") ?? "");
  if (auth) {
    const decoded = Buffer.from(auth[1], "base64").toString("utf8");
    const colon = decoded.indexOf(":");
    const hash = createHash("sha256").update(decoded.slice(colon + 1)).digest();
    const expected = createHash("sha256").update(password).digest();
    if (timingSafeEqual(hash, expected) && colon > 0 && decoded.slice(0, colon) === "admin") return null;
  }
  return json({error: "请使用新人后台账号登录。"}, 401);
}

class InputError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

async function readJson(request, limit) {
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new InputError("请以 JSON 格式提交回执。", 415);
  }
  const reader = request.body?.getReader();
  if (!reader) throw new InputError("回执内容为空。");
  const chunks = [];
  let length = 0;
  while (true) {
    const {value, done} = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > limit) {
      await reader.cancel();
      throw new InputError("回执内容过长。", 413);
    }
    chunks.push(Buffer.from(value));
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", {fatal: true}).decode(Buffer.concat(chunks)));
  } catch {
    throw new InputError("回执格式有误。");
  }
}

function rowFrom(input, createdAt) {
  const parsed = parseRsvp(input);
  if (parsed.error) throw new InputError(parsed.error);
  const {requestId, name, events, plusOne, guestName, origin} = parsed.value;
  return {
    request_id: requestId, name,
    party: Number(events.includes("party")), ceremony: Number(events.includes("ceremony")), lunch: Number(events.includes("lunch")),
    plus_one: Number(plusOne), guest_name: guestName, origin, created_at: createdAt,
  };
}

async function storeOnce(store, row, importing) {
  const key = prefix + row.request_id;
  const {modified} = await store.setJSON(key, row, {onlyIfNew: true});
  if (modified) return true;
  const existing = await store.get(key, {type: "json"});
  const compare = Object.keys(row).filter(k => importing || k !== "created_at");
  if (!existing || !compare.every(k => existing[k] === row[k])) {
    throw new InputError("同一编号的回执已存在，内容不同。", 409);
  }
  return false;
}

function validTimestamp(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/.test(value)
    && Number.isFinite(Date.parse(value));
}

function normalizeSource(row) {
  if (!row || typeof row !== "object" || ![...eventIds,"plus_one"].every(k => [0,1].includes(row[k]))) {
    throw new InputError("导入的出席记录格式有误。");
  }
  if (!validTimestamp(row.created_at)) throw new InputError("导入的回执时间有误。");
  return rowFrom({
    requestId: row.request_id, name: row.name, events: eventIds.filter(k => row[k]),
    plusOne: row.plus_one === 1, guestName: row.guest_name, origin: row.origin,
  }, row.created_at);
}

async function readAdmin(store, url) {
  const page = Number(url.searchParams.get("page") ?? "1");
  const event = url.searchParams.get("event");
  if (!Number.isInteger(page) || page < 1 || page > 1000000) throw new InputError("页码无效。");
  if (event && !eventIds.includes(event)) throw new InputError("活动选项无效。");

  const listed = await store.list();
  const blobs = listed.blobs.filter(blob => blob.key.startsWith(prefix));
  const rows = [];
  for (let i = 0; i < blobs.length; i += 20) {
    const batch = blobs.slice(i, i + 20);
    const values = await Promise.all(batch.map(({key}) => store.get(key, {type: "json"})));
    for (const value of values) if (value) rows.push(value);
  }
  const summary = {responses: rows.length, absent: 0, party: 0, ceremony: 0, lunch: 0};
  for (const row of rows) {
    if (!eventIds.some(id => row[id])) summary.absent++;
    for (const id of eventIds) summary[id] += row[id] * (1 + row.plus_one);
  }
  const matches = rows.filter(row => !event || row[event] === 1);
  matches.sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at) || b.request_id.localeCompare(a.request_id));
  return {summary, page, pageSize, total: matches.length, rows: matches.slice((page-1)*pageSize, page*pageSize)};
}

export async function serveWedding(request, openStore) {
  const url = new URL(request.url);
  const {pathname} = url;
  if (pathname.startsWith("/wedding/api/admin/")) {
    const denial = adminAccess(request);
    if (denial) return denial;
  }
  try {
    if (pathname === "/wedding/api/rsvp" && request.method === "POST") {
      const row = rowFrom(await readJson(request, 4096), new Date().toISOString());
      const created = await storeOnce(openStore(), row, false);
      return json({ok: true}, created ? 201 : 200);
    }
    if (pathname === "/wedding/api/admin/responses" && request.method === "GET") {
      return json(await readAdmin(openStore(), url));
    }
    if (pathname === "/wedding/api/admin/responses" && request.method === "DELETE") {
      const body = await readJson(request, 512);
      if (typeof body?.request_id !== "string" || !requestIdPattern.test(body.request_id) || !validTimestamp(body.created_at)) {
        throw new InputError("回执编号或提交时间有误。");
      }
      const store = openStore();
      const key = prefix + body.request_id.toLowerCase();
      const row = await store.get(key, {type: "json"});
      if (!row) return json({ok: true, deleted: false});
      if (row.request_id !== body.request_id.toLowerCase() || row.created_at !== body.created_at) {
        throw new InputError("这份回执已有变化，请刷新后重新核对。", 409);
      }
      await store.delete(key);
      return json({ok: true, deleted: true});
    }
    if (pathname === "/wedding/api/admin/import" && request.method === "POST") {
      const body = await readJson(request, 32768);
      if (!Array.isArray(body?.rows) || body.rows.length < 1 || body.rows.length > 20) throw new InputError("每次可导入 1 至 20 份回执。");
      const rows = body.rows.map(normalizeSource);
      const store = openStore();
      let inserted = 0;
      for (const row of rows) if (await storeOnce(store, row, true)) inserted++;
      return json({ok: true, inserted, alreadyPresent: rows.length - inserted});
    }
    return json({error: "不支持的请求方式。"}, 405);
  } catch (error) {
    if (error instanceof InputError) return json({error: error.message}, error.status);
    return json({error: "暂时无法访问回执，请稍后重试。"}, 503);
  }
}
