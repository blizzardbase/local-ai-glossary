/* Local AI Glossary. No framework, no dependencies. */
(function () {
  "use strict";

  var DATA_URL = "/data/terms.json";
  var LS = {
    known: "glossary.known.v1",
  };

  var db = { terms: [], categories: [], count: 0 };
  var byId = {};
  var view = "browse";
  var activeCat = null;
  var query = "";
  var openIds = {};

  var el = {};
  ["search", "clearBtn", "results", "categories", "termCount", "brandBtn",
   "viewBrowse", "viewCards", "viewAbout", "tabs",
   "card", "cardTerm", "cardBody", "cardHint", "cardProgress", "cardScope",
   "cardStats", "reshuffle", "markKnown", "markUnknown", "resetProgress",
   "aboutMeta"].forEach(function (id) {
    el[id] = document.getElementById(id);
  });

  /* ---------- small helpers ---------- */

  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function store(key, value) {
    try {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, JSON.stringify(value));
    } catch (e) { /* private mode, or storage disabled. Not fatal. */ }
  }

  function read(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
  }

  var known = read(LS.known, {}) || {};

  /* ---------- search ---------- */

  // Fold z to s so the American and British spellings of quantise, optimise
  // and the rest are one word to the search. Both the index and the query go
  // through this, so the fold stays consistent and ranking is unaffected.
  function normalise(s) {
    return String(s).toLowerCase()
      .replace(/z/g, "s")
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  }

  function buildIndex() {
    db.terms.forEach(function (t) {
      byId[t.id] = t;
      t._name = normalise(t.term);
      t._aka = (t.aka || []).map(normalise).join(" ");
      t._body = normalise((t.short || "") + " " + (t.why || ""));
      t._all = t._name + " " + t._aka + " " + t._body + " " + normalise(t.id);
    });
  }

  // Rank: exact name, name prefix, name contains, alias, body. 242 entries is
  // small enough that a linear pass per keystroke is instant. No library.
  function search(q) {
    var needle = normalise(q);
    if (!needle) return null;
    var words = needle.split(" ");
    var out = [];
    for (var i = 0; i < db.terms.length; i++) {
      var t = db.terms[i];
      var ok = true;
      for (var w = 0; w < words.length; w++) {
        if (t._all.indexOf(words[w]) === -1) { ok = false; break; }
      }
      if (!ok) continue;
      var score;
      if (t._name === needle) score = 0;
      else if (t._name.indexOf(needle) === 0) score = 1;
      else if ((" " + t._name).indexOf(" " + needle) !== -1) score = 2;
      else if (t._name.indexOf(needle) !== -1) score = 3;
      else if (t._aka.indexOf(needle) !== -1) score = 4;
      else if (t._body.indexOf(needle) !== -1) score = 5;
      else score = 6;
      out.push([score, t._name.length, t]);
    }
    out.sort(function (a, b) { return a[0] - b[0] || a[1] - b[1]; });
    return out.map(function (r) { return r[2]; });
  }

  var HL_A = "\u0001", HL_B = "\u0002";

  function highlight(text, q) {
    var needle = normalise(q);
    if (!needle) return esc(text);
    var words = needle.split(" ").filter(function (w) { return w.length > 1; });
    if (!words.length) return esc(text);
    var marked = String(text);
    words.forEach(function (w) {
      var re = new RegExp("(" + w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")", "ig");
      marked = marked.replace(re, HL_A + "$1" + HL_B);
    });
    return esc(marked)
      .split(HL_A).join("<mark>")
      .split(HL_B).join("</mark>");
  }

  /* ---------- rendering ---------- */

  function catName(id) {
    for (var i = 0; i < db.categories.length; i++) {
      if (db.categories[i].id === id) return db.categories[i].name;
    }
    return id;
  }

  function entryHtml(t, q) {
    var open = !!openIds[t.id];
    var h = '<article class="entry' + (open ? " open" : "") + '" data-id="' + esc(t.id) + '">';
    h += '<button class="entryHead" type="button" aria-expanded="' + (open ? "true" : "false") + '">';
    h += '<span class="entryTerm">' + highlight(t.term, q) + "</span>";
    h += '<span class="entryCat">' + esc(catName(t.category)) + "</span>";
    h += '<svg class="chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
    h += "</button>";
    h += '<div class="entryBody">';
    h += '<p class="entryShort">' + highlight(t.short, q) + "</p>";
    if (t.why) h += '<p class="entryWhy"><b>Why it matters</b>' + highlight(t.why, q) + "</p>";
    if (t.aka && t.aka.length) {
      h += '<p class="entryAka">Search terms ' + t.aka.map(function (a) {
        return "<code>" + highlight(a, q) + "</code>";
      }).join(" ") + "</p>";
    }
    if (t.related && t.related.length) {
      h += '<div class="rel">' + t.related.filter(function (r) { return byId[r]; })
        .map(function (r) {
          return '<button class="relChip" type="button" data-goto="' + esc(r) + '">' + esc(byId[r].term) + "</button>";
        }).join("") + "</div>";
    }
    h += "</div></article>";
    return h;
  }

  function renderBrowse() {
    var list, heading;
    if (query) {
      list = search(query);
    } else if (activeCat) {
      list = db.terms.filter(function (t) { return t.category === activeCat; });
    } else {
      list = null;
    }

    if (list === null) {
      el.results.innerHTML = "";
      renderCategories();
      el.categories.hidden = false;
      return;
    }

    el.categories.hidden = !!query;
    if (!query) renderCategories();

    if (!list.length) {
      el.results.innerHTML = emptyHtml(query);
      return;
    }
    heading = query
      ? '<p class="catsTitle">' + list.length + (list.length === 1 ? " match" : " matches") + "</p>"
      : '<p class="catsTitle">' + esc(catName(activeCat)) + " &middot; " + list.length + " terms</p>";
    el.results.innerHTML = heading + list.map(function (t) { return entryHtml(t, query); }).join("");
  }

  function emptyHtml(q) {
    return '<div class="empty">' +
      "<h3>Nothing here for " + esc(q) + "</h3>" +
      "<p>It may not be in the glossary yet. You can ask Claude for a definition in the same style. This needs signal.</p>" +
      '<button class="askBtn" id="askBtn" type="button">Ask AI about ' + esc(q) + "</button>" +
      '<div id="askSlot"></div></div>';
  }

  function renderCategories() {
    var counts = {};
    db.terms.forEach(function (t) { counts[t.category] = (counts[t.category] || 0) + 1; });
    var h = '<p class="catsTitle">Browse by category</p>';
    if (activeCat) {
      h += '<button class="catRow active" type="button" data-cat="">' +
        '<span class="catName">All categories<span class="catBlurb">Back to the full list</span></span>' +
        '<span class="catN">' + db.count + "</span></button>";
    }
    db.categories.forEach(function (c) {
      if (activeCat && c.id !== activeCat) return;
      h += '<button class="catRow' + (activeCat === c.id ? " active" : "") + '" type="button" data-cat="' + esc(c.id) + '">' +
        '<span class="catName">' + esc(c.name) +
        '<span class="catBlurb">' + esc(c.blurb) + "</span></span>" +
        '<span class="catN">' + (counts[c.id] || 0) + "</span></button>";
    });
    el.categories.innerHTML = h;
  }

  /* ---------- flashcards ---------- */

  var deck = [], deckPos = 0, revealed = false;

  function buildDeck() {
    var pool = db.terms.filter(function (t) { return !known[t.id]; });
    if (!pool.length) pool = [];
    deck = pool.slice();
    for (var i = deck.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = deck[i]; deck[i] = deck[j]; deck[j] = tmp;
    }
    deckPos = 0;
    revealed = false;
  }

  function knownCount() {
    var n = 0;
    for (var k in known) if (known[k] && byId[k]) n++;
    return n;
  }

  function renderCard() {
    var nKnown = knownCount();
    el.cardStats.textContent = nKnown + " marked known of " + db.count;
    el.cardScope.textContent = "Still learning";

    if (!deck.length || deckPos >= deck.length) {
      el.cardProgress.textContent = deck.length ? deck.length + " of " + deck.length : "0 of 0";
      el.card.innerHTML = '<div class="cardDone"><h3>' +
        (nKnown >= db.count && db.count ? "Every term marked known" : "Deck finished") +
        "</h3><p>" +
        (nKnown >= db.count && db.count
          ? "Reset progress to go through them again."
          : "Reshuffle to go through what is left again.") +
        "</p></div>";
      el.markKnown.disabled = true;
      el.markUnknown.disabled = true;
      return;
    }

    el.markKnown.disabled = false;
    el.markUnknown.disabled = false;
    var t = deck[deckPos];
    el.cardProgress.textContent = (deckPos + 1) + " of " + deck.length;
    var h = '<span class="cardHint">' + (revealed ? "Tap to hide" : "Tap to reveal") + "</span>";
    h += '<span class="cardTerm">' + esc(t.term) + "</span>";
    if (revealed) {
      h += '<span class="cardBody"><p class="entryShort">' + esc(t.short) + "</p>";
      if (t.why) h += '<p class="entryWhy"><b>Why it matters</b>' + esc(t.why) + "</p>";
      h += "</span>";
    }
    el.card.innerHTML = h;
  }

  function mark(isKnown) {
    var t = deck[deckPos];
    if (!t) return;
    if (isKnown) known[t.id] = 1; else delete known[t.id];
    store(LS.known, known);
    deckPos++;
    revealed = false;
    renderCard();
  }

  /* ---------- ask AI ---------- */

  var asking = false;

  function askAi(term) {
    if (asking) return;
    asking = true;
    var btn = document.getElementById("askBtn");
    var slot = document.getElementById("askSlot");
    if (btn) { btn.disabled = true; btn.textContent = "Asking Claude..."; }

    fetch("/api/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ term: term })
    }).then(function (r) {
      return r.json().then(function (j) { return { ok: r.ok, status: r.status, body: j }; });
    }).then(function (res) {
      asking = false;
      if (btn) { btn.disabled = false; btn.textContent = "Ask again"; }
      if (!slot) return;
      if (!res.ok || !res.body || !res.body.short) {
        var msg = (res.body && res.body.error) || "The request failed.";
        slot.innerHTML = '<div class="liveAnswer"><p class="liveText">' + esc(msg) + "</p></div>";
        return;
      }
      var b = res.body;
      var h = '<div class="liveAnswer"><span class="liveBadge">Generated live, not curated</span>';
      h += '<p class="liveTerm">' + esc(b.term || term) + "</p>";
      h += '<p class="liveText">' + esc(b.short) + "</p>";
      if (b.why) h += '<p class="entryWhy" style="margin-top:10px"><b>Why it matters</b>' + esc(b.why) + "</p>";
      h += '<p class="liveFoot">Written by Claude just now. Nobody has checked it.</p>';
      h += "</div>";
      slot.innerHTML = h;
    }).catch(function () {
      asking = false;
      if (btn) { btn.disabled = false; btn.textContent = "Try again"; }
      if (slot) {
        slot.innerHTML = '<div class="liveAnswer"><p class="liveText">Ask AI did not answer. It needs a connection and a hosted copy with an API key. The glossary itself works without either.</p></div>';
      }
    });
  }

  /* ---------- view switching ---------- */

  function setView(next) {
    view = next;
    el.viewBrowse.hidden = next !== "browse";
    el.viewCards.hidden = next !== "cards";
    el.viewAbout.hidden = next !== "about";
    Array.prototype.forEach.call(el.tabs.children, function (b) {
      var on = b.getAttribute("data-view") === next;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    if (next === "cards" && !deck.length) buildDeck();
    if (next === "cards") renderCard();
    window.scrollTo(0, 0);
  }

  function gotoTerm(id) {
    if (!byId[id]) return;
    activeCat = null;
    query = "";
    el.search.value = "";
    el.clearBtn.hidden = true;
    openIds = {};
    openIds[id] = true;
    setView("browse");
    var t = byId[id];
    el.categories.hidden = true;
    el.results.innerHTML = '<p class="catsTitle">1 term</p>' + entryHtml(t, "");
  }

  /* ---------- wiring ---------- */

  function wire() {
    var timer = null;
    el.search.addEventListener("input", function () {
      el.clearBtn.hidden = !el.search.value;
      clearTimeout(timer);
      timer = setTimeout(function () {
        query = el.search.value.trim();
        if (query) activeCat = null;
        openIds = {};
        renderBrowse();
      }, 40);
    });

    el.clearBtn.addEventListener("click", function () {
      el.search.value = "";
      el.clearBtn.hidden = true;
      query = "";
      openIds = {};
      renderBrowse();
      el.search.focus();
    });

    el.brandBtn.addEventListener("click", function () {
      activeCat = null; query = ""; openIds = {};
      el.search.value = ""; el.clearBtn.hidden = true;
      setView("browse");
      renderBrowse();
    });

    el.results.addEventListener("click", function (ev) {
      var chip = ev.target.closest("[data-goto]");
      if (chip) { gotoTerm(chip.getAttribute("data-goto")); return; }
      var ask = ev.target.closest("#askBtn");
      if (ask) { askAi(query); return; }
      var head = ev.target.closest(".entryHead");
      if (!head || head.tagName !== "BUTTON") return;
      var art = head.closest(".entry");
      var id = art.getAttribute("data-id");
      var open = !art.classList.contains("open");
      art.classList.toggle("open", open);
      head.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) openIds[id] = true; else delete openIds[id];
    });

    el.categories.addEventListener("click", function (ev) {
      var row = ev.target.closest("[data-cat]");
      if (!row) return;
      activeCat = row.getAttribute("data-cat") || null;
      openIds = {};
      renderBrowse();
      window.scrollTo(0, 0);
    });

    el.tabs.addEventListener("click", function (ev) {
      var b = ev.target.closest("[data-view]");
      if (b) setView(b.getAttribute("data-view"));
    });

    el.card.addEventListener("click", function () {
      if (!deck.length || deckPos >= deck.length) return;
      revealed = !revealed;
      renderCard();
    });
    el.markKnown.addEventListener("click", function () { mark(true); });
    el.markUnknown.addEventListener("click", function () { mark(false); });
    el.reshuffle.addEventListener("click", function () { buildDeck(); renderCard(); });
    el.resetProgress.addEventListener("click", function () {
      known = {};
      store(LS.known, known);
      buildDeck();
      renderCard();
    });
  }

  /* ---------- start ---------- */

  function start(data) {
    db = data;
    db.count = db.terms.length;
    buildIndex();
    el.termCount.textContent = db.count + " terms";
    el.search.placeholder = "Search " + db.count + " terms";
    el.aboutMeta.innerHTML =
      "<div>" + db.count + " curated terms across " + db.categories.length + " categories</div>" +
      "<div>Data version " + esc(String(db.version)) + "</div>";
    wire();
    renderBrowse();
  }

  fetch(DATA_URL, { cache: "no-cache" })
    .then(function (r) { return r.json(); })
    .then(start)
    .catch(function () {
      el.results.innerHTML =
        '<div class="empty"><h3>The glossary did not load</h3>' +
        "<p>Reload with a connection once so the terms can be stored on this device.</p></div>";
    });

  if ("serviceWorker" in navigator) {
    window.addEventListener("load", function () {
      navigator.serviceWorker.register("/sw.js").catch(function () { /* offline is a bonus, not a requirement */ });
    });
  }
})();
