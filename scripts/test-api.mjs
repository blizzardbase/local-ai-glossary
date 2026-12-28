// Exercises the Ask AI handler in process, with fake request and
// response objects. It never reaches the network: fetch is replaced for the
// one case that would call Anthropic.
import askHandler from "../api/ask.js";

let fails = 0;
const ok = (label, good, detail) => {
  if (good) console.log(`ok   ${label}`);
  else { console.error(`FAIL ${label}${detail ? ": " + detail : ""}`); fails++; }
};

function fakeRes() {
  const r = { code: 0, body: null, headers: {} };
  r.setHeader = (k, v) => { r.headers[k] = v; };
  r.status = (c) => { r.code = c; return r; };
  r.json = (b) => { r.body = b; return r; };
  return r;
}

function fakeReq(method, body, ip = "1.2.3.4") {
  return { method, body, headers: { "x-forwarded-for": ip }, socket: {} };
}

async function call(handler, req) {
  const res = fakeRes();
  await handler(req, res);
  return res;
}

// ---------- /api/ask ----------

const savedKey = process.env.ANTHROPIC_API_KEY;
delete process.env.ANTHROPIC_API_KEY;

let r = await call(askHandler, fakeReq("GET", {}));
ok("ask refuses GET", r.code === 405, String(r.code));

r = await call(askHandler, fakeReq("POST", { term: "vLLM" }, "a"));
ok("ask fails gracefully with no key", r.code === 503 && /ANTHROPIC_API_KEY/.test(r.body.error), JSON.stringify(r.body));
ok("ask never caches", r.headers["Cache-Control"] === "no-store");

process.env.ANTHROPIC_API_KEY = "test-not-a-real-key";
r = await call(askHandler, fakeReq("POST", { term: "" }, "b"));
ok("ask rejects an empty term", r.code === 400, String(r.code));

r = await call(askHandler, fakeReq("POST", "{\"term\":\"\"}", "c"));
ok("ask parses a string body", r.code === 400, String(r.code));

// Rate limit: the sixth request in one window from one address is refused.
let last;
for (let i = 0; i < 6; i++) last = await call(askHandler, fakeReq("POST", { term: "" }, "flood"));
ok("ask rate limits the sixth request in a window", last.code === 429, String(last.code));

// A different address is unaffected by that flood.
r = await call(askHandler, fakeReq("POST", { term: "" }, "other"));
ok("ask rate limit is per address", r.code === 400, String(r.code));

// The request sent upstream, with fetch faked.
const realFetch = globalThis.fetch;
let sent;
globalThis.fetch = async (url, init) => {
  sent = JSON.parse(init.body);
  return { ok: true, json: async () => ({ content: [{ type: "text", text: '{"term":"x","short":"A thing.","why":""}' }] }) };
};
r = await call(askHandler, fakeReq("POST", { term: "x" }, "upstream"));
globalThis.fetch = realFetch;
ok("ask returns a labelled answer", r.code === 200 && r.body.generated === true, JSON.stringify(r.body));
ok("ask sends no sampling setting", sent && !("temperature" in sent));
ok("ask turns thinking off", sent?.thinking?.type === "disabled");

if (savedKey) process.env.ANTHROPIC_API_KEY = savedKey;
else delete process.env.ANTHROPIC_API_KEY;

console.log(fails ? `\n${fails} failure(s)` : "\nall API tests pass");
process.exit(fails ? 1 : 0);
