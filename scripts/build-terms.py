#!/usr/bin/env python3
"""Merge the term fragments into public/data/terms.json and validate them.

Checks that matter:
  1. Every id is unique.
  2. Every `related` id exists.
  3. Every category is declared.
  4. No hyphen or dash characters in PROSE fields (short, why). A house style
     rule. Term names, ids and aka keep their real spelling.
  5. Nothing machine specific in the definitions: IP addresses, private network
     hostnames, home folder paths.
Exit 1 on any failure. The build is the gate, not a later reading.
"""
import json
import pathlib
import re
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
FRAGMENTS = sorted((ROOT / "scripts").glob("terms-*.json"))
OUT = ROOT / "public" / "data" / "terms.json"

CATEGORIES = [
    {"id": "foundations", "name": "Starting points",
     "blurb": "The words everything else is built out of."},
    {"id": "model-shape", "name": "How a model is built",
     "blurb": "Layers, attention, experts and context."},
    {"id": "precision", "name": "Precision and shrinking",
     "blurb": "Bit formats, quantisation and file formats."},
    {"id": "memory", "name": "Memory",
     "blurb": "Where the model sits and what runs out first."},
    {"id": "chips", "name": "Chips",
     "blurb": "What the hardware is and what the numbers mean."},
    {"id": "wiring", "name": "Joining machines",
     "blurb": "Splitting one model across more than one box."},
    {"id": "engines", "name": "Engines and tools",
     "blurb": "The software that actually serves a model."},
    {"id": "serving", "name": "Speed and serving",
     "blurb": "Where the time goes and how it is measured."},
    {"id": "speculation", "name": "Speculative decoding",
     "blurb": "Guessing ahead to make a model type faster."},
    {"id": "dials", "name": "Dials you can turn",
     "blurb": "Sampling, temperature and thinking."},
    {"id": "behaviour", "name": "Model behaviour",
     "blurb": "Training, tuning and what a model claims about itself."},
    {"id": "agents", "name": "Agents and harnesses",
     "blurb": "Tool calling and the software you type into."},
    {"id": "failures", "name": "When it goes wrong",
     "blurb": "The failure shapes worth recognising on sight."},
    {"id": "scoring", "name": "Scoring and benchmarks",
     "blurb": "How models get compared, and the limits of that."},
    {"id": "method", "name": "Knowing something is true",
     "blurb": "How to measure so the answer means anything."},
    {"id": "licensing", "name": "Licensing",
     "blurb": "What you are allowed to do with a model."},
]

CAT_IDS = {c["id"] for c in CATEGORIES}

# Prose must not contain these. Term names and identifiers are exempt because
# they are not prose; they are names.
DASHES = "-‐‑‒–—―−"

# Real names that are genuinely spelled with a hyphen. The rule governs OUR
# sentences, never a name. Anything here is removed before the dash check.
ALLOWED_NAMES = [
    "top-p", "top-k", "min-p", "n-gram", "SWE-bench", "Q4_K_M", "IQ4_XS",
    "sm_90", "sm_121", "Max-Q", "EAGLE-3", "Apache 2.0", "llama.cpp",
    "in-flight", "x-y",
]

LEAK_PATTERNS = [
    (re.compile(r"\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b"), "IP address"),
    (re.compile(r"\b[\w-]+\.(?:local|lan|internal|ts\.net)\b", re.I), "private hostname"),
    (re.compile(r"/(?:home|Users)/"), "home folder path"),
]


def fail(msg):
    print("FAIL: " + msg, file=sys.stderr)
    return 1


def main():
    terms = []
    for frag in FRAGMENTS:
        data = json.loads(frag.read_text())
        if not isinstance(data, list):
            return fail("%s is not a list" % frag.name)
        terms.extend(data)

    errors = 0
    seen = {}
    for t in terms:
        for field in ("id", "term", "category", "short"):
            if not t.get(field):
                errors += fail("entry missing %s: %r" % (field, t))
        tid = t.get("id", "")
        if tid in seen:
            errors += fail("duplicate id %s" % tid)
        seen[tid] = t
        if t.get("category") not in CAT_IDS:
            errors += fail("%s has unknown category %s" % (tid, t.get("category")))
        for field in ("short", "why"):
            text = t.get(field) or ""
            probe = text
            for name in ALLOWED_NAMES:
                probe = probe.replace(name, " ")
            for ch in DASHES:
                if ch in probe:
                    errors += fail("%s.%s contains a dash: %s" % (tid, field, text))
                    break
            for pat, label in LEAK_PATTERNS:
                if pat.search(text):
                    errors += fail("%s.%s leaks %s: %s" % (tid, field, label, text))

    for t in terms:
        for rel in t.get("related", []):
            if rel not in seen:
                errors += fail("%s relates to unknown id %s" % (t["id"], rel))

    used = {t["category"] for t in terms}
    for c in CATEGORIES:
        if c["id"] not in used:
            errors += fail("category %s has no terms" % c["id"])

    if errors:
        print("\n%d problem(s). Nothing written." % errors, file=sys.stderr)
        return 1

    terms.sort(key=lambda t: t["term"].lower())
    payload = {
        "version": 1,
        "count": len(terms),
        "categories": CATEGORIES,
        "terms": terms,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(payload, ensure_ascii=False, indent=1) + "\n")

    by_cat = {}
    for t in terms:
        by_cat[t["category"]] = by_cat.get(t["category"], 0) + 1
    print("wrote %s" % OUT.relative_to(ROOT))
    print("%d terms across %d categories" % (len(terms), len(CATEGORIES)))
    for c in CATEGORIES:
        print("  %-14s %3d  %s" % (c["id"], by_cat.get(c["id"], 0), c["name"]))
    return 0


if __name__ == "__main__":
    sys.exit(main())
