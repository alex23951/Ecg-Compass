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

  function showProgress() {
    var solved = solvedIds();
    var n = Object.keys(solved).length;
    document.querySelectorAll("[data-progress]").forEach(function (el) {
      var tpl = n === 1 ? el.dataset.tplOne : el.dataset.tpl;
      el.textContent = tpl ? tpl.replace("{n}", n).replace("{m}", el.dataset.total) : "";
      el.hidden = n === 0;
    });
    document.querySelectorAll("a[data-case]").forEach(function (a) {
      a.classList.toggle("done", !!solved[a.dataset.case]);
    });
    var next = null, nextNum = Infinity;
    document.querySelectorAll("a[data-case]").forEach(function (a) {
      var num = Number(a.dataset.num);
      if (!solved[a.dataset.case] && num < nextNum) { next = a; nextNum = num; }
    });
    document.querySelectorAll("[data-continue]").forEach(function (box) {
      var slot = box.querySelector("[data-next]");
      if (!next || !slot || n === 0) return;
      slot.href = next.href;
      slot.textContent = slot.dataset.tpl ? slot.dataset.tpl.replace("{num}", next.textContent) : next.textContent;
      box.querySelectorAll("[data-n]").forEach(function (el) { el.textContent = n; });
      box.hidden = false;
    });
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
