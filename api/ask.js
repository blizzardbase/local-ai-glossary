// POST /api/ask  { term: "..." }  ->  { term, short, why, generated: true }
//
// Asks Claude for a definition in the same house style when the glossary does
// not carry a term. The answer is labelled in the UI as generated live, never
// as curated, because nobody has checked it.
//
// THE API KEY LIVES ONLY IN THE VERCEL ENVIRONMENT VARIABLE `ANTHROPIC_API_KEY`
// and is read server side. Nothing about it reaches the browser. If it is not
// set, this endpoint says so plainly instead of failing in a confusing way.

const MODEL = "claude-sonnet-5";
const MAX_TERM = 80;

// Short per IP window, so a crawler cannot drain the account. This lives in
// module memory, so it resets when the function instance is recycled and does
// not span instances. It is a speed bump, not a security control, which is why
// the token budget below is small and the input is capped.
const WINDOW_MS = 60_000;
const MAX_PER_WINDOW = 5;
const hits = new Map();

function tooMany(ip) {
  const now = Date.now();
  const rec = hits.get(ip);
  if (!rec || now - rec.start > WINDOW_MS) {
    hits.set(ip, { start: now, n: 1 });
    if (hits.size > 5000) hits.clear();
    return false;
  }
  rec.n += 1;
  return rec.n > MAX_PER_WINDOW;
}

function clientIp(req) {
  const fwd = req.headers["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length) return fwd.split(",")[0].trim();
  return req.headers["x-real-ip"] || req.socket?.remoteAddress || "unknown";
}

const SYSTEM = `You write entries for a plain English glossary of local AI terminology, for a reader who is not a developer but has followed this field for a year.

Rules, and they are strict:
- "short" is TWO OR THREE SENTENCES saying what the thing is. Never more.
- "why" is ONE SENTENCE saying why anyone cares. Never more.
- Plain English. No jargon inside the definition unless you cannot avoid it.
- An honest analogy is welcome. A misleading one is not.
- NEVER use a hyphen or an em dash or an en dash anywhere in your prose. Write "two node", "always on", "top k". Reword rather than reach for a dash. A real product name spelled with a hyphen is the only exception.
- No markdown, no bullet points, no headings, no emoji.
- Say why it matters, not only what it is.
- If the term is not a real term in AI, machine learning, computing hardware or software, set "short" to one sentence saying you do not recognise it as a term in this field, and set "why" to an empty string.

Reply with JSON only, exactly this shape and nothing else:
{"term": "the term, spelled properly", "short": "...", "why": "..."}`;

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");

  if (req.method !== "POST") {
    res.status(405).json({ error: "Use POST." });
    return;
  }

  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) {
    res.status(503).json({
      error: "Ask AI is not switched on yet. The ANTHROPIC_API_KEY environment variable still needs to be set in the Vercel project settings.",
    });
    return;
  }

  if (tooMany(clientIp(req))) {
    res.status(429).json({ error: "That is a lot of questions in one minute. Wait a moment and try again." });
    return;
  }

  let body = req.body;
  if (typeof body === "string") {
    try { body = JSON.parse(body); } catch { body = {}; }
  }
  const term = String(body?.term ?? "").trim().slice(0, MAX_TERM);
  if (!term) {
    res.status(400).json({ error: "Send a term to look up." });
    return;
  }

  let upstream;
  try {
    upstream = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 400,
        thinking: { type: "disabled" },
        system: SYSTEM,
        messages: [{ role: "user", content: `Define this term: ${term}` }],
      }),
    });
  } catch {
    res.status(502).json({ error: "Could not reach Claude. Try again in a moment." });
    return;
  }

  if (!upstream.ok) {
    // Never pass the upstream body through: it can carry account detail.
    const hint = upstream.status === 401
      ? "The Anthropic key was rejected. It needs checking in the Vercel project settings."
      : upstream.status === 429
        ? "Claude is rate limiting right now. Try again in a moment."
        : "Claude returned an error. Try again in a moment.";
    res.status(502).json({ error: hint });
    return;
  }

  let payload;
  try {
    payload = await upstream.json();
  } catch {
    res.status(502).json({ error: "Claude sent something unreadable." });
    return;
  }

  const text = (payload?.content ?? [])
    .filter((b) => b?.type === "text")
    .map((b) => b.text)
    .join("")
    .trim();

  let parsed = null;
  try {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start !== -1 && end > start) parsed = JSON.parse(text.slice(start, end + 1));
  } catch { /* fall through */ }

  if (!parsed || typeof parsed.short !== "string" || !parsed.short.trim()) {
    res.status(502).json({ error: "Claude did not answer in the expected shape. Try again." });
    return;
  }

  res.status(200).json({
    term: String(parsed.term || term).slice(0, 120),
    short: String(parsed.short).slice(0, 900),
    why: String(parsed.why || "").slice(0, 400),
    generated: true,
    model: MODEL,
  });
}
