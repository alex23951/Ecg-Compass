/* Header count, ticks on solved cases, the "Continuă" row, and the phone menu.
   Reads the trainer's progress from localStorage; blocked or broken storage means no progress. */
(function () {
  "use strict";

  // Only the cases this build publishes count (the header carries their ids), so an answer
  // saved for a case that was later withdrawn never inflates "3 din 28".
  function publishedIds() {
    var el = document.querySelector("[data-progress][data-ids]");
    if (!el) return null;
    var out = {};
    el.dataset.ids.split(" ").forEach(function (id) { if (id) out[id] = true; });
    return out;
  }

  function solvedIds() {
    var ids = {};
    var published = publishedIds();
    try {
      var state = JSON.parse(localStorage.getItem("ecggym.trainer.v1"));
      var answers = state && Array.isArray(state.answers) ? state.answers : [];
      answers.forEach(function (a) {
        if (a && a.correct === true && a.id && (!published || published[a.id])) ids[a.id] = true;
      });
    } catch (e) { /* storage blocked or not JSON */ }
    return ids;
  }

  // "3 din 28 rezolvate" with the number in bold; built from nodes, never as HTML.
  function setCount(el, tpl, n, total) {
    el.textContent = "";
    if (!tpl) return;
    var parts = tpl.replace("{m}", total).split("{n}");
    parts.forEach(function (part, i) {
      if (i > 0) { var b = document.createElement("b"); b.textContent = n; el.appendChild(b); }
      if (part) el.appendChild(document.createTextNode(part));
    });
  }

  function showProgress() {
    var solved = solvedIds();
    var n = Object.keys(solved).length;
    document.querySelectorAll("[data-progress]").forEach(function (el) {
      var tpl = n === 1 ? el.dataset.tplOne : el.dataset.tpl;
      setCount(el, tpl, n, el.dataset.total);
      el.hidden = n === 0;
    });
    var next = null, nextNum = Infinity;
    document.querySelectorAll("a[data-case]").forEach(function (a) {
      var isDone = !!solved[a.dataset.case];
      a.classList.toggle("done", isDone);
      a.classList.remove("next");
      var num = Number(a.dataset.num);
      if (!isDone && num < nextNum) { next = a; nextNum = num; }
    });
    if (n > 0 && next) next.classList.add("next");
    // Returning visitor with a case left: the hero shows the continue box in place of the first-visit buttons.
    // With every case solved the box stays, with a note and one button to the case list.
    var cont = n > 0;
    document.querySelectorAll("[data-continue]").forEach(function (box) {
      var link = box.querySelector("[data-next]");
      var text = box.querySelector("[data-text]");
      var all = box.querySelector("[data-all]");
      if (!cont || !link || !text) { box.hidden = true; return; }
      if (!next) {
        link.setAttribute("href", "#cazuri");
        link.textContent = link.dataset.allLabel || "";
        text.textContent = text.dataset.tplDone || "";
        if (all) all.hidden = true;
        box.hidden = false;
        return;
      }
      var topic = next.closest(".topic");
      var h = topic && topic.querySelector("h3");
      link.setAttribute("href", next.getAttribute("href"));
      link.textContent = link.dataset.tpl.replace("{num}", next.textContent);
      text.textContent = text.dataset.tpl.replace("{n}", n).replace("{num}", next.textContent)
        .replace("{topic}", h ? h.textContent.trim() : "");
      box.hidden = false;
    });
    document.querySelectorAll("[data-first-visit]").forEach(function (box) { box.hidden = cont; });
  }

  function setupMenu() {
    var btn = document.querySelector(".menu-btn");
    var panel = document.querySelector(".menu-panel");
    if (!btn || !panel) return;
    function set(open) {
      if (open) panel.setAttribute("data-open", ""); else panel.removeAttribute("data-open");
      btn.setAttribute("aria-expanded", open ? "true" : "false");
    }
    btn.addEventListener("click", function () { set(!panel.hasAttribute("data-open")); });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape" && panel.hasAttribute("data-open")) { set(false); btn.focus(); }
    });
  }

  showProgress();
  setupMenu();
})();
