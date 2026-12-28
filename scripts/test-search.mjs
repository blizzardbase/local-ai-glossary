// Runs the app's real search function against the real data, with no browser.
// The function is lifted out of public/app.js by name so the test cannot drift
// from a rewritten copy: if the source changes shape, this fails loudly.
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const src = fs.readFileSync(path.join(root, "public/app.js"), "utf8");
const db = JSON.parse(fs.readFileSync(path.join(root, "public/data/terms.json"), "utf8"));

function lift(name) {
  const start = src.indexOf(`  function ${name}(`);
  if (start === -1) throw new Error(`public/app.js no longer defines ${name}()`);
  let depth = 0, i = src.indexOf("{", start);
  const open = i;
  for (; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") { depth--; if (!depth) break; }
  }
  return src.slice(start, i + 1);
}

const sandbox = new Function(
  "db",
  `${["esc", "normalise", "buildIndex", "search", "highlight", "catName", "entryHtml"].map(lift).join("\n")}
   var byId = {};
   var openIds = {};
   var HL_A = "\\u0001", HL_B = "\\u0002";
   buildIndex();
   return { search: search, entryHtml: entryHtml };`
);
const { search, entryHtml } = sandbox(db);

let fails = 0;
function expect(label, ok, detail) {
  if (!ok) { console.error(`FAIL ${label}${detail ? ": " + detail : ""}`); fails++; }
  else console.log(`ok   ${label}`);
}

// 1. A partial word finds the family. This is the case in the brief.
const quant = search("quantiz");
expect("'quantiz' finds terms", quant.length >= 3, `${quant.length} results`);
expect("'quantiz' ranks Quantisation first", quant[0] && quant[0].id === "quantisation",
  quant[0] && quant[0].term);

// 2. Matching an alias, not the term name.
const gqa = search("GQA");
expect("alias 'GQA' finds grouped query attention",
  gqa.some((t) => t.id === "grouped-query-attention"), `${gqa.length} results`);
const tokenisation = search("tokenizer").find((t) => t.id === "tokenisation");
expect("tokenizer is shown as a search term for Tokenisation",
  tokenisation && entryHtml(tokenisation, "").includes('class="entryAka">Search terms <code>tokenizer</code>'));

// 3. Matching body text only.
const body = search("dead air");
expect("body text 'dead air' finds TTFT", body.some((t) => t.id === "ttft"),
  body.map((t) => t.id).join(","));

// 4. Exact name beats everything.
const decode = search("decode");
expect("'decode' ranks Decode first", decode[0] && decode[0].id === "decode",
  decode[0] && decode[0].term);

// 5. Two words must BOTH match.
const two = search("prefix cache");
expect("'prefix cache' narrows", two.length > 0 && two.length < 25, `${two.length} results`);

// 6. Punctuation in a query does not break it.
expect("'llama.cpp' finds the engine",
  search("llama.cpp").some((t) => t.id === "llama-cpp"));
expect("'fp8_e4m3' finds the format",
  search("fp8_e4m3").some((t) => t.id === "fp8-e4m3"));
expect("'top-k' finds top-k", search("top-k").some((t) => t.id === "top-k"));

// 7. Nothing matches means an empty list, which is what triggers Ask AI.
expect("nonsense returns nothing", search("zzzqqqxyzzy").length === 0);

// 8. Speed with the real data, since there is no library doing this.
const t0 = process.hrtime.bigint();
for (let i = 0; i < 500; i++) search("qu");
const ms = Number(process.hrtime.bigint() - t0) / 1e6 / 500;
expect(`500 searches average ${ms.toFixed(3)} ms, under 2 ms`, ms < 2);

console.log(fails ? `\n${fails} failure(s)` : `\nall search tests pass against ${db.terms.length} terms`);
process.exit(fails ? 1 : 0);
