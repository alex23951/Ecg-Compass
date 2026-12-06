/* Search page: finds diagnoses, lessons and weekly ECGs as you type. No libraries. */
(function () {
  "use strict";

  var MAX = 30;
  var ORDER = ["dx", "lesson", "digest"];
  var input = document.getElementById("search-q");
  var box = document.getElementById("search-results");
  var cfgEl = document.getElementById("search-config");
  if (!input || !box || !cfgEl) return;
  var cfg = JSON.parse(cfgEl.textContent);
  var index = null;

  function norm(text) {
    return String(text).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  }

  function words(text) {
    return norm(text).split(/\s+/).filter(Boolean);
  }

  function clip(text) {
    return text.length > 160 ? text.slice(0, 157).replace(/\s+\S*$/, "") + "…" : text;
  }

  function el(tag, text, attrs) {
    var node = document.createElement(tag);
    if (text) node.textContent = text;
    for (var k in attrs || {}) node.setAttribute(k, attrs[k]);
    return node;
  }

  function find(q) {
    var ws = words(q);
    if (!ws.length) return [];
    var hits = [];
    index.forEach(function (e) {
      var title = norm(e.t), all = title + " " + norm(e.x);
      if (ws.every(function (w) { return all.indexOf(w) >= 0; })) {
        hits.push({ e: e, inTitle: ws.every(function (w) { return title.indexOf(w) >= 0; }) });
      }
    });
    hits.sort(function (a, b) { return (b.inTitle ? 1 : 0) - (a.inTitle ? 1 : 0); });
    return hits.slice(0, MAX).map(function (h) { return h.e; });
  }

  function show(q) {
    box.replaceChildren();
    if (!index || !q.trim()) return;
    var hits = find(q);
    if (!hits.length) {
      var p = el("p", cfg.noneBefore.replace("{q}", q.trim()));
      if (cfg.azUrl) p.appendChild(el("a", cfg.azText, { href: cfg.azUrl }));
      p.appendChild(document.createTextNode(cfg.noneAfter));
      box.appendChild(p);
      return;
    }
    ORDER.forEach(function (kind) {
      var group = hits.filter(function (e) { return e.k === kind; });
      if (!group.length) return;
      box.appendChild(el("h2", cfg.groups[kind], { "class": "search-group" }));
      var ul = el("ul", "", { "class": "az-names" });
      group.forEach(function (e) {
        var li = el("li");
        li.appendChild(el("a", e.t, { href: cfg.root + e.u }));
        if (e.x) li.appendChild(el("span", clip(e.x), { "class": "cap" }));
        ul.appendChild(li);
      });
      box.appendChild(ul);
    });
  }

  function sync() {
    show(input.value);
    if (window.history && history.replaceState) {
      var v = input.value.trim();
      history.replaceState(null, "", location.pathname + (v ? "?q=" + encodeURIComponent(v) : ""));
    }
  }

  input.addEventListener("input", sync);
  var start = new URLSearchParams(location.search).get("q");
  if (start) input.value = start;

  fetch(cfg.index).then(function (r) { return r.json(); }).then(function (data) {
    index = data;
    show(input.value);
  }).catch(function () { /* the page still works as a plain form without an index */ });
})();
