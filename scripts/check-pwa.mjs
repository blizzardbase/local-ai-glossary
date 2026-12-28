// Checks the claims that make this installable, by reading the real files
// rather than by asserting them. Every one of these fails quietly in a browser,
// which is exactly why they are checked here.
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";

const root = path.resolve(import.meta.dirname, "..");
const pub = path.join(root, "public");
const read = (p) => fs.readFileSync(path.join(pub, p), "utf8");
const exists = (p) => fs.existsSync(path.join(pub, p.replace(/^\//, "")));

let fails = 0;
const ok = (label, good, detail) => {
  if (good) console.log(`ok   ${label}`);
  else { console.error(`FAIL ${label}${detail ? ": " + detail : ""}`); fails++; }
};

const html = read("index.html");

// 1. Every local asset the shell references must exist.
const refs = [...html.matchAll(/(?:href|src)="(\/[^"]+)"/g)].map((m) => m[1]);
const missing = refs.filter((r) => !exists(r));
ok(`shell references ${refs.length} local files, all present`, missing.length === 0, missing.join(", "));

// 2. The iPhone install path needs these exact tags.
ok("manifest is linked", /<link rel="manifest" href="\/manifest.webmanifest">/.test(html));
ok("apple-mobile-web-app-capable is set", /name="apple-mobile-web-app-capable" content="yes"/.test(html));
ok("apple-touch-icon is set", /rel="apple-touch-icon"/.test(html));
ok("viewport is mobile ready", /width=device-width/.test(html) && /viewport-fit=cover/.test(html));
ok("theme-color covers both schemes",
  (html.match(/name="theme-color"/g) || []).length === 2);

// 3. The manifest must be valid and every icon it names must exist.
let mf;
try { mf = JSON.parse(read("manifest.webmanifest")); } catch (e) { ok("manifest parses", false, e.message); }
if (mf) {
  ok("manifest parses", true);
  ok("manifest is standalone", mf.display === "standalone", mf.display);
  ok("manifest has start_url and scope", mf.start_url === "/" && mf.scope === "/");
  const badIcons = (mf.icons || []).filter((i) => !exists(i.src));
  ok(`manifest names ${(mf.icons || []).length} icons, all present`, badIcons.length === 0,
    badIcons.map((i) => i.src).join(", "));
  ok("manifest has a maskable icon",
    (mf.icons || []).some((i) => i.purpose === "maskable"));
  ok("manifest has a 512 icon", (mf.icons || []).some((i) => i.sizes === "512x512"));
}

// 4. The service worker must precache the shell AND the whole term database,
//    which is what makes it work with no signal.
const origin = "https://glossary.example";
const listeners = {};
const cache = { match: async (request) => typeof request === "string" ? request : request.url };
const deleted = [];
let claimed = false;
const worker = {
  URL,
  Request: function (url) { this.url = new URL(url, origin).href; },
  self: {
    location: { origin },
    addEventListener: (type, callback) => { listeners[type] = callback; },
    clients: { claim: async () => { claimed = true; } }
  },
  caches: {
    open: async () => cache,
    keys: async () => [worker.VERSION, "glossary-v0", "other-app-v1", "other-glossary-v1"],
    delete: async (name) => { deleted.push(name); }
  },
  fetch: async () => { throw new Error("offline"); }
};
vm.runInNewContext(read("sw.js"), worker);
const shell = worker.SHELL;
const swMissing = shell.filter((p) => p !== "/" && !exists(p));
ok(`service worker precaches ${shell.length} paths, all present`, swMissing.length === 0, swMissing.join(", "));
ok("service worker precaches the term database", shell.includes("/data/terms.json"));
await new Promise((resolve) => listeners.activate({ waitUntil: resolve }));
ok("service worker deletes only obsolete glossary caches",
  deleted.length === 1 && deleted[0] === "glossary-v0", deleted.join(", "));
ok("service worker claims clients on activate", claimed);

function responseFor(url, mode, method = "GET") {
  let response;
  listeners.fetch({
    request: { url: new URL(url, origin).href, mode, method },
    respondWith: (result) => { response = result; }
  });
  return response;
}

ok("service worker leaves unrelated same-origin navigation alone", !responseFor("/another-app", "navigate"));
ok("service worker leaves unrelated same-origin assets alone", !responseFor("/other.js", "cors"));
ok("service worker never intercepts the API routes",
  !responseFor("/api/ask", "navigate") && !responseFor("/api/ask", "cors"));
ok("service worker leaves other origins and non-GET requests alone",
  !responseFor("https://other.example/app.js", "cors") && !responseFor("/index.html", "navigate", "POST"));
ok("service worker serves both glossary navigation routes offline",
  await responseFor("/", "navigate") === "/index.html"
  && await responseFor("/index.html", "navigate") === "/index.html");
ok("service worker serves glossary assets offline",
  await responseFor("/data/terms.json", "cors") === origin + "/data/terms.json");
ok("service worker leaves navigation to an asset alone", !responseFor("/data/terms.json", "navigate"));

// 5. The offline payload has to be small enough to store on a phone.
let bytes = 0;
for (const p of shell) {
  const f = p === "/" ? "index.html" : p.replace(/^\//, "");
  if (exists(f)) bytes += fs.statSync(path.join(pub, f)).size;
}
ok(`offline payload is ${(bytes / 1024).toFixed(0)} KB, under 2 MB`, bytes < 2 * 1024 * 1024);

// 6. Icons must be real PNGs of the size they claim.
for (const f of fs.readdirSync(path.join(pub, "icons"))) {
  const buf = fs.readFileSync(path.join(pub, "icons", f));
  const isPng = buf.slice(1, 4).toString() === "PNG";
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  const claimed = parseInt(f.match(/(\d+)\.png$/)?.[1] ?? "0", 10);
  ok(`${f} is a ${w}x${h} PNG`, isPng && w === claimed && h === claimed, `${w}x${h}`);
}

// 7. The dark theme must not be defined only inside a media query.
const css = read("styles.css");
ok("light palette is on bare :root", /:root\s*\{[^}]*--ground:/.test(css));
ok("dark palette is guarded so a light override still wins",
  /:root:not\(\[data-theme="light"\]\)/.test(css));
ok("body paints its own background", /html,\s*body\s*\{[^}]*background:\s*var\(--ground\)/.test(css));

console.log(fails ? `\n${fails} failure(s)` : "\nall PWA checks pass");
process.exit(fails ? 1 : 0);
