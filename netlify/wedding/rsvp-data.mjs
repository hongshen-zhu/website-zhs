const eventNames = {
  party: "\u5A5A\u524D\u6D3E\u5BF9",
  ceremony: "\u7ED3\u5A5A\u4EEA\u5F0F",
  lunch: "\u7B80\u5355\u5348\u5BB4"
};
const eventIds = Object.keys(eventNames);
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
function singleLine(value, max) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (Array.from(trimmed).length > max || /[\u0000-\u001f\u007f]/u.test(trimmed)) return null;
  return trimmed;
}
function parseRsvp(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: "\u56DE\u6267\u683C\u5F0F\u6709\u8BEF\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5\u3002" };
  }
  const data = input;
  if (typeof data.requestId !== "string" || !uuid.test(data.requestId)) {
    return { error: "\u56DE\u6267\u7F16\u53F7\u6709\u8BEF\uFF0C\u8BF7\u5237\u65B0\u540E\u91CD\u8BD5\u3002" };
  }
  const name = singleLine(data.name, 60);
  if (!name) return { error: "\u8BF7\u586B\u5199\u79F0\u547C\uFF0C\u6700\u591A 60 \u4E2A\u5B57\u3002" };
  if (!Array.isArray(data.events) || data.events.length > eventIds.length || !data.events.every((id) => eventIds.includes(id)) || new Set(data.events).size !== data.events.length) {
    return { error: "\u8BF7\u9009\u62E9\u9080\u8BF7\u51FD\u4E2D\u5217\u51FA\u7684\u6D3B\u52A8\u3002" };
  }
  const events = eventIds.filter((id) => data.events.includes(id));
  if (typeof data.plusOne !== "boolean" || data.plusOne && !events.length) {
    return { error: "\u8BF7\u786E\u8BA4\u51FA\u5E2D\u6D3B\u52A8\u548C\u540C\u884C\u4EBA\u6570\u3002" };
  }
  const guestName = data.plusOne ? singleLine(data.guestName, 60) : "";
  if (guestName === null || data.plusOne && !guestName) {
    return { error: "\u8BF7\u586B\u5199\u540C\u884C\u5BBE\u5BA2\u7684\u79F0\u547C\uFF0C\u6700\u591A 60 \u4E2A\u5B57\u3002" };
  }
  const origin = singleLine(data.origin, 100);
  if (origin === null || events.length > 0 && !origin) {
    return { error: "\u8BF7\u586B\u5199\u51FA\u53D1\u5730\uFF0C\u6700\u591A 100 \u4E2A\u5B57\u3002" };
  }
  return { value: { requestId: data.requestId.toLowerCase(), name, events, plusOne: data.plusOne, guestName, origin } };
}
export {
  eventIds,
  eventNames,
  uuid as requestIdPattern,
  parseRsvp
};
