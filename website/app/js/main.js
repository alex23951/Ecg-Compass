/* The trainer: lessons from scratch, practice sessions, measurement drills, the case
   table, progress and the review screen where the owner approves each case. Plain JavaScript, no
   build step. Views follow the URL hash: #cases, #profile, #learn, #lesson-waves,
   #practice, #practice-blocks, #case-blocks-01, #drills, #drill-qt, #progress,
   #review, #review-blocks-01, #review-dx-LBBB, #review-lesson-waves.

   Every learner picks a profile (tier): student, nurse, paramedic, resident,
   specialist or electrophysiologist. A case is core, stretch or not shown for each
   tier; the tier also sets the follow-up questions, the explanation depth and the
   drills. */

import { STRINGS, LEAD_LABELS } from "./i18n.js";
import { EcgView, decode } from "./ecg.js";
import { store } from "./store.js";
import { grade, cardStatus, isDue, buildSession } from "./srs.js";
import { diagram } from "./diagrams.js";

const SESSION_MAX = 10;
const SESSION_NEW = 5;
const DRILL_MAX = 10;
const DRILLS = ["pr", "qrs", "qt", "axis"];
// [within tolerance, close], in ms or degrees
const TOL = { pr: [20, 40], qrs: [12, 24], qt: [20, 40], axis: [20, 40] };
const ZOOMS = [1, 1.5, 2, 3, 4];
const MEASURES = ["hr", "rr", "pr", "qrs", "qt", "qtc_b", "qtc_f", "axis"];

const root = document.querySelector("[data-trainer]");
const PREVIEW = root.dataset.mode === "preview";
const main = root.querySelector(".tr-main");
const navEl = root.querySelector(".top .nav");
const langBtn = root.querySelector(".tr-lang");
const logoEl = root.querySelector("[data-logo]");
const progressEl = root.querySelector("[data-progress]");
const menuBtn = root.querySelector(".menu-btn");
const menuPanel = root.querySelector(".menu-panel");
const SITE = JSON.parse(root.dataset.site || "{}"); // links to the site pages, by language
const previewEl = root.querySelector(".tr-preview");

// ?lang=en (a link from the English site) wins over the saved choice once, then is saved.
const urlLang = new URLSearchParams(location.search).get("lang");
if (["ro", "en"].includes(urlLang) && urlLang !== store.lang) store.setLang(urlLang);
let lang = ["ro", "en"].includes(store.lang) ? store.lang : root.dataset.lang || "ro";
let DATA = null;
let ORDER = []; // cases in teaching order
const CASES = new Map();
const MODULES = new Map();
const TIERS = new Map();
const LESSONS = new Map();
let showAll = false; // case table: also the cases of other profiles (preview)

/* ---------------------------------------------------------------- helpers */
function t(key, ...args) {
  const v = STRINGS[lang][key] ?? STRINGS.en[key];
  return typeof v === "function" ? v(...args) : v ?? key;
}

/* MIMIC-IV-ECG records come without age or sex. */
function patientLine(c) {
  if (c.layout === "monitor") return t("patient_monitor");
  return c.patient ? t("patient", c.patient.sex, c.patient.age) : t("patient_unknown");
}

function creditLine(c) {
  if (c.source.transform) return t("credit_swap", c.source.ecg_id, t(`swap_${c.source.transform}`));
  if (c.layout === "monitor") return t(`credit_${c.source.dataset}`, c.source.record, c.source.start);
  return c.source.dataset === "mimic" ? t("credit_mimic", c.source.study_id) : t("credit", c.source.ecg_id);
}

function tx(obj) {
  if (!obj) return "";
  if (typeof obj === "string") return obj;
  return obj[lang] ?? obj.ro ?? obj.en ?? "";
}

/* Teaching marks in the reader's language; numbered after the finding they illustrate. */
function localMarks(list, numbered = false) {
  return (list || []).map((a) => ({ ...a, label: tx(a.label), n: numbered && a.finding != null ? a.finding + 1 : null }));
}

function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "text") el.textContent = v;
    else if (k === "value" || k === "selected" || k === "checked") el[k] = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const kid of kids.flat(Infinity)) {
    if (kid != null && kid !== false) el.append(kid);
  }
  return el;
}

/* Append to the main area, flattening lists and skipping empty items. */
function put(...kids) {
  for (const kid of kids.flat(Infinity)) if (kid != null && kid !== false) main.append(kid);
}

function svg(tag, attrs, ...kids) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v);
  for (const kid of kids.flat(Infinity)) if (kid != null) el.append(kid);
  return el;
}

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function dxName(key) {
  return tx(DATA.diagnoses[key]?.name) || key;
}

/* ---------------------------------------------------------------- tiers */
function tier() {
  return TIERS.get(store.tier) || null;
}

/* core | stretch | skip for the learner's profile; everything is core until one is picked. */
function fit(c) {
  const tr = tier();
  if (!tr) return "core";
  const f = c.tiers?.[tr.id] || "skip";
  // a focus (specialists) can move modules or single cases from core to stretch
  const focus = (tr.focus || []).find((x) => x.id === store.focus);
  return f === "core" && (focus?.stretch?.includes(c.module) || focus?.stretch?.includes(c.id)) ? "stretch" : f;
}

function shown(c) {
  return fit(c) !== "skip";
}

/* Cases for a practice session: the profile's core cases, then its stretch cases
   (in a module, or once seen). */
function practicePool(module) {
  const cards = store.cards();
  const list = ORDER.filter((c) => !module || c.module === module);
  const core = list.filter((c) => fit(c) === "core");
  const stretch = list.filter((c) => fit(c) === "stretch" && (module || cards[c.id]));
  return [...core, ...stretch];
}

function optionsFor(c) {
  const tr = tier();
  return (tr && c.tier_options?.[tr.id]) || c.options;
}

function questionFor(c) {
  const tr = tier();
  return tx((tr && c.tier_question?.[tr.id]) || c.question || tr?.question) || t("question");
}

/* An answer option as the learner sees it: nurses and paramedics get the plain-language
   description first, then the name. */
function optionLabel(key) {
  const plain = tier()?.explain === "action" ? tx(DATA.diagnoses[key]?.plain) : "";
  return plain ? `${plain} (${dxName(key)})` : dxName(key);
}

/* The lesson that teaches a diagnosis, for the "go back to the lesson" link. */
function lessonFor(key) {
  return (DATA.lessons || []).find((l) => l.teaches?.includes(key) && lessonFit(l) !== "skip") || null;
}

function followupsFor(c) {
  const tr = tier();
  return tr ? (c.followups || []).filter((f) => f.tiers.includes(tr.id)) : [];
}

/* A number with the decimal comma in Romanian. */
function num(n) {
  return lang === "ro" ? String(n).replace(".", ",") : String(n);
}

function signed(n, unit = "") {
  if (n > 0) return `+${n}${unit}`;
  if (n < 0) return `−${-n}${unit}`;
  return `0${unit}`;
}

function angle(a) {
  return signed(Math.round(a), "°");
}

function angleDiff(a, b) {
  return ((a - b + 540) % 360) - 180;
}

function axisClass(a) {
  if (a >= -30 && a <= 90) return t("axis_normal");
  if (a < -30 && a >= -90) return t("axis_left");
  if (a > 90 && a <= 180) return t("axis_right");
  return t("axis_extreme");
}

function lines(text) {
  return text.split("\n").map((s) => s.trim()).filter(Boolean);
}

function when(iso) {
  try {
    return new Date(iso).toLocaleString(lang === "ro" ? "ro-RO" : "en-GB", {
      day: "numeric", month: "short", hour: "2-digit", minute: "2-digit",
    });
  } catch (e) {
    return iso;
  }
}

/* A measurement as shown to learners: the mean when the two algorithms agree,
   the range between them when they don't. */
function mval(c, k) {
  const v = c.measure[k];
  if (v == null) return null;
  const src = c.measure_sources?.[k];
  if (k === "axis" || c.agree[k] || !Array.isArray(src) || src.length < 2 || src.some((x) => x == null)) return String(v);
  const [a, b] = src.map(Math.round).sort((x, y) => x - y);
  return a === b ? String(a) : `${a}–${b}`;
}

/* ---------------------------------------------------------------- data */
const signalCache = new Map();
function loadSignal(ecgId) {
  if (!signalCache.has(ecgId)) {
    const p = fetch(`data/signals/${ecgId}.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then(decode);
    p.catch(() => signalCache.delete(ecgId));
    signalCache.set(ecgId, p);
  }
  return signalCache.get(ecgId);
}

/* Shared storage for reviews and error reports. Only available when the page is
   opened from claude.ai while signed in; everything else works without it. */
let db = null;
let me = null;
let dbState = "connecting"; // connecting | on | off
const reviews = new Map();
const reports = [];
let reviewRefresh = null;

async function connect() {
  let claude = window.claude;
  if (!claude?.use) {
    await new Promise((r) => setTimeout(r, 800));
    claude = window.claude;
  }
  if (!claude?.use) {
    dbState = "off";
    onShared();
    return;
  }
  try {
    db = await claude.use("db");
    const user = await claude.use("user");
    me = user ? await user.id() : null;
  } catch (e) {
    db = null;
  }
  if (!db) {
    dbState = "off";
    onShared();
    return;
  }
  dbState = "on";
  db.collection("reviews").onSnapshot(
    (snap) => {
      reviews.clear();
      snap.docs.forEach((d) => d.exists && reviews.set(d.id, d.data()));
      onShared();
    },
    () => onShared(),
  );
  db.collection("reports").onSnapshot(
    (snap) => {
      reports.length = 0;
      snap.docs.forEach((d) => d.exists && reports.push({ id: d.id, ...d.data() }));
      onShared();
    },
    () => {},
  );
  onShared();
}

function onShared() {
  const [view, arg] = parseHash();
  if (view === "review" && arg && reviewRefresh) reviewRefresh();
  else if ((view === "review" && !arg) || view === "library" || view === "cases" || view === "home") render(false);
}

function reviewStatus(id) {
  return reviews.get(id)?.status || "todo";
}

/* ---------------------------------------------------------------- shell */
let cleanups = [];
function onCleanup(fn) {
  cleanups.push(fn);
}

function parseHash() {
  const raw = decodeURIComponent(location.hash.replace(/^#/, "")) || "home";
  const i = raw.indexOf("-");
  return i < 0 ? [raw, null] : [raw.slice(0, i), raw.slice(i + 1)];
}

/* Header links: [key, hash or site page, views that mark it current]. */
const NAV = [
  ["nav_learn", "#learn", ["learn", "lesson"]],
  ["nav_cases", "#cases", ["cases", "home", "profile", "library", "case", "practice", "drills", "drill"]],
  ["nav_az", "az", []],
  ["nav_digest", "digest", []],
];
if (PREVIEW) NAV.push(["nav_review", "#review", ["review"]]);

// Cases answered correctly at least once, counting only cases this build publishes
// (an answer saved for a case that was later withdrawn must not inflate the count).
function solvedSet() {
  const published = new Set((DATA ? DATA.cases : []).map((c) => c.id));
  return new Set(store.answers().filter((a) => a.correct === true && published.has(a.id)).map((a) => a.id));
}
function solvedCount() {
  return solvedSet().size;
}

function renderChrome(view) {
  document.documentElement.lang = lang;
  const site = SITE[lang] || {};
  logoEl.href = site.home || "../";
  langBtn.textContent = t("lang_switch");
  langBtn.setAttribute("aria-label", t("lang_switch_label"));
  langBtn.title = t("lang_switch_full");
  langBtn.setAttribute("lang", lang === "ro" ? "en" : "ro");
  previewEl.hidden = !PREVIEW;
  previewEl.textContent = t("preview_note");
  const links = () => NAV.flatMap(([key, target, views]) => {
    const href = target.startsWith("#") ? target : site[target];
    return href ? [h("a", { href, "aria-current": views.includes(view) ? "page" : null, text: t(key) })] : [];
  });
  for (const a of root.querySelectorAll(".tr-search")) {
    a.hidden = !site.search;
    if (site.search) {
      a.href = site.search;
      a.setAttribute("aria-label", t("nav_search"));
      a.querySelector("span").textContent = t("nav_search");
    }
  }
  navEl.setAttribute("aria-label", t("nav_label"));
  navEl.replaceChildren(...links());
  const menuLang = h("button", { type: "button", class: "menu-lang", lang: lang === "ro" ? "en" : "ro",
    "aria-label": t("lang_switch_label"), text: t("lang_switch_full"), onclick: () => langBtn.click() });
  menuPanel.replaceChildren(...links(), h("a", { href: "#progress", "data-progress": "", hidden: true }), menuLang);
  // hash links do not reload the page, so close the panel after a tap and on every render
  menuPanel.removeAttribute("data-open");
  menuBtn.setAttribute("aria-expanded", "false");
  menuBtn.textContent = t("nav_menu");
  renderProgress(view);
  const foot = (k) => root.querySelector(`[data-foot="${k}"]`);
  root.querySelector("[data-foot-text]").textContent = t("foot_text");
  root.querySelector("[data-foot-free]").textContent = t("foot_free");
  root.querySelector("[data-foot-credits]").textContent = t("foot_credits");
  root.querySelector("[data-foot-nav]").setAttribute("aria-label", t("foot_nav"));
  root.querySelector("[data-foot-logo]").href = site.home || "../";
  for (const k of ["about", "sources", "privacy", "terms"]) {
    foot(k).textContent = t(`foot_${k}`);
    if (site[k]) foot(k).href = site[k];
  }
  foot("contact").textContent = t("foot_contact");
  if (root.dataset.contact) foot("contact").href = `mailto:${root.dataset.contact}`;
}

/* "3 din 28 rezolvate" in the header and the menu; hidden until a case is solved. */
function renderProgress(view) {
  const n = solvedCount();
  // the number is bolded: mark its place with a NUL, then split the text around it
  const text = t("nav_solved", "\u0000", DATA ? DATA.cases.length : Number(progressEl.dataset.total));
  document.querySelectorAll("[data-progress]").forEach((el) => {
    const [pre, post] = text.split("\u0000");
    el.replaceChildren(pre, ...(post === undefined ? [] : [h("b", { text: String(n) }), post]));
    el.hidden = n === 0;
    if (view === "progress") el.setAttribute("aria-current", "page");
    else el.removeAttribute("aria-current");
  });
}

function render(scroll = true) {
  cleanups.splice(0).forEach((fn) => {
    try {
      fn();
    } catch (e) {
      /* a view that is already gone */
    }
  });
  reviewRefresh = null;
  const [view, arg] = parseHash();
  if (view !== "case") studyItem = null;
  // "Recapitulează" and "Caz nou" apply to the next session only
  if (view !== "practice") pendingMode = null;
  renderChrome(view);
  const y = window.scrollY;
  main.replaceChildren();
  if (!DATA) {
    put(h("p", { class: "tr-msg", text: t("loading") }));
    return;
  }
  const views = {
    home: viewCases,
    profile: viewProfile,
    learn: viewLearn,
    lesson: viewLesson,
    practice: viewPractice,
    case: viewCase,
    drills: viewDrills,
    drill: viewDrill,
    cases: viewCases,
    library: viewCases,
    progress: viewProgress,
    review: viewReview,
  };
  (views[view] || viewCases)(arg);
  if (scroll) {
    window.scrollTo(0, 0);
    main.focus({ preventScroll: true });
  } else {
    window.scrollTo(0, y);
  }
}

/* ---------------------------------------------------------------- viewer */
/* An ECG with its tools under it (figure bar) and its source on the right. The 12 leads are
   3 x 4 plus rhythm strips on wide screens and 6 x 2 on phones; strips stay strips.
   tools: extra buttons for the bar (the case screen's "12 leads" button). */
function makeViewer(c, { look = [], revealed = false, calipers = "off", span = 0.2, strip = null, marks = [], init = null,
  annotations = [], numbered = false, annOn = revealed, onFocusChange = null, tools = [], lockUntil = false } = {}) {
  // a monitor strip is one unnamed lead, drawn full length like a rhythm strip
  if (!strip && c.layout === "monitor") strip = { leads: ["MON"], window: null, full: true, rowH: 44 };
  const phone = window.matchMedia("(max-width: 820px)");
  // a 10 s strip on a narrow screen opens zoomed in, to scroll sideways
  const narrow = !!strip && window.matchMedia("(max-width: 700px)").matches;
  // a case can open at 5 mm/mV (very large complexes on a monitor strip); marks: the bands shown
  // now (a lesson's chosen set), so that a redraw shows them again
  const st = { zoom: narrow ? 2 : 1, gain: c.gain || 10, cal: calipers, hl: revealed && look.length > 0, revealed,
    anns: annotations, ann: annOn && annotations.length > 0, focus: null, hlNow: null, marks };
  const shownMarks = () => (st.ann ? localMarks(st.anns, numbered) : []);
  // shaded bands (P, QRS, PR segment...) may carry a label per language
  const bands = (list) => (list || []).map((m) => ({ ...m, label: tx(m.label) }));
  let view = null;
  let signal = null;
  const listeners = [];

  const readout = h("output", { class: "vw-readout", "aria-live": "polite" });
  const host = h("div", { class: "vw-ecg" }, h("p", { class: "vw-msg", text: t("loading") }));
  const hint = h("p", { class: "small vw-hint", text: t("cal_hint"), hidden: st.cal === "off" });
  const pressed = (b, on) => b.setAttribute("aria-pressed", String(on));
  const segBtn = (text, props) => h("button", { type: "button", ...props, text });
  // one labelled group of the toolbar: a caption and a segmented control
  const tool = (label, ...btns) => h("div", { class: "tool" }, label, " ", h("span", { class: "seg", role: "group", "aria-label": label }, btns));

  function setZoom(z) {
    st.zoom = z;
    zoomOut.disabled = z <= ZOOMS[0];
    zoomIn.disabled = z >= ZOOMS[ZOOMS.length - 1];
    pressed(zoomFit, z === ZOOMS[0]);
    if (!view) return;
    const sc = view.scroller;
    const frac = (sc.scrollLeft + sc.clientWidth / 2) / (sc.scrollWidth || 1);
    view.setZoom(z);
    sc.scrollLeft = frac * sc.scrollWidth - sc.clientWidth / 2;
  }

  function showReading(r) {
    if (!r) readout.textContent = "";
    else if (r.mode === "time") readout.textContent = t("cal_time", Math.round(r.ms), r.bpm ? Math.round(r.bpm) : "–");
    else readout.textContent = t("cal_volt", r.mv.toFixed(2), r.mm.toFixed(1));
  }

  // calipers: off, time or amplitude
  function setCal(m) {
    st.cal = m;
    calBtns.forEach(([k, b]) => pressed(b, k === m));
    hint.hidden = m === "off";
    if (!view) return;
    if (m === "off") {
      view.hideCalipers();
      showReading(null);
    } else {
      view.showCalipers(m, m === "time" ? init || [1, 1 + span] : undefined);
      view.overlay.focus({ preventScroll: true });
    }
  }
  const calBtns = [["off", t("tool_cal_off")], ["time", t("tool_calipers_time")], ["volt", t("tool_calipers_volt")]].map(([k, text]) =>
    [k, segBtn(text, { "aria-pressed": String(st.cal === k), onclick: () => setCal(k) })]);

  const zoomIn = segBtn("+", { "aria-label": t("tool_zoom_in"),
    onclick: () => setZoom(ZOOMS[Math.min(ZOOMS.length - 1, ZOOMS.indexOf(st.zoom) + 1)]) });
  const zoomOut = segBtn("\u2212", { "aria-label": t("tool_zoom_out"),
    onclick: () => setZoom(ZOOMS[Math.max(0, ZOOMS.indexOf(st.zoom) - 1)]) });
  const zoomFit = segBtn(t("tool_fit"), { "aria-pressed": String(st.zoom === ZOOMS[0]), onclick: () => setZoom(ZOOMS[0]) });
  zoomOut.disabled = st.zoom <= ZOOMS[0];

  // paper speed and gain, stated under the tracing and kept in step with the gain buttons
  const scale = h("span", { class: "vw-scale", text: t("ecg_scale", st.gain) });
  const gainBtns = [5, 10, 20].map((g) => [g, segBtn(String(g), { "aria-label": `${g} mm/mV`, "aria-pressed": String(g === st.gain),
    onclick: () => {
      st.gain = g;
      gainBtns.forEach(([k, b]) => pressed(b, k === g));
      scale.textContent = t("ecg_scale", g);
      view?.setGain(g);
    } })]);

  // the leads to look at, boxed on the tracing: once the answer is in (or as a profile's hint).
  // The case screen shows the button disabled until then (lockUntil); a lesson leaves it out.
  const hlOpen = () => st.revealed || !!tier()?.hints;
  const hlBtn = look.length
    ? h("button", {
      type: "button", class: "btn quiet sm", "aria-pressed": String(st.hl), hidden: !lockUntil && !hlOpen(), disabled: lockUntil && !hlOpen(),
      text: t("tool_highlight"),
      onclick: () => {
        st.hl = !st.hl;
        pressed(hlBtn, st.hl);
        view?.setHighlight(st.hl ? look : []);
      },
    })
    : null;

  // arrows and labels on the tracing: on once the answer is in (or straight away in a lesson)
  const annOpen = () => st.revealed || annOn;
  const annBtn = h("button", {
    type: "button", class: "btn quiet sm", "aria-pressed": String(st.ann), hidden: !annotations.length || (!lockUntil && !annOpen()),
    disabled: lockUntil && !annOpen(), text: t("tool_marks"),
    onclick: () => {
      st.ann = !st.ann;
      pressed(annBtn, st.ann);
      if (!st.ann && st.focus != null) {
        st.focus = null;
        onFocusChange?.(null);
      }
      view?.setAnnotations(shownMarks(), st.focus);
    },
  });

  const el = h("figure", { class: c.layout === "monitor" ? "vw vw-monitor" : "vw" },
    h("div", { class: "viewer" },
      h("div", { class: "toolbar" },
        tool(t("tool_zoom"), zoomOut, zoomFit, zoomIn),
        tool(t("tool_gain"), gainBtns.map(([, b]) => b)),
        h("div", { class: "tool" }, t("tool_calipers"), " ", h("span", { class: "seg", role: "group", "aria-label": t("tool_calipers") }, calBtns.map(([, b]) => b)), readout),
        h("div", { class: "right" }, tools, hlBtn, annBtn)),
      hint,
      host),
    h("p", { class: "credit" }, scale, " ", creditLine(c)),
    strip && h("p", { class: "small vw-rotate", text: t("rotate_hint") }),
  );

  function draw() {
    // a redraw (a phone turned across 820px) keeps the calipers where the reader left them
    const was = view?.cal?.mode === st.cal ? view.cal : null;
    view?.destroy();
    host.replaceChildren();
    view = new EcgView(host, signal, {
      layout: strip ? "strip" : phone.matches ? "6x2" : "standard", leads: strip?.leads, window: strip?.window, rowH: strip?.rowH,
      strips: c.strips || ["II"], zoom: st.zoom, gain: st.gain, labels: LEAD_LABELS[lang], maxPxmm: strip && !strip.full ? 8 : null,
      highlight: st.hlNow ?? (st.hl ? look : []), marks: bands(st.marks), annotations: shownMarks(),
    });
    if (st.focus != null && st.ann) view.setAnnotations(shownMarks(), st.focus);
    view.overlay.setAttribute("aria-label", t("tool_calipers"));
    view.onCalipers((r) => {
      showReading(r);
      listeners.forEach((fn) => fn(r));
    });
    if (st.cal === "time") {
      // 6 x 2 rows run 5 s, 3 x 4 rows 10 s: a pair past the end moves back, keeping its span
      const back = was ? Math.max(0, Math.max(was.a, was.b) - view.layout.dur) : 0;
      view.showCalipers("time", was ? [was.a - back, was.b - back] : init || [1, 1 + span]);
    } else if (st.cal !== "off") view.showCalipers(st.cal, was || undefined);
  }
  loadSignal(c.ecg_id)
    .then((ecg) => {
      if (!host.isConnected && !el.isConnected) return;
      signal = ecg;
      draw();
    })
    .catch(() => {
      host.replaceChildren(h("p", { class: "vw-msg", text: t("load_error") }));
    });
  // turning a phone or resizing a window across 820px switches between 6 x 2 and 3 x 4
  const relayout = () => signal && host.isConnected && draw();
  if (!strip) phone.addEventListener("change", relayout);
  onCleanup(() => {
    phone.removeEventListener("change", relayout);
    view?.destroy();
  });

  return {
    el,
    reveal() {
      st.revealed = true;
      if (hlBtn) {
        hlBtn.hidden = false;
        hlBtn.disabled = false;
        st.hl = true;
        pressed(hlBtn, true);
      }
      view?.setHighlight(look);
      if (st.anns.length) {
        annBtn.hidden = false;
        annBtn.disabled = false;
        st.ann = true;
        pressed(annBtn, true);
        view?.setAnnotations(shownMarks(), st.focus);
      }
    },
    reading: () => view?.reading() || null,
    onReading: (fn) => listeners.push(fn),
    setMarks(m) {
      st.marks = m || [];
      view?.setMarks(bands(st.marks));
    },
    setHighlight(leads) {
      st.hlNow = leads || [];
      view?.setHighlight(st.hlNow);
    },
    /* new marks (a lesson set or a guided frame); shown unless the reader switched them off */
    setAnnotations(list) {
      st.anns = list || [];
      st.focus = null;
      annBtn.hidden = !st.anns.length || (!lockUntil && !annOpen());
      annBtn.disabled = lockUntil && !annOpen();
      view?.setAnnotations(shownMarks());
    },
    /* false when this view cannot draw any mark of finding i (a strip of one lead) */
    showsFinding: (i) => (view ? view.showsFinding(i, localMarks(st.anns, numbered)) : true),
    /* show one finding's marks at full strength and bring them into view */
    focusFinding(i) {
      if (!st.anns.length) return null;
      const wasOn = st.ann;
      if (!st.ann) {
        st.ann = true;
        pressed(annBtn, true);
      }
      st.focus = wasOn && st.focus === i ? null : i;
      if (!view) return st.focus;
      view.setAnnotations(shownMarks(), st.focus);
      const x = st.focus == null ? null : view.annotationX(st.focus);
      const sc = view.scroller;
      const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
      if (x != null && sc.scrollWidth > sc.clientWidth) {
        sc.scrollTo({ left: Math.max(0, x - sc.clientWidth / 2), behavior });
      }
      const r = el.getBoundingClientRect();
      if (st.focus != null && (r.bottom < 60 || r.top > window.innerHeight - 60)) el.scrollIntoView({ block: "nearest", behavior });
      return st.focus;
    },
  };
}

/* ---------------------------------------------------------------- home */
/* A topic row of the case list (also used by Progres): the topic's title as a link, a line of text,
   and its case numbers; solved = filled, the next unsolved case = outlined. */
function topicRow(m, list, solved, next, note) {
  return h("div", { class: "topic" },
    h("div", null, h("h3", null, h("a", { href: `#practice-${m.id}`, text: tx(m.title) })), h("p", { text: note })),
    h("div", { class: "nums" }, list.map((c) =>
      h("a", { href: `#case-${c.id}`, class: solved.has(c.id) ? "done" : c === next ? "next" : null,
        "data-case": c.id, "data-num": c.num, text: String(c.num) }))));
}

/* The Cazuri view: where the trainer starts. A Continuă row once there is progress, then the
   case table by theme (the same table as the site home). Solved cases are muted with a tick. */
function viewCases() {
  if (DATA.tiers?.length && !tier()) return viewProfile();
  const cards = store.cards();
  const now = Date.now();
  const pool = practicePool(null);
  const planDue = Math.min(pool.filter((c) => isDue(cards[c.id], now)).length, SESSION_MAX);
  const planNew = Math.min(pool.filter((c) => !cards[c.id]).length, SESSION_NEW, SESSION_MAX - planDue);
  const solved = solvedSet();
  const mine = ORDER.filter((c) => shown(c) && c.num != null);
  const next = mine.filter((c) => !solved.has(c.id)).sort((a, b) => a.num - b.num)[0];
  const started = solved.size > 0 || Object.keys(cards).length > 0;
  // a plain click only: ctrl/cmd/shift-click opens a new tab and must not change this one
  const start = (mode) => (e) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    session = null;
    pendingMode = mode;
  };
  const hiddenCount = ORDER.filter((c) => !shown(c)).length;
  const themes = DATA.modules.map((m) => {
    const list = ORDER.filter((c) => c.module === m.id && c.num != null && (showAll || shown(c))).sort((a, b) => a.num - b.num);
    if (!list.length) return null;
    return topicRow(m, list, solved, solved.size > 0 ? next : null, tx(m.blurb));
  });
  put(h("div", { class: "cases-view" },
    h("div", { class: "page-head" }, h("h1", { text: t("cases_title") }), h("p", { text: t("cases_sub") })),
    started && mine.length > 0 && h("div", { class: "continue", "data-continue": "" },
      h("p", { text: next
        ? t("cases_continue_text", solved.size, mine.length, next.num, tx(DATA.modules.find((m) => m.id === next.module)?.title))
        : t("cases_continue_done", mine.length) }),
      (next || planDue + planNew > 0) && h("div", { class: "actions" },
        next ? h("a", { class: "btn", href: `#case-${next.id}`, text: t("cases_continue_cta", next.num) }) : null,
        planDue ? h("a", { class: "btn quiet", href: "#practice", onclick: start("due"), text: t("cases_review", planDue) }) : null,
        planNew ? h("a", { class: "btn quiet", href: "#practice", onclick: start("new"), text: t("cases_new") }) : null)),
    h("div", { class: "topics" }, themes),
    h("p", { class: "small cases-note", text: t("cases_note") }),
    hiddenCount ? h("p", { class: "small" },
      h("button", { type: "button", class: "btn quiet sm", "aria-pressed": String(showAll),
        text: t("library_show_all", hiddenCount),
        onclick: () => {
          showAll = !showAll;
          render(false);
        } })) : null,
    !store.persistent && h("p", { class: "small", text: t("progress_storage_off") }),
    h("section", { class: "measure" },
      h("h2", { text: t("cases_measure_label") }),
      h("p", { text: t("cases_measure_text") }),
      h("a", { class: "btn quiet", href: "#drills", text: t("cases_measure_cta") })),
  ));
}

/* ---------------------------------------------------------------- profile */
/* "Cine ești?": one answer tile per profile; a profile's own focus choices appear once it is picked. */
function viewProfile() {
  const cur = store.tier;
  const pick = (tr) => {
    if (tr.id !== cur) {
      store.setTier(tr.id);
      session = null;
      drill = null;
    }
    const first = (DATA.lessons || []).find((l) => lessonFit(l) === "required" && !store.lesson(l.id)?.done);
    location.hash = cur || !first ? "#cases" : "#learn";
    render(true);
  };
  const current = DATA.tiers.find((tr) => tr.id === cur);
  put(h("div", { class: "profile-view" },
    h("div", { class: "page-head" },
      h("h1", { text: t("profile_question") }),
      h("p", { class: "lede", text: t("profile_intro") })),
    h("ul", { class: "answers stack", "aria-label": t("profile_label") }, DATA.tiers.map((tr) => {
      const n = ORDER.filter((c) => c.tiers?.[tr.id] && c.tiers[tr.id] !== "skip").length;
      return h("li", null, h("button", { type: "button", class: "answer", "aria-pressed": String(tr.id === cur), onclick: () => pick(tr) },
        h("span", { class: "opt-text" },
          h("span", { class: "opt-name", text: tx(tr.name) }),
          h("span", { class: "opt-who", text: `${tx(tr.who)} ${t("module_cases", n)}` })),
        tr.id === cur && h("span", { class: "tag", text: t("profile_current") })));
    })),
    current && (tx(current.goals) || []).length > 0 && h("section", { class: "block" },
      h("div", { class: "panel" },
        h("h3", { text: t("lesson_goals") }),
        h("ul", { class: "dots" }, tx(current.goals).map((g) => h("li", { text: g }))))),
    current?.focus?.length > 0 && h("section", { class: "block" },
      h("h2", { text: t("profile_focus") }),
      h("div", { class: "tool" }, h("div", { role: "group", "aria-label": t("profile_focus"), class: "seg" }, current.focus.map((f) =>
        h("button", { type: "button", "aria-pressed": String((store.focus || current.focus[0].id) === f.id), text: tx(f.name),
          onclick: () => {
            store.setFocus(f.id);
            session = null;
            render(false);
          } }))))),
    h("p", { class: "small profile-note", text: t("profile_note") }),
  ));
}

/* ---------------------------------------------------------------- lessons */
/* required | optional | skip for the learner's profile */
function lessonFit(l) {
  const tr = tier();
  return tr ? l.tiers?.[tr.id] || "optional" : "required";
}

const COURSES = ["basics", "full"];
const courseOf = (l) => l.course || "full";

/* The lessons of one course that this profile sees, in order. */
function courseLessons(course) {
  return (DATA.lessons || []).filter((l) => courseOf(l) === course && lessonFit(l) !== "skip");
}

/* "Pasul 4: unda P" -> "Unda P": the step number stands in its disc beside the name. */
function stepName(title) {
  const name = String(title || "").replace(/^(Pasul|Step) \d+:\s*/, "");
  return name.charAt(0).toUpperCase() + name.slice(1);
}

const lessonDone = (l) => !!store.lesson(l.id)?.done;

/* One lesson of the list: its number in a disc (filled once done), the title, a line about it,
   and its length. A done lesson also says so in words. */
function lessonItem(l, n, name) {
  const done = lessonDone(l);
  const side = [lessonFit(l) === "optional" ? t("lesson_optional") : null, t("minutes", l.minutes), done ? t("learn_done") : null].filter(Boolean);
  return h("li", { class: done ? "lrow done" : "lrow", "data-lesson": l.id },
    n > 0 ? h("span", { class: "disc", "aria-hidden": "true", text: String(n) }) : h("span", { class: "disc-gap", "aria-hidden": "true" }),
    h("div", null,
      h("h3", null, h("a", { href: `#lesson-${l.id}`, text: name }), " ", reviewTag(`lesson-${l.id}`)),
      h("p", { text: tx(l.summary) })),
    h("p", { class: "lside", text: side.join(" · ") }));
}

/* The Lecții view: the beginners' course first (the intro and the eight reading steps, as on
   the site home), then the full course when its lessons are live. */
function viewLearn() {
  const basics = courseLessons("basics");
  const full = courseLessons("full");
  put(h("div", { class: "learn-view" },
    h("div", { class: "page-head" },
      h("h1", { text: t("nav_learn") }),
      h("p", { class: "lede", text: t("learn_intro") }),
      tier() && h("p", { class: "small", text: t("learn_profile", tx(tier().name)) })),
    basics.length > 0 && h("section", { class: "block", "data-course": "basics" },
      h("h2", { text: t("learn_steps_label") }),
      h("p", { class: "small", text: t("learn_steps_sub", basics.length) }),
      h("ol", { class: "lessons" }, basics.map((l) => lessonItem(l, l.step || 0, stepName(tx(l.title)))))),
    full.length > 0 && h("section", { class: "block", "data-course": "full" },
      h("h2", { text: t("learn_full_label") }),
      h("p", { class: "small", text: t("learn_progress", full.filter(lessonDone).length, full.length) }),
      h("ol", { class: "lessons" }, full.map((l, i) => lessonItem(l, i + 1, tx(l.title))))),
  ));
}

/* The text column of a lesson (about 760px); ECG figures use the full width. */
const lessonBody = (...kids) => h("div", { class: "ls-body" }, ...kids);

function viewLesson(id, reviewing = false) {
  const l = LESSONS.get(id);
  if (!l) return viewLearn();
  const basics = courseOf(l) === "basics";
  const list = (DATA.lessons || []).filter((x) => courseOf(x) === courseOf(l) && (lessonFit(x) !== "skip" || x.id === id));
  const i = list.findIndex((x) => x.id === id);
  const next = list[i + 1];
  const prev = list[i - 1];
  const finish = h("button", { type: "button", class: "btn",
    text: next ? t(basics ? "lesson_next" : "lesson_finish_next") : t("lesson_finish"),
    onclick: () => {
      store.finishLesson(l.id);
      location.hash = next ? `#lesson-${next.id}` : "#learn";
    } });
  const crumbs = h("div", { class: "crumbs" },
    h("a", { class: "btn quiet sm", href: "#learn", text: t("learn_all") }),
    h("span", { class: "topic-name", text: basics && l.step ? t("reading_step", l.step) : t("lesson_of", i + 1, list.length) }),
    h("nav", { class: "nums", "aria-label": t(basics ? "learn_steps_label" : "learn_full_label") }, list.filter((x) => !basics || x.step > 0).map((x, k) =>
      h("a", { href: `#lesson-${x.id}`, class: x.id === id ? "cur" : lessonDone(x) ? "done" : null,
        "aria-current": x.id === id ? "page" : null, title: basics ? stepName(tx(x.title)) : tx(x.title),
        "aria-label": `${basics ? stepName(tx(x.title)) : tx(x.title)}${x.id !== id && lessonDone(x) ? `, ${t("learn_done")}` : ""}`,
        text: String(basics ? x.step : k + 1) }))));
  const objectives = tx(l.objectives) || [];
  put(
    h("article", { class: "lesson" },
      crumbs,
      h("div", { class: "case-title" }, h("h1", { text: tx(l.title) })),
      objectives.length > 0 && lessonBody(h("div", { class: "panel goals" },
        h("h3", { text: t("lesson_goals") }),
        h("ul", { class: "dots" }, objectives.map((o) => h("li", { text: o }))))),
      l.steps.filter((step) => reviewing || !step.only || !tier() || step.only.includes(tier().id))
        .map((step) => [
          reviewing && step.only && lessonBody(h("p", { class: "small ls-only", text: t("lesson_only", step.only.map((x) => tx(TIERS.get(x)?.name) || x).join(", ")) })),
          lessonStep(l, step)]),
      !reviewing && h("div", { class: "case-next lesson-end" },
        finish,
        prev && h("a", { class: "btn quiet", href: `#lesson-${prev.id}`, text: t(basics ? "lesson_prev_step" : "lesson_prev") }),
        lessonDone(l) && h("p", { class: "small", text: t("lesson_done_note") })),
    ),
  );
}

function paragraphs(v) {
  const list = tx(v);
  return (Array.isArray(list) ? list : [list]).filter(Boolean).map((x) => h("p", { text: x }));
}

function lessonStep(l, step) {
  if (step.type === "text") return h("section", { class: "ls-step ls-text" }, lessonBody(h("h2", { text: tx(step.heading) }), paragraphs(step.body)));
  if (step.type === "diagram") {
    return h("section", { class: "ls-step" }, lessonBody(h("figure", { class: "panel ls-diagram" },
      diagram(step.name, lang),
      step.caption && h("figcaption", { class: "small", text: tx(step.caption) }))));
  }
  if (step.type === "figure") return lessonFigure(step);
  if (step.type === "guided") return lessonGuided(l, step);
  if (step.type === "task") return lessonTask(l, step);
  if (step.type === "check") return lessonCheck(l, step);
  if (step.type === "cases") {
    return h("section", { class: "ls-step ls-cases" }, lessonBody(h("h2", { text: tx(step.heading) }), paragraphs(step.body),
      h("ul", { class: "rows" }, step.cases.filter((cid) => CASES.has(cid)).map((cid) =>
        h("li", null, h("a", { href: `#case-${cid}`, text: dxName(CASES.get(cid).answer) }), statusTag(cid))))));
  }
  return null;
}

/* A real ECG strip with teaching marks; optional buttons switch between sets of marks. */
function lessonFigure(step) {
  const sets = step.sets || [];
  const pseudo = { ecg_id: step.ecg, strips: step.strips, source: step.source, layout: step.monitor ? "monitor" : null, gain: step.gain };
  const setAnns = (set) => [...(step.annotations || []), ...(set?.annotations || [])];
  const viewer = makeViewer(pseudo, {
    strip: step.layout === "standard" ? null : { leads: step.leads || ["II"], window: step.window },
    marks: sets.length ? sets[0].marks : step.marks || [],
    look: step.look || [], revealed: !!step.look, annotations: setAnns(sets[0]), annOn: true,
  });
  let current = 0;
  const btns = sets.map((set, k) => h("button", { type: "button", "aria-pressed": String(k === 0), text: tx(set.label),
    onclick: () => {
      current = k;
      btns.forEach((b, j) => b.setAttribute("aria-pressed", String(j === current)));
      viewer.setMarks(set.marks);
      viewer.setAnnotations(setAnns(set));
      note.textContent = tx(set.note) || "";
    } }));
  const note = h("p", { class: "ls-note", "aria-live": "polite", text: sets.length ? tx(sets[0].note) || "" : "" });
  return h("section", { class: "ls-step ls-figure" },
    lessonBody(h("h2", { text: tx(step.heading) }), paragraphs(step.body),
      btns.length > 1 && h("div", { class: "tool sets" }, t("lesson_show"), " ",
        h("span", { class: "seg", role: "group", "aria-label": t("lesson_show") }, btns))),
    viewer.el,
    (sets.length > 0 || step.caption) && lessonBody(note, step.caption && h("p", { class: "small", text: tx(step.caption) })));
}

/* One tracing explained frame by frame: each frame adds its own arrows, labels and lead
   boxes, with a short text. Back and Next walk through the frames. */
function lessonGuided(l, step) {
  const frames = step.frames || [];
  const pseudo = { ecg_id: step.ecg, strips: step.strips, source: step.source, layout: step.monitor ? "monitor" : null, gain: step.gain };
  const viewer = makeViewer(pseudo, {
    strip: step.layout === "standard" ? null : { leads: step.leads || ["II"], window: step.window },
    marks: frames[0]?.marks || [], annotations: frames[0]?.annotations || [], annOn: true,
  });
  let k = 0;
  const count = h("p", { class: "small gd-count" });
  const title = h("h3", { class: "gd-title" });
  const text = h("div", { class: "gd-text" });
  const prev = h("button", { type: "button", class: "btn quiet", text: t("guided_prev"), onclick: () => go(k - 1) });
  const next = h("button", { type: "button", class: "btn", text: t("guided_next"), onclick: () => go(k + 1) });
  const dots = frames.map((f, i) => h("button", { type: "button", class: "gd-dot", text: String(i + 1),
    "aria-label": `${t("guided_goto", i + 1)}: ${tx(f.title)}`, onclick: () => go(i) }));
  const body = h("div", { class: "panel gd-frame", "aria-live": "polite" }, count, title, text);
  function go(i, first = false) {
    k = Math.max(0, Math.min(frames.length - 1, i));
    const f = frames[k];
    count.textContent = t("guided_of", k + 1, frames.length);
    title.textContent = tx(f.title);
    text.replaceChildren(...paragraphs(f.text));
    dots.forEach((d, j) => d.setAttribute("aria-current", j === k ? "step" : "false"));
    // keep keyboard focus on the frame controls when the pressed button becomes disabled
    if (k === frames.length - 1 && document.activeElement === next) prev.focus();
    if (k === 0 && document.activeElement === prev) next.focus();
    prev.disabled = k === 0;
    next.disabled = k === frames.length - 1;
    if (!first) {
      viewer.setMarks(f.marks || []);
      viewer.setAnnotations(f.annotations || []);
    }
    viewer.setHighlight(f.highlight || []);
  }
  go(0, true);
  return h("section", { class: "ls-step ls-guided" },
    lessonBody(h("h2", { text: tx(step.heading) }), paragraphs(step.body)),
    viewer.el,
    lessonBody(
      h("div", { class: "gd-nav" }, h("div", { class: "gd-dots nums" }, dots), h("div", { class: "gd-btns" }, prev, next)),
      body,
      step.caption && h("p", { class: "small", text: tx(step.caption) })));
}

/* Measure something with the calipers; checked against the reference with a tolerance. */
function lessonTask(l, step) {
  const pseudo = { ecg_id: step.ecg, strips: step.strips, source: step.source, layout: step.monitor ? "monitor" : null, gain: step.gain };
  // rr, pr, qrs, qt and rate use time calipers; volt (ST, R height) voltage calipers; count none
  const mode = step.measure === "volt" ? "volt" : step.measure === "count" ? "off" : "time";
  const viewer = makeViewer(pseudo, {
    strip: { leads: step.leads || ["II"], window: step.window },
    calipers: mode, init: mode === "time" ? step.init : null, marks: step.marks || [],
  });
  const unit = step.unit || (mode === "volt" ? "mm" : mode === "off" ? "count" : "ms");
  const fromCal = (r) => {
    if (r?.mode === "volt") return Math.round(r.mm * 2) / 2;
    if (r?.mode === "time") return Math.round(unit === "bpm" ? r.bpm : r.ms);
    return NaN;
  };
  const input = h("input", { type: "number", inputmode: mode === "volt" ? "decimal" : "numeric", step: mode === "volt" ? "0.5" : "1",
    min: "0", max: "3000", autocomplete: "off", "aria-label": tx(step.label) || t("drill_value") });
  const result = h("div", { class: "dr-result", "aria-live": "polite" });
  const prior = store.lesson(l.id)?.checks?.[step.id];
  const check = h("button", { type: "button", class: "btn", text: t("drill_submit") });
  const useCal = mode === "off" ? null : h("button", { type: "button", class: "btn quiet", text: t("drill_use_calipers"),
    onclick: () => {
      const v = fromCal(viewer.reading());
      if (Number.isFinite(v)) input.value = v;
    } });
  check.addEventListener("click", () => {
    let v = parseFloat(String(input.value).replace(",", "."));
    if (!Number.isFinite(v)) {
      v = fromCal(viewer.reading());
      if (Number.isFinite(v)) input.value = v;
    }
    if (!Number.isFinite(v)) return input.focus();
    const ok = Math.abs(v - step.ref) <= step.tol + 1e-9;
    store.logCheck(l.id, step.id, ok);
    const u = { bpm: t("per_min"), mm: " mm", count: "", ms: " ms" }[unit] ?? ` ${unit}`;
    result.className = `dr-result ${ok ? "good" : "off"}`;
    result.replaceChildren(
      h("p", { class: `dr-verdict ${ok ? "good" : "off"}`, text: t(ok ? "drill_good" : "drill_off") }),
      h("dl", { class: "dr-nums" },
        h("div", null, h("dt", { text: t("drill_reference") }), h("dd", { text: `${num(step.ref)}${u}` })),
        h("div", null, h("dt", { text: t("drill_yours") }), h("dd", { text: `${num(mode === "volt" ? v : Math.round(v))}${u}` }))),
      h("p", { text: tx(step.explain) }));
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") check.click();
  });
  return h("section", { class: "ls-step ls-task" },
    lessonBody(h("h2", { text: t("lesson_task") }), h("p", { class: "task-q", text: tx(step.prompt) }), paragraphs(step.body)),
    viewer.el,
    lessonBody(h("div", { class: "panel dr-panel" },
      h("div", { class: "dr-row" }, input, useCal, check),
      h("p", { class: "small", text: t(mode === "off" ? "lesson_count_hint" : mode === "volt" ? "lesson_volt_hint" : "lesson_task_hint") }),
      prior != null ? h("p", { class: "small", text: t(prior ? "lesson_task_done" : "lesson_task_tried") }) : null,
      result)));
}

function lessonCheck(l, step) {
  const out = h("div", { class: "fu-result", "aria-live": "polite" });
  const f = step.figure;
  const viewer = f ? makeViewer({ ecg_id: f.ecg, strips: f.strips, source: f.source, layout: f.monitor ? "monitor" : null, gain: f.gain }, {
    strip: f.layout === "standard" ? null : { leads: f.leads || ["II"], window: f.window },
    annotations: f.annotations || [], annOn: false, look: f.look || [],
  }) : null;
  const rows = answerRows(step.options.map(tx), (i) => {
    store.logCheck(l.id, step.id, i === step.answer);
    viewer?.reveal();
    rows.mark(i, step.answer);
    out.replaceChildren(...[
      h("p", { class: "verdict", text: `${t(i === step.answer ? "correct" : "wrong")}.` }),
      h("p", { text: tx(step.explain) }),
      f?.annotations?.length && h("p", { class: "small", text: t("check_marks") })].filter(Boolean));
  });
  return h("section", { class: "ls-step ls-check" },
    lessonBody(h("h2", { text: t("lesson_check") }), h("h3", { class: "q", text: tx(step.question) })),
    viewer?.el,
    lessonBody(rows.el, out));
}

/* ---------------------------------------------------------------- practice */
let session = null;
let pendingMode = null; // "due" or "new": set by the buttons on the Cazuri view for the next session only

function newSession(key, module, mode) {
  const cards = store.cards();
  const now = Date.now();
  let pool = practicePool(module);
  if (mode === "due") pool = pool.filter((c) => isDue(cards[c.id], now));
  if (mode === "new") pool = pool.filter((c) => !cards[c.id]);
  const { ids, extra } = buildSession(pool, cards, now, {
    max: SESSION_MAX, newMax: mode === "due" ? 0 : module ? SESSION_MAX : SESSION_NEW,
  });
  return {
    key, extra, pos: 0, finished: false,
    items: ids.map((id) => ({ id, order: shuffle(optionsFor(CASES.get(id))), retry: false, chosen: null })),
    first: new Map(), // case id -> correct on first try
    requeued: new Set(),
  };
}

function viewPractice(module) {
  if (module && !MODULES.has(module)) module = null;
  const key = `${store.tier}:${module || "all"}`;
  if (!session || session.key !== key || session.finished) session = newSession(key, module, module ? null : pendingMode);
  pendingMode = null;
  if (!session.items.length) {
    put(h("div", { class: "page-head" }, h("h1", { text: t("practice_empty_title") }),
      h("p", { class: "lede" }, t("progress_none"), " ", h("a", { href: "#cases", text: t("progress_none_link") }), ".")));
    return;
  }
  if (session.pos >= session.items.length) return sessionDone();

  const s = session;
  const item = s.items[s.pos];
  const c = CASES.get(item.id);
  const next = s.items[s.pos + 1];
  if (next) loadSignal(CASES.get(next.id).ecg_id).catch(() => {});

  const advance = () => {
    s.pos += 1;
    render(true);
  };
  caseScreen(c, {
    item,
    // the theme only in a theme's session: in a mixed one it would hint at the answer
    top: h("div", { class: "crumbs" },
      h("a", { class: "btn quiet sm cs-quit", href: "#cases", text: t("session_quit") }),
      h("span", { class: "topic-name cs-count", text: t("session_of", Math.min(s.pos + 1, s.items.length), s.items.length) }),
      module && h("span", { class: "topic-name", text: tx(MODULES.get(module).title) }),
      s.extra && s.pos === 0 && h("span", { class: "small", text: t("extra_note") })),
    scheduled: !s.extra,
    onAnswer(chosen, ok) {
      store.logAnswer(c.id, chosen, ok);
      const firstTry = !item.retry && !s.first.has(c.id);
      if (firstTry) s.first.set(c.id, ok);
      if (!ok) {
        if (firstTry) store.setCard(c.id, grade(store.card(c.id), "again"));
        if (!s.requeued.has(c.id)) {
          s.requeued.add(c.id);
          s.items.push({ id: c.id, order: shuffle(optionsFor(c)), retry: true, chosen: null });
        }
      }
    },
    onRate(rating) {
      if (!item.retry && !s.extra) store.setCard(c.id, grade(store.card(c.id), rating));
      advance();
    },
    onNext: advance,
  });
}

function sessionDone() {
  const s = session;
  s.finished = true;
  const right = [...s.first.values()].filter(Boolean).length;
  put(doneView(t("session_score", right, s.first.size), t("session_next_due"),
    h("a", { class: "btn", href: "#cases", text: t("back_home") }),
    h("button", { type: "button", class: "btn", text: t("session_more"),
      onclick: () => {
        session = null;
        render(true);
      } })));
}

/* The end of a practice session or a drill: the score, what comes next, two buttons. */
function doneView(score, note, ...buttons) {
  return h("div", { class: "done-view" },
    h("div", { class: "page-head" }, h("h1", { text: t("session_done") }), h("p", { class: "lede", text: score })),
    note && h("p", { class: "done-note", text: note }),
    h("div", { class: "case-next" }, buttons));
}

/* Answer tiles with a letter disc (A, B, C...); once answered, a word on the right tile and on the
   reader's tile, so the result never rests on colour alone. */
function answerRows(labels, onPick) {
  const rows = labels.map((text, i) => {
    const tag = h("span", { class: "tag" });
    const b = h("button", { type: "button", class: "answer", onclick: () => onPick(i) },
      h("span", { class: "k", "aria-hidden": "true" }, String.fromCharCode(65 + i)), text, tag);
    return { b, tag };
  });
  const el = h("ul", { class: "answers" }, rows.map(({ b }) => h("li", null, b)));
  return {
    el,
    buttons: rows.map(({ b }) => b),
    mark(chosen, answer) {
      el.classList.add("done");
      rows.forEach(({ b, tag }, i) => {
        b.disabled = true;
        if (i === answer) {
          b.classList.add("right");
          tag.textContent = t(chosen === answer ? "correct" : "answer_right");
        } else if (i === chosen) {
          b.classList.add("wrong");
          tag.textContent = t("answer_yours");
        }
      });
    },
  };
}

/* A heading the reader can land on (focus moves to the first one after an answer). */
function landing(tag, text, props = null) {
  return h(tag, { tabindex: "-1", "data-land": "", ...props, text });
}

/* "Femeie, 67 de ani. Caz ușor." A monitor strip says what it is. */
function caseMeta(c) {
  const level = t("case_level", c.level);
  return `${patientLine(c)}.${level ? ` ${level}.` : ""}`;
}

/* One case: its number, the ECG, the question with its answer tiles and, once answered, what
   the case teaches and how it went. Used by #case-<id> (crumbs with the topic's case numbers,
   and links to the next case) and by practice sessions (crumbs with the session count).
   top: the crumbs bar. links: the next row's buttons (a session has none and gets "Continuă"). */
function caseScreen(c, { top, links = [], item, scheduled = true, onAnswer, onRate, onNext }) {
  // nurses and paramedics start on the rhythm strip, as on a monitor; the 12-lead is one tap away
  const stripFirst = tier()?.first_view === "strip" && c.layout !== "monitor";
  // the numbered findings below the answer follow the viewer's focused finding
  const findingWatchers = [];
  const syncFindings = (on) => findingWatchers.forEach((fn) => fn(on));
  const notes = { annotations: c.annotations || [], numbered: true, onFocusChange: syncFindings, lockUntil: true };
  let locked = !!item.chosen;
  const full = stripFirst ? h("button", { type: "button", class: "btn quiet sm", text: t("show_12lead"),
    onclick: () => {
      const v = makeViewer(c, { look: c.look || [], revealed: locked, ...notes });
      viewer.el.replaceWith(v.el);
      viewer = v;
      syncFindings(null);
    } }) : null;
  let viewer = makeViewer(c, { look: c.look || [], revealed: locked, ...notes, tools: [full],
    strip: stripFirst ? { leads: [(c.strips || ["II"])[0]], window: null, full: true } : null });
  const onFinding = (i) => {
    let on = viewer.focusFinding(i);
    // a finding that the rhythm strip cannot show opens the 12-lead first
    if (on === i && full?.isConnected && !viewer.showsFinding(i)) {
      full.click();
      on = viewer.focusFinding(i);
    }
    syncFindings(on);
    return on;
  };
  onFinding.watch = (fn) => findingWatchers.push(fn);

  const answers = answerRows(item.order.map(optionLabel), (i) => choose(item.order[i]));
  const verdict = h("p", { class: "verdict", "aria-live": "polite", hidden: true });
  const back = h("p", { class: "small case-lesson", hidden: true });
  const after = h("div", { class: "case-after" });

  function showAnswer(chosen, focus) {
    const ok = chosen === c.answer;
    answers.mark(item.order.indexOf(chosen), item.order.indexOf(c.answer));
    verdict.hidden = false;
    verdict.textContent = ok ? t("case_verdict_right") : t("case_verdict_wrong", dxName(c.answer));
    const lesson = ok ? null : lessonFor(c.answer);
    back.hidden = !lesson;
    if (lesson) back.replaceChildren(`${t("lesson_back")} `, h("a", { href: `#lesson-${lesson.id}`, text: tx(lesson.title) }));
    // follow-up questions come before the explanation, which would give their answers away
    const rest = h("div", { class: "case-rest" }, explainBlocks(c, chosen, item.order, { onFinding }));
    const fu = followups(c, item, () => { rest.hidden = false; });
    rest.hidden = fu.pending;
    after.replaceChildren(...[fu.el, rest, rateBlock(ok), nextRow(ok)].filter(Boolean));
    // keyboard and screen-reader users land on the result
    if (focus) [...after.querySelectorAll("[data-land]")].find((x) => x.offsetParent)?.focus();
  }

  function choose(key) {
    if (locked) return;
    locked = true;
    item.chosen = key;
    viewer.reveal();
    onAnswer(key, key === c.answer);
    renderProgress("case");
    showAnswer(key, true);
  }

  const rated = (ok) => ok && !item.retry;
  function rateBlock(ok) {
    if (!rated(ok)) return null;
    return h("section", { class: "block" },
      landing("h2", t("rate_title")),
      h("div", { class: "rate" }, ["hard", "good", "easy"].map((r) =>
        h("button", { type: "button", class: "btn quiet sm", text: t(`rate_${r}`), onclick: () => onRate(r) }))),
      scheduled && h("p", { class: "small rate-note", text: t("rate_note") }));
  }

  function nextRow(ok) {
    const own = !rated(ok) && !links.length
      ? h("button", { type: "button", class: "btn", text: t("next"), onclick: ok ? () => onRate("good") : onNext })
      : null;
    return h("div", { class: "case-next" }, links, own, reportForm(c));
  }

  put(
    h("div", { class: "case-view" },
      top,
      h("div", { class: "case-title" },
        h("h1", { text: t("case_title", c.num) }),
        h("p", { text: caseMeta(c) }),
        c.vignette && h("p", { class: "vignette", text: tx(c.vignette) })),
      viewer.el,
      h("section", { class: "question" }, h("h2", { text: questionFor(c) }), answers.el, verdict, back),
      after,
    ),
  );

  if (item.chosen) showAnswer(item.chosen, false);

  const onKey = (e) => {
    if (locked || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target.closest("input, textarea, select, .ecg-overlay")) return;
    const i = "1234".indexOf(e.key) >= 0 ? "1234".indexOf(e.key) : "abcd".indexOf(e.key.toLowerCase());
    if (i >= 0 && answers.buttons[i]) {
      e.preventDefault();
      answers.buttons[i].click();
    }
  };
  document.addEventListener("keydown", onKey);
  onCleanup(() => document.removeEventListener("keydown", onKey));
}

/* The findings of a case. Findings with marks on the tracing get a button (the same number as
   on the ECG) and show their marks when tapped. */
function findingsList(c, onFinding) {
  const list = tx(c.findings) || [];
  const marked = new Set((c.annotations || []).map((a) => a.finding).filter((i) => i != null));
  if (!marked.size || !onFinding) return [h("ul", { class: "dots" }, list.map((f) => h("li", { text: f })))];
  const btns = [];
  const sync = (on) => btns.forEach(([k, x]) => x.setAttribute("aria-pressed", String(on === k)));
  onFinding.watch?.(sync);
  const items = list.map((f, i) => {
    const n = h("span", { class: "n", "aria-hidden": "true", text: String(i + 1) });
    if (!marked.has(i)) return h("li", null, h("span", { class: "finding" }, n, h("span", { text: f })));
    const b = h("button", { type: "button", class: "finding", "aria-pressed": "false",
      "aria-label": `${t("finding_show", i + 1)}: ${f}`,
      onclick: () => sync(onFinding(i)) },
    n, h("span", { text: f }));
    btns.push([i, b]);
    return h("li", null, b);
  });
  return [h("ol", { class: "findings" }, items)];
}

/* What a case teaches once it is answered, as blocks: the interpretation beside the
   measurements and the conclusion; what to do (a panel of its own for nurses and paramedics,
   folded under the conclusion for everyone else); the ECG criteria and pitfalls of the right
   diagnosis, with a link to its A to Z page; why not each other option (the reader's wrong pick
   first); the deeper note (specialists only). A block with nothing to show is left out. */
function explainBlocks(c, chosen, order, { onFinding = null } = {}) {
  const depth = tier()?.explain || "standard";
  const action = tx(c.action) || tx(DATA.diagnoses[c.answer]?.action);
  const actionBody = () => [h("p", { text: action }), h("p", { class: "small", text: t("action_note") })];
  const caps = [
    (c.annotations || []).some((a) => a.finding != null) && onFinding ? t("findings_tap") : "",
    c.look?.length ? t("look_here") : "",
  ].filter(Boolean);
  const dx = DATA.diagnoses[c.answer] || {};
  const list = (v) => (v ? v[lang] || v.ro || [] : []);
  const criteria = list(dx.criteria), pitfalls = list(dx.pitfalls); // the same approved text as the A to Z page
  const azHref = dx.az?.[lang]; // set by the build when the diagnosis has an A to Z page
  const others = order.filter((k) => k !== c.answer).sort((a, b) => (b === chosen) - (a === chosen));
  const panel = (title, ...body) => h("div", { class: "panel" }, h("h3", { text: title }), body);
  return [
    h("section", { class: "block" },
      h("div", { class: "pair" },
        h("div", { class: "panel" },
          landing("h3", t("case_interpretation")),
          tx(c.rhythm) && h("p", { class: "rhythm", text: tx(c.rhythm) }),
          findingsList(c, onFinding),
          caps.length > 0 && h("p", { class: "small", text: caps.join(" ") })),
        panel(t("case_measurements"), readTable(c),
          h("p", { class: "small", text: t(c.layout === "monitor" ? "measured_note_monitor" : c.source.dataset === "mimic" ? "measured_note_mimic" : "measured_note") }))),
      h("div", { class: "concl" },
        h("h3", { text: t("case_conclusion") }),
        h("p", { text: tx(c.takeaway) }),
        action && depth !== "action" && h("details", { class: "case-more" },
          h("summary", { text: t("action_title") }), actionBody()))),
    action && depth === "action" && h("section", { class: "block" }, panel(t("action_title"), actionBody())),
    (criteria.length > 0 || pitfalls.length > 0 || azHref) && h("section", { class: "block" },
      h("h2", { text: dxName(c.answer) }),
      (criteria.length > 0 || pitfalls.length > 0) && h("div", { class: "pair even" },
        criteria.length > 0 && panel(t("case_criteria"), h("ul", { class: "dots" }, criteria.map((x) => h("li", { text: x })))),
        pitfalls.length > 0 && panel(t("case_pitfalls"), h("ul", { class: "dots" }, pitfalls.map((x) => h("li", { text: x }))))),
      azHref && h("p", { class: "az-link" }, h("a", { href: azHref, text: t("case_az", dxName(c.answer)) }))),
    h("section", { class: "block" },
      h("h2", { text: t("case_why_not") }),
      h("dl", { class: "rows why" }, others.map((k) => h("div", null,
        h("dt", null, dxName(k), k === chosen && h("span", { class: "yours", text: t("answer_yours") })),
        h("dd", { text: tx(DATA.diagnoses[k]?.tell) }))))),
    depth === "deep" && tx(c.deep) && h("section", { class: "block" },
      panel(t("case_deep"), h("p", { class: "small", text: t("case_deep_sub") }), h("p", { text: tx(c.deep) }))),
  ].filter(Boolean);
}

/* Follow-up questions for the learner's profile, asked once the main answer is in.
   item remembers the answers when the screen redraws. */
function followups(c, item, onDone) {
  const list = followupsFor(c);
  const answers = item ? (item.follow ||= {}) : {};
  const left = () => list.filter((f) => !(f.id in answers)).length;
  if (!list.length) return { el: null, pending: false };
  const skip = h("button", { type: "button", class: "btn quiet sm fu-skip", text: t("follow_skip"),
    onclick: () => {
      skip.hidden = true;
      onDone?.();
    } });
  const blocks = list.map((f) => {
    const out = h("p", { class: "fu-out", "aria-live": "polite" });
    const rows = answerRows(f.options.map(tx), (i) => {
      if (f.id in answers) return;
      answers[f.id] = i;
      store.logFollow(c.id, f.id, i === f.answer);
      mark(i);
      if (!left()) {
        skip.hidden = true;
        onDone?.();
      }
    });
    function mark(i) {
      rows.mark(i, f.answer);
      out.replaceChildren(h("b", { text: `${t(i === f.answer ? "correct" : "wrong")}.` }), " ", tx(f.explain));
    }
    if (f.id in answers) mark(answers[f.id]);
    return h("div", { class: "panel fu-block" },
      h("p", { class: "small", text: STRINGS[lang][`follow_${f.kind}`] ? t(`follow_${f.kind}`) : t("follow_title") }),
      h("h3", { class: "fu-q", text: tx(f.question) }),
      rows.el, out);
  });
  const pending = left() > 0;
  skip.hidden = !pending;
  return { el: h("section", { class: "block" }, landing("h2", t("followups_title")), blocks, skip), pending };
}

/* The measurements as a two-column table (the rhythm is in the interpretation). */
function readTable(c) {
  const m = c.measure;
  const ms = (k) => (m[k] != null ? `${mval(c, k)} ms` : t("na"));
  let qt = t("na");
  if (m.qt != null) qt = m.qtc_b != null ? `${mval(c, "qt")} / ${mval(c, "qtc_b")} ms` : `${mval(c, "qt")} ms`;
  const rows = [
    [t("row_rate"), m.hr != null ? `${mval(c, "hr")}${t("per_min")}` : t("na")],
    [t("row_pr"), ms("pr")],
    [t("row_qrs"), ms("qrs")],
    [t("row_qt"), qt],
    [t("row_axis"), m.axis != null ? `${angle(m.axis)} (${axisClass(m.axis)})` : t("na")],
  ].filter(([, v]) => c.layout !== "monitor" || v !== t("na"));
  return h("table", { class: "meas" },
    h("tbody", null, rows.map(([k, v]) => h("tr", null, h("th", { scope: "row", text: k }), h("td", { text: v })))));
}

function reportForm(c) {
  // Live site without a database: no form, no stored data, just an email link.
  const contact = root.dataset.contact;
  if (!PREVIEW && contact) {
    // the case number for the reader, the internal code for the owner
    const subject = encodeURIComponent(t("report_subject", c.num, c.id));
    return h("p", { class: "small report" }, t("report_by_email"), " ",
      h("a", { href: `mailto:${contact}?subject=${subject}`, text: contact }),
      ` ${t("report_case_id", c.num, c.id)}.`);
  }
  const ta = h("textarea", { rows: "3", placeholder: t("report_placeholder"), "aria-label": t("report_error") });
  const msg = h("span", { class: "small", "aria-live": "polite" });
  const send = h("button", { type: "button", class: "btn quiet sm", text: t("report_send") });
  send.addEventListener("click", async () => {
    const text = ta.value.trim();
    if (!text) return ta.focus();
    if (!db) {
      msg.textContent = t("review_need_db");
      return;
    }
    send.disabled = true;
    try {
      await db.collection("reports").add({
        caseId: c.id, ecgId: c.ecg_id, text, lang, at: new Date().toISOString(), by: me,
      });
      ta.value = "";
      msg.textContent = t("report_thanks");
    } catch (e) {
      msg.textContent = t("review_error");
    } finally {
      send.disabled = false;
    }
  });
  return h("details", { class: "report" },
    h("summary", { class: "small", text: t("report_error") }),
    ta, h("p", { class: "report-row" }, send, " ", msg),
    PREVIEW && h("p", { class: "small", text: t("report_preview") }));
}

/* ---------------------------------------------------------------- one case */
/* The numbered cases of a theme, in number order: the case's margin and its pager. */
function themeCases(c) {
  return ORDER.filter((x) => x.module === c.module && x.num != null && (shown(x) || x.id === c.id)).sort((a, b) => a.num - b.num);
}

let studyItem = null; // the case opened from the table: its option order and answer survive a redraw

function viewCase(id) {
  const c = CASES.get(id);
  if (!c) return viewCases();
  if (studyItem?.id !== id) {
    // a new or due case is rated into the schedule; one reopened before it is due (to reread it)
    // is answered and logged but not rated again, as in a session of extra practice
    const card = store.card(id);
    studyItem = { id, order: shuffle(optionsFor(c)), retry: false, chosen: null, scheduled: !card || isDue(card) };
  }
  const item = studyItem;
  const solved = solvedSet();
  const list = themeCases(c);
  const i = list.indexOf(c);
  const next = i >= 0 ? list[i + 1] : null;
  const go = () => { location.hash = next ? `#case-${next.id}` : "#cases"; };
  caseScreen(c, {
    item,
    top: h("div", { class: "crumbs" },
      h("a", { class: "btn quiet sm", href: "#cases", text: t("case_all") }),
      h("span", { class: "topic-name", text: tx(MODULES.get(c.module).title) }),
      h("nav", { class: "nums", "aria-label": t("casenav_label") }, list.map((x) =>
        h("a", { href: `#case-${x.id}`, class: x === c ? "cur" : solved.has(x.id) ? "done" : null,
          "aria-current": x === c ? "page" : null, "aria-label": x !== c && solved.has(x.id) ? t("case_done_label", x.num) : null,
          text: String(x.num) })))),
    links: [
      next ? h("a", { class: "btn", href: `#case-${next.id}`, text: t("case_next", next.num) }) : null,
      h("a", { class: next ? "btn quiet" : "btn", href: "#cases", text: t("case_all") }),
    ],
    scheduled: item.scheduled,
    onAnswer(chosen, ok) {
      store.logAnswer(c.id, chosen, ok);
      if (!ok) store.setCard(c.id, grade(store.card(c.id), "again"));
    },
    onRate(rating) {
      if (item.scheduled) store.setCard(c.id, grade(store.card(c.id), rating));
      go();
    },
    onNext: go,
  });
}

function statusTag(id) {
  const st = cardStatus(store.card(id));
  return h("span", { class: `chip chip-${st}`, text: t(`status_${st}`) });
}

function reviewTag(id) {
  if (!PREVIEW) return null;
  const st = reviewStatus(id);
  if (st === "approved") return h("span", { class: "chip chip-ok", text: t("status_approved") });
  if (st === "changes") return h("span", { class: "chip chip-bad", text: t("review_filter_changes") });
  return h("span", { class: "chip", text: t("status_draft") });
}

/* ---------------------------------------------------------------- drills */
let drill = null;

function myDrills() {
  const allowed = tier()?.drills;
  return allowed ? DRILLS.filter((k) => allowed.includes(k)) : DRILLS;
}

function drillPairs(type) {
  const kinds = myDrills();
  const pairs = [];
  for (const c of ORDER) {
    for (const k of c.drills) if (kinds.includes(k) && (type === "mixed" || k === type)) pairs.push({ id: c.id, kind: k });
  }
  return pairs;
}

function viewDrills() {
  const stats = store.drills();
  const kinds = [...myDrills(), ...(myDrills().length > 1 ? ["mixed"] : [])];
  put(h("div", { class: "drills-view" },
    h("div", { class: "page-head" },
      h("h1", { text: t("drills_title") }),
      h("p", { class: "lede", text: t("drills_intro") }),
      myDrills().length < DRILLS.length && h("p", { class: "small", text: t("drills_profile", tx(tier().name)) })),
    h("div", { class: "topics" }, kinds.map((type) => {
      const n = type === "mixed" ? new Set(drillPairs("mixed").map((p) => p.id)).size : drillPairs(type).length;
      const mine = stats.filter((d) => type === "mixed" || d.type === type);
      const ok = mine.filter((d) => d.ok).length;
      return h("div", { class: "topic drill-row", "data-drill": type },
        h("div", null,
          h("h3", { text: t(`drill_${type}`) }),
          type !== "mixed" && h("p", { text: t(`drill_task_${type}`) }),
          h("p", { class: "drill-stat", text: t("drill_count", n) + (mine.length ? ` · ${t("drill_session", ok, mine.length)}` : "") })),
        h("div", { class: "drill-go" }, h("a", { class: "btn", href: `#drill-${type}`, text: t("drill_start") })));
    })),
  ));
}

function newDrill(type) {
  let pairs = shuffle(drillPairs(type));
  if (type === "mixed") {
    const seen = new Set();
    pairs = pairs.filter((p) => !seen.has(p.id) && seen.add(p.id));
  }
  return { type, items: pairs.slice(0, DRILL_MAX), pos: 0, finished: false };
}

function viewDrill(type) {
  if (![...myDrills(), "mixed"].includes(type)) return viewDrills();
  if (!drill || drill.type !== type || drill.finished) drill = newDrill(type);
  if (drill.pos >= drill.items.length) return drillDone();
  const d = drill;
  const item = d.items[d.pos];
  const c = CASES.get(item.id);
  const kind = item.kind;
  const unit = kind === "axis" ? "°" : " ms";
  const next = d.items[d.pos + 1];
  if (next) loadSignal(CASES.get(next.id).ecg_id).catch(() => {});

  const viewer = makeViewer(c, { calipers: kind === "axis" ? "off" : "time", span: { pr: 0.16, qrs: 0.1, qt: 0.4 }[kind] });
  const input = h("input", {
    id: "dr-value", type: "number", inputmode: kind === "axis" ? "text" : "numeric", step: "1",
    min: kind === "axis" ? "-180" : "0", max: kind === "axis" ? "180" : "999", autocomplete: "off",
  });
  const result = h("div", { class: "dr-result", "aria-live": "polite" });
  const check = h("button", { type: "button", class: "btn", text: t("drill_submit") });
  const dial = kind === "axis" ? axisDial((v) => { input.value = v; }) : null;
  if (dial) input.addEventListener("input", () => dial.set(parseFloat(input.value)));
  const useCal = kind === "axis" ? null : h("button", {
    type: "button", class: "btn quiet", text: t("drill_use_calipers"),
    onclick: () => {
      const r = viewer.reading();
      if (r?.mode === "time") input.value = Math.round(r.ms);
    },
  });

  function showResult(v) {
    const ref = c.measure[kind];
    const diff = kind === "axis" ? Math.round(angleDiff(v, ref)) : Math.round(v - ref);
    const [good, close] = TOL[kind];
    const ad = Math.abs(diff);
    const verdict = ad <= good ? "good" : ad <= close ? "close" : "off";
    input.disabled = true;
    check.disabled = true;
    if (useCal) useCal.disabled = true;
    dial?.showRef(ref);
    const fmt = (x) => (kind === "axis" ? angle(x) : `${Math.round(x)} ms`);
    const extra = [];
    if (kind === "qt" && c.measure.rr) {
      const rr = c.measure.rr / 1000;
      extra.push(h("p", { text: t("drill_qtc", Math.round(v / Math.sqrt(rr)), Math.round(v / Math.cbrt(rr))) }));
      if (c.measure.qtc_b) extra.push(h("p", { class: "small", text: `${t("drill_reference")}: QTc ${c.measure.qtc_b} ms (Bazett), ${c.measure.qtc_f} ms (Fridericia)` }));
    }
    const last = d.pos + 1 >= d.items.length;
    result.className = `dr-result ${verdict}`;
    result.replaceChildren(
      h("p", { class: `dr-verdict ${verdict}`, text: t(`drill_${verdict}`) }),
      h("dl", { class: "dr-nums" },
        h("div", null, h("dt", { text: t("drill_reference") }), h("dd", { text: fmt(ref) })),
        h("div", null, h("dt", { text: t("drill_yours") }), h("dd", { text: fmt(v) })),
        h("div", null, h("dt", { text: t("drill_diff") }), h("dd", { text: signed(diff, unit.trim() === "ms" ? " ms" : "°") })),
      ),
      h("p", { class: "small", text: `${t("drill_tolerance", `${good}${unit}`)} · ${t(kind === "axis" ? "axis_ref_note" : "drill_interval_note")}` }),
      ...extra,
      h("p", { class: "dr-actions" },
        h("button", { type: "button", class: "btn", text: t(last ? "drill_done" : "drill_next"),
          onclick: () => {
            d.pos += 1;
            render(true);
          } }),
        h("a", { class: "btn quiet", href: `#case-${c.id}`, text: t("drill_reveal_case") })),
    );
    return { diff, verdict };
  }

  check.addEventListener("click", () => {
    let v = parseFloat(String(input.value).replace(",", "."));
    if (!Number.isFinite(v) && kind !== "axis") {
      const r = viewer.reading();
      if (r?.mode === "time") {
        v = Math.round(r.ms);
        input.value = v;
      }
    }
    if (!Number.isFinite(v)) return input.focus();
    if (kind === "axis") v = angleDiff(v, 0);
    const { diff, verdict } = showResult(v);
    item.done = v;
    store.logDrill(kind, c.id, diff, verdict === "good");
    result.querySelector(".dr-verdict")?.focus?.();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") check.click();
  });

  put(
    h("article", { class: "drill-view" },
      h("div", { class: "crumbs" },
        h("a", { class: "btn quiet sm cs-quit", href: "#drills", text: t("session_quit") }),
        h("span", { class: "topic-name cs-count", text: t("session_of", d.pos + 1, d.items.length) })),
      h("div", { class: "case-title" },
        h("h1", { text: t(`drill_${kind}`) }),
        h("p", { text: `${patientLine(c)}.` })),
      lessonBody(h("p", { class: "task-q", text: t(`drill_task_${kind}`) })),
      viewer.el,
      h("section", { class: "question" },
        h("div", { class: "panel dr-panel" },
          h("label", { class: "dr-label", for: "dr-value", text: t(kind === "axis" ? "drill_axis_value" : "drill_value") }),
          h("div", { class: "dr-form" },
            dial && dial.el,
            h("div", { class: "dr-inputs" },
              h("div", { class: "dr-row" }, input, useCal, check),
              h("p", { class: "small", text: t(`drill_tip_${kind}`) }),
              result)))),
    ),
  );
  if (item.done != null) {
    input.value = Math.round(item.done);
    dial?.set(item.done);
    showResult(item.done);
  }
}

function drillDone() {
  const d = drill;
  d.finished = true;
  const recent = store.drills().slice(-d.items.length);
  const ok = recent.filter((r) => r.ok).length;
  put(doneView(t("drill_session", ok, recent.length), null,
    h("a", { class: "btn", href: "#drills", text: t("drills_back") }),
    h("button", { type: "button", class: "btn", text: t("session_more"),
      onclick: () => {
        drill = null;
        render(true);
      } })));
}

/* Hexaxial reference system. Click or drag to set an axis; 0° is lead I and
   +90° points down, as on the ECG. */
function axisDial(onPick) {
  const R = 96;
  const pos = (deg, r) => [r * Math.cos((deg * Math.PI) / 180), r * Math.sin((deg * Math.PI) / 180)];
  const labels = LEAD_LABELS[lang];
  const leads = [["I", 0], ["II", 60], ["III", 120], ["aVF", 90], ["aVL", -30], ["aVR", -150]];
  const user = svg("line", { class: "dial-user", x1: 0, y1: 0, x2: 0, y2: 0, "marker-end": "url(#dial-head)" });
  const ref = svg("line", { class: "dial-ref", x1: 0, y1: 0, x2: 0, y2: 0, visibility: "hidden" });
  const el = svg("svg", { class: "dial", viewBox: "-135 -135 270 270", role: "img", "aria-label": t("drill_axis") },
    svg("defs", null, svg("marker", { id: "dial-head", viewBox: "0 0 10 10", refX: 8, refY: 5, markerWidth: 5, markerHeight: 5, orient: "auto-start-reverse" },
      svg("path", { d: "M0 0L10 5L0 10z", class: "dial-head" }))),
    svg("circle", { r: R, class: "dial-ring" }),
    // normal-axis sector, −30° to +90°
    svg("path", { class: "dial-normal", d: `M0 0L${pos(-30, R).join(" ")}A${R} ${R} 0 0 1 ${pos(90, R).join(" ")}Z` }),
    leads.map(([name, deg]) => {
      const [x1, y1] = pos(deg + 180, R);
      const [x2, y2] = pos(deg, R);
      const [lx, ly] = pos(deg, R + 18);
      const text = svg("text", { x: lx, y: ly, class: "dial-lead", "text-anchor": "middle", "dominant-baseline": "middle" });
      text.textContent = labels[name] || name;
      return [svg("line", { x1, y1, x2, y2, class: "dial-axis" }), text];
    }),
    [[0, "0°"], [90, "+90°"], [180, "±180°"], [-90, "−90°"]].map(([deg, s]) => {
      const [x, y] = pos(deg, R - 16);
      const tt = svg("text", { x, y, class: "dial-deg", "text-anchor": "middle", "dominant-baseline": "middle" });
      tt.textContent = s;
      return tt;
    }),
    ref,
    user,
  );
  const set = (deg) => {
    if (!Number.isFinite(deg)) return;
    const [x, y] = pos(deg, R - 4);
    user.setAttribute("x2", x);
    user.setAttribute("y2", y);
  };
  let dragging = false;
  const pick = (e) => {
    const r = el.getBoundingClientRect();
    const x = e.clientX - (r.left + r.width / 2);
    const y = e.clientY - (r.top + r.height / 2);
    const deg = Math.round((Math.atan2(y, x) * 180) / Math.PI);
    set(deg);
    onPick(deg);
  };
  el.addEventListener("pointerdown", (e) => {
    if (el.dataset.locked) return;
    dragging = true;
    el.setPointerCapture(e.pointerId);
    pick(e);
  });
  el.addEventListener("pointermove", (e) => dragging && pick(e));
  el.addEventListener("pointerup", () => { dragging = false; });
  return {
    el: h("div", { class: "dial-wrap" }, el),
    set,
    showRef(deg) {
      el.dataset.locked = "1";
      const [x, y] = pos(deg, R - 4);
      ref.setAttribute("x2", x);
      ref.setAttribute("y2", y);
      ref.setAttribute("visibility", "visible");
    },
  };
}

/* ---------------------------------------------------------------- progress */
function viewProgress() {
  const drills = store.drills();
  const solved = solvedSet();
  const mine = ORDER.filter((c) => shown(c) && c.num != null);
  const first = [...mine].sort((a, b) => a.num - b.num)[0];
  const themes = DATA.modules.map((m) => {
    const list = mine.filter((c) => c.module === m.id).sort((a, b) => a.num - b.num);
    if (!list.length) return null;
    return topicRow(m, list, solved, null, t("progress_of", list.filter((c) => solved.has(c.id)).length, list.length));
  });
  const lessons = [...courseLessons("basics"), ...courseLessons("full")];
  // squares carry the learn list's numbers: steps 1-8 of the basics, then 1.. within the full course; the intro has none
  const lessonNo = new Map();
  courseLessons("basics").forEach((l) => l.step > 0 && lessonNo.set(l.id, l.step));
  courseLessons("full").forEach((l, i) => lessonNo.set(l.id, i + 1));
  const streak = store.streak();
  const anything = solved.size > 0 || drills.length > 0 || Object.keys(store.lessons()).length > 0 || Object.keys(store.cards()).length > 0;
  const confirmRow = h("p", { class: "rate", hidden: true },
    h("span", { text: t("progress_reset_confirm") }),
    h("button", { type: "button", class: "btn", text: t("progress_reset"),
      onclick: () => {
        store.reset();
        session = null;
        drill = null;
        render(true);
      } }),
    h("button", { type: "button", class: "btn quiet", text: t("cancel"),
      onclick: () => {
        confirmRow.hidden = true;
        resetBtn.hidden = false;
      } }));
  const resetBtn = h("button", { type: "button", class: "btn quiet", text: t("progress_reset"),
    onclick: () => {
      confirmRow.hidden = false;
      resetBtn.hidden = true;
    } });
  put(h("div", { class: "progress-view" },
    h("div", { class: "page-head" }, h("h1", { text: t("progress_title") })),
    h("section", { class: "block", "data-progress-row": "cases" },
      h("h2", { text: t("progress_label_cases") }),
      h("p", { class: "lede", text: t("nav_solved", solved.size, mine.length) }),
      // one day is not yet a run of days
      streak > 1 && h("p", { class: "small", text: t("home_streak", streak) }),
      solved.size === 0 && first && h("div", { class: "panel empty" },
        h("p", { text: t("progress_empty") }),
        h("p", null, h("a", { class: "btn", href: `#case-${first.id}`, text: t("progress_start") }))),
      h("div", { class: "topics" }, themes),
      solved.size > 0 && h("p", { class: "list-foot" }, h("a", { class: "btn quiet sm", href: "#cases", text: t("progress_open_cases") }))),
    lessons.length > 0 && h("section", { class: "block", "data-progress-row": "lessons" },
      h("h2", { text: t("progress_label_lessons") }),
      h("div", { class: "topics" }, h("div", { class: "topic" },
        h("div", null, h("h3", { text: t("learn_progress", lessons.filter(lessonDone).length, lessons.length) }),
          h("p", null, h("a", { href: "#learn", text: t("learn_open") }))),
        h("div", { class: "nums" }, lessons.filter((l) => lessonNo.has(l.id)).map((l) =>
          h("a", { href: `#lesson-${l.id}`, class: lessonDone(l) ? "done" : null, title: tx(l.title), "data-lesson": l.id,
            "aria-label": `${tx(l.title)}${lessonDone(l) ? `, ${t("learn_done")}` : ""}`,
            text: String(lessonNo.get(l.id)) })))))),
    h("section", { class: "block", "data-progress-row": "drills" },
      h("h2", { text: t("progress_label_drills") }),
      h("div", { class: "panel" }, h("div", { class: "tbl-wrap" }, h("table", { class: "stats drills-table" },
        h("thead", null, h("tr", null, [t("prog_measure"), t("prog_attempts"), t("prog_within"), t("prog_mean_err")].map((x) => h("th", { scope: "col", text: x })))),
        h("tbody", null, myDrills().map((k) => {
          const list = drills.filter((d) => d.type === k);
          const ok = list.filter((d) => d.ok).length;
          const err = list.length ? Math.round(list.reduce((a, d) => a + Math.abs(d.err), 0) / list.length) : null;
          return h("tr", null,
            h("td", null, h("a", { href: `#drill-${k}`, text: t(`drill_${k}`) })),
            h("td", { text: String(list.length) }),
            h("td", { text: list.length ? `${Math.round((100 * ok) / list.length)}%` : "–" }),
            h("td", { text: err == null ? "–" : k === "axis" ? `${err}°` : `${err} ms` }));
        })))))),
    DATA.tiers?.length > 0 && tier() && h("section", { class: "block", "data-progress-row": "profile" },
      h("h2", { text: t("profile_current") }),
      h("p", null, tx(tier().name), " ", h("a", { class: "btn quiet sm", href: "#profile", text: t("profile_change") }))),
    h("section", { class: "block", "data-progress-row": "data" },
      h("h2", { text: t("progress_label_data") }),
      h("p", { text: t("progress_data_note") }),
      !store.persistent && h("p", { text: t("progress_storage_off") }),
      anything && h("p", { class: "data-reset" }, resetBtn, confirmRow)),
  ));
}

/* ---------------------------------------------------------------- review */
let reviewFilter = "all";
const saving = new Set();

function dxKeys() {
  const keys = Object.keys(DATA.diagnoses);
  return keys.sort((a, b) => {
    const ca = DATA.diagnoses[a].criteria ? 0 : 1;
    const cb = DATA.diagnoses[b].criteria ? 0 : 1;
    return ca - cb || dxName(a).localeCompare(dxName(b), lang);
  });
}

function reviewChip(id) {
  const st = reviewStatus(id);
  const map = {
    approved: ["chip-ok", t("review_approve")],
    changes: ["chip-bad", t("review_changes")],
    draft: ["", t("status_draft")],
    todo: ["", t("review_filter_todo")],
  };
  const [cls, text] = map[st] || map.todo;
  return h("span", { class: `chip ${cls}`, text });
}

function passes(id) {
  const st = reviewStatus(id);
  if (reviewFilter === "todo") return st === "todo" || st === "draft";
  if (reviewFilter === "changes") return st === "changes";
  if (reviewFilter === "ok") return st === "approved";
  return true;
}

function counts(ids) {
  let a = 0, b = 0, c = 0;
  for (const id of ids) {
    const st = reviewStatus(id);
    if (st === "approved") a++;
    else if (st === "changes") b++;
    else c++;
  }
  return t("review_counts", a, b, c);
}

function viewReview(arg) {
  if (arg?.startsWith("dx-") && DATA.diagnoses[arg.slice(3)]) return reviewDiagnosis(arg.slice(3));
  if (arg?.startsWith("tier-") && TIERS.has(arg.slice(5))) return reviewTier(arg.slice(5));
  if (arg?.startsWith("lesson-") && LESSONS.has(arg.slice(7))) return reviewLesson(arg.slice(7));
  if (arg && CASES.has(arg)) return reviewCase(arg);
  reviewList();
}

function dbNotice() {
  if (dbState === "on") return null;
  return h("p", { class: "tr-note", text: dbState === "connecting" ? t("loading") : t("review_need_db") });
}

function reviewList() {
  const caseIds = ORDER.map((c) => c.id);
  const dx = dxKeys();
  const filters = [["all", "review_filter_all"], ["todo", "review_filter_todo"], ["changes", "review_filter_changes"], ["ok", "review_filter_ok"]];
  put(
    h("h1", { text: t("review_title") }),
    h("p", { class: "tr-intro", text: t("review_intro") }),
    dbNotice(),
    h("div", { class: "rv-filters" }, h("div", { class: "seg", role: "group", "aria-label": t("review_title") }, filters.map(([f, key]) =>
      h("button", { type: "button", "aria-pressed": String(reviewFilter === f), text: t(key),
        onclick: () => {
          reviewFilter = f;
          render(false);
        } })))),
    h("section", { class: "tr-section" },
      h("h2", { text: t("review_cases") }),
      h("p", { class: "cs-small", text: counts(caseIds) }),
      h("ul", { class: "tr-rows" }, ORDER.filter((c) => passes(c.id)).map((c) => {
        const nrep = reports.filter((r) => r.caseId === c.id).length;
        return h("li", null, h("a", { class: "tr-row", href: `#review-${c.id}` },
          h("span", { class: "tr-row-title" }, h("span", { class: "rv-id", text: c.id }), " ", dxName(c.answer)),
          h("span", { class: "tr-row-meta" },
            nrep ? h("span", { class: "chip chip-bad", text: `${t("review_reports")}: ${nrep}` }) : null,
            reviewChip(c.id))));
      }))),
    DATA.tiers?.length ? h("section", { class: "tr-section" },
      h("h2", { text: t("review_tiers") }),
      h("p", { class: "cs-small", text: counts(DATA.tiers.map((x) => `tier-${x.id}`)) }),
      h("ul", { class: "tr-rows" }, DATA.tiers.filter((x) => passes(`tier-${x.id}`)).map((x) =>
        h("li", null, h("a", { class: "tr-row", href: `#review-tier-${x.id}` },
          h("span", { class: "tr-row-title" }, h("span", { class: "rv-id", text: x.id }), " ", tx(x.name)),
          h("span", { class: "tr-row-meta" }, reviewChip(`tier-${x.id}`))))))) : null,
    DATA.lessons?.length ? h("section", { class: "tr-section" },
      h("h2", { text: t("review_lessons") }),
      h("p", { class: "cs-small", text: counts(DATA.lessons.map((x) => `lesson-${x.id}`)) }),
      h("ul", { class: "tr-rows" }, DATA.lessons.filter((x) => passes(`lesson-${x.id}`)).map((x) =>
        h("li", null, h("a", { class: "tr-row", href: `#review-lesson-${x.id}` },
          h("span", { class: "tr-row-title" }, h("span", { class: "rv-id", text: x.id }), " ", tx(x.title)),
          h("span", { class: "tr-row-meta" }, reviewChip(`lesson-${x.id}`))))))) : null,
    DATA.tiers?.length ? h("section", { class: "tr-section" },
      h("h2", { text: t("review_layer_cases") }),
      h("p", { class: "cs-small", text: counts(ORDER.map((c) => `tierfu-${c.id}`)) }),
      h("ul", { class: "tr-rows" }, ORDER.filter((c) => passes(`tierfu-${c.id}`)).map((c) =>
        h("li", null, h("a", { class: "tr-row", href: `#review-${c.id}` },
          h("span", { class: "tr-row-title" }, h("span", { class: "rv-id", text: c.id }), " ",
            t("review_layer_count", (c.followups || []).length)),
          h("span", { class: "tr-row-meta" }, reviewChip(`tierfu-${c.id}`))))))) : null,
    DATA.tiers?.length ? h("section", { class: "tr-section" },
      h("h2", { text: t("review_layer_dx") }),
      h("p", { class: "cs-small", text: counts(dxKeys().filter((k) => DATA.diagnoses[k].plain || DATA.diagnoses[k].action).map((k) => `dxa-${k}`)) }),
      h("ul", { class: "tr-rows" }, dxKeys().filter((k) => (DATA.diagnoses[k].plain || DATA.diagnoses[k].action) && passes(`dxa-${k}`)).map((k) =>
        h("li", null, h("a", { class: "tr-row", href: `#review-dx-${k}` },
          h("span", { class: "tr-row-title" }, h("span", { class: "rv-id", text: k }), " ", tx(DATA.diagnoses[k].plain) || dxName(k)),
          h("span", { class: "tr-row-meta" }, reviewChip(`dxa-${k}`))))))) : null,
    h("section", { class: "tr-section" },
      h("h2", { text: t("review_teaching") }),
      h("p", { class: "cs-small", text: counts(dx.map((k) => `dx-${k}`)) }),
      h("ul", { class: "tr-rows" }, dx.filter((k) => passes(`dx-${k}`)).map((k) =>
        h("li", null, h("a", { class: "tr-row", href: `#review-dx-${k}` },
          h("span", { class: "tr-row-title" }, h("span", { class: "rv-id", text: k }), " ", dxName(k)),
          h("span", { class: "tr-row-meta" },
            !DATA.diagnoses[k].criteria && h("span", { class: "chip", text: t("review_distractor") }),
            reviewChip(`dx-${k}`))))))),
  );
}

function pairField(label, kind, ro, en) {
  const mk = (l, v) => {
    const text = Array.isArray(v) ? v.join("\n") : v || "";
    if (kind === "input") return h("input", { type: "text", lang: l, value: text });
    const rows = Math.max(kind === "lines" ? 3 : 2, Math.ceil(text.length / 70) + (Array.isArray(v) ? v.length : 0));
    return h("textarea", { lang: l, rows: String(Math.min(rows, 14)), value: text });
  };
  const a = mk("ro", ro);
  const b = mk("en", en);
  return {
    el: h("fieldset", { class: "rv-pair" },
      h("legend", { text: label }),
      h("label", null, h("span", { class: "rv-lang", text: "RO" }), a),
      h("label", null, h("span", { class: "rv-lang", text: "EN" }), b)),
    get: () => (kind === "lines" ? { ro: lines(a.value), en: lines(b.value) } : { ro: a.value.trim(), en: b.value.trim() }),
  };
}

function diffEdits(cur, orig) {
  const out = {};
  for (const k of Object.keys(cur)) if (JSON.stringify(cur[k]) !== JSON.stringify(orig[k])) out[k] = cur[k];
  return out;
}

function reviewNav(list, id) {
  const i = list.indexOf(id);
  const prev = list[i - 1];
  const next = list[i + 1];
  return h("div", { class: "cs-bar" },
    h("a", { class: "btn quiet sm cs-back", href: "#review", text: t("review_back") }),
    h("span", { class: "cs-count", text: `${i + 1} / ${list.length}` }),
    h("span", { class: "rv-pn" },
      prev ? h("a", { href: `#review-${prev}`, text: t("review_prev") }) : null,
      next ? h("a", { href: `#review-${next}`, text: t("review_next") }) : null));
}

/* The status line, note and the three buttons shared by both review forms. */
function reviewActions(docId, kind, collect) {
  const doc = reviews.get(docId);
  const note = h("textarea", { rows: "3", placeholder: t("review_note_placeholder"), value: doc?.note || "" });
  const msg = h("p", { class: "cs-small", "aria-live": "polite" });
  const chipSlot = h("span");
  const savedLine = h("span", { class: "cs-small" });
  const refresh = () => {
    chipSlot.replaceChildren(reviewChip(docId));
    const d = reviews.get(docId);
    savedLine.textContent = d?.updatedAt ? t("review_by", when(d.updatedAt)) : "";
  };
  refresh();
  const prevRefresh = reviewRefresh;
  reviewRefresh = () => {
    prevRefresh?.();
    refresh();
  };

  async function save(status) {
    if (!db) {
      msg.textContent = t("review_need_db");
      return;
    }
    if (saving.has(docId)) return;
    const { edits, problem } = collect();
    if (problem && status === "approved") {
      msg.textContent = problem;
      return;
    }
    saving.add(docId);
    msg.textContent = t("review_saving");
    btns.forEach((b) => { b.disabled = true; });
    try {
      await db.collection("reviews").doc(docId).set({
        kind, status, note: note.value.trim(), edits, updatedAt: new Date().toISOString(), updatedBy: me,
      });
      msg.textContent = problem ? `${t("review_saved")}. ${problem}` : t("review_saved");
    } catch (e) {
      msg.textContent = `${t("review_error")} (${e?.code || e?.message || e})`;
    } finally {
      saving.delete(docId);
      btns.forEach((b) => { b.disabled = false; });
    }
  }
  const btns = [
    h("button", { type: "button", class: "btn", text: t("review_approve"), onclick: () => save("approved") }),
    h("button", { type: "button", class: "btn quiet", text: t("review_changes"), onclick: () => save("changes") }),
    h("button", { type: "button", class: "btn quiet", text: t("review_save"), onclick: () => save("draft") }),
  ];
  return {
    status: h("p", { class: "rv-status" }, chipSlot, " ", savedLine),
    el: h("div", { class: "rv-actions" },
      h("label", { class: "rv-field" }, h("span", { text: t("review_note") }), note),
      h("div", { class: "tr-actions" }, btns),
      msg),
  };
}

function reviewCase(id) {
  const c = CASES.get(id);
  const ed = reviews.get(id)?.edits || {};
  const val = (k) => (ed[k] !== undefined ? ed[k] : c[k]);
  const keys = dxKeys();
  const select = (value) => h("select", null, keys.map((k) =>
    h("option", { value: k, selected: k === value, text: `${dxName(k)} (${k})` })));

  const answer = select(val("answer"));
  const options = val("options").map((o) => select(o));
  const rhythm = pairField(t("review_rhythm"), "input", val("rhythm").ro, val("rhythm").en);
  const findings = pairField(t("review_findings"), "lines", val("findings").ro, val("findings").en);
  const takeaway = pairField(t("review_takeaway"), "text", val("takeaway").ro, val("takeaway").en);

  const actions = reviewActions(id, "case", () => {
    const cur = {
      answer: answer.value,
      options: options.map((s) => s.value),
      rhythm: rhythm.get(),
      findings: findings.get(),
      takeaway: takeaway.get(),
    };
    const problem = cur.options.includes(cur.answer) && new Set(cur.options).size === cur.options.length
      ? null : t("review_answer_missing");
    return { edits: diffEdits(cur, c), problem };
  });

  const viewer = makeViewer(c, { look: c.look || [], revealed: true });
  const caseReports = reports.filter((r) => r.caseId === id);
  const src = c.source;

  put(
    h("article", { class: "rv" },
      reviewNav(ORDER.map((x) => x.id), id),
      h("h1", { class: "cs-q" }, h("span", { class: "rv-id", text: c.id }), " ", dxName(c.answer)),
      actions.status,
      h("p", { class: "cs-patient" },
        h("span", { class: "tag", text: t("level", c.level) }), " ",
        `${tx(MODULES.get(c.module).title)} · ${patientLine(c)} · `,
        h("a", { href: `#case-${c.id}`, text: t("review_open_learner") })),
      viewer.el,
      h("div", { class: "rv-grid" },
        h("section", { class: "rv-side" },
          c.layout === "monitor" ? [
            h("h2", { text: t("review_source_monitor") }),
            h("p", { class: "rv-report", lang: "en", text: src.annotation || "–" }),
            h("p", { class: "cs-small", text: creditLine(c) }),
          ] : src.dataset === "mimic" ? [
            h("h2", { text: t("review_source_mimic") }),
            h("p", { class: "rv-report", lang: "en", text: src.report }),
            h("p", { class: "cs-small", text: `MIMIC-IV-ECG ${src.record}` }),
          ] : [
            h("h2", { text: t("review_source") }),
            h("p", { class: "rv-report", lang: "de", text: src.report }),
            h("p", { class: "cs-small" },
              `${t("review_codes")}: ${Object.entries(src.codes).map(([k, v]) => `${k} ${Math.round(v)}`).join(", ")} · ${t("review_validated", src.validated)} · PTB-XL ${src.ecg_id}`),
          ],
          c.layout !== "monitor" && [h("h2", { text: t("review_measure") }), measureTable(c)],
          h("p", { class: "cs-small", text: `${t("review_drills")}: ${c.drills.length ? c.drills.map((k) => t(`drill_${k}`)).join(", ") : "–"}` }),
          reviewTierPanel(c),
          caseReports.length ? [
            h("h2", { text: t("review_reports") }),
            h("ul", { class: "cs-list" }, caseReports.map((r) => h("li", { text: `${when(r.at)}: ${r.text}` }))),
          ] : null,
        ),
        h("section", { class: "rv-form" },
          h("fieldset", { class: "rv-pair rv-answer" },
            h("legend", { text: t("review_answer") }),
            answer,
            h("span", { class: "rv-sub", text: t("review_options") }),
            options),
          rhythm.el,
          findings.el,
          takeaway.el,
          actions.el,
        ),
      ),
    ),
  );
}

/* Read-only: which profiles see the case, their questions and follow-ups. the owner comments in the note. */
function reviewTierPanel(c) {
  if (!DATA.tiers?.length) return null;
  const fitText = { core: t("review_fit_core"), stretch: t("fit_stretch"), skip: "–" };
  const layer = reviewActions(`tierfu-${c.id}`, "case-profiles", () => ({ edits: {}, problem: null }));
  return [
    h("h2", { text: t("review_tiers") }),
    h("p", { class: "cs-small", text: t("review_layer_note") }),
    layer.status,
    h("div", { class: "tr-table-wrap" }, h("table", { class: "tr-table" },
      h("tbody", null, DATA.tiers.map((x) => h("tr", null,
        h("th", { scope: "row", text: tx(x.name) }),
        h("td", { text: fitText[c.tiers?.[x.id]] || "–" }),
        h("td", { class: "cs-small", text: [
          c.tier_question?.[x.id] ? `${t("review_question")}: ${tx(c.tier_question[x.id])}` : "",
          c.tier_options?.[x.id] ? `${t("review_options")}: ${c.tier_options[x.id].map(dxName).join(", ")}` : "",
        ].filter(Boolean).join(" · ") })))))),
    (c.followups || []).length ? [
      h("h2", { text: t("review_followups") }),
      h("ol", { class: "cs-list" }, c.followups.map((f) => h("li", null,
        h("p", null, h("strong", { text: tx(f.question) }), " ",
          h("span", { class: "cs-small", text: `(${f.tiers.map((id) => tx(TIERS.get(id)?.name)).join(", ")})` })),
        h("ol", { class: "cs-list", type: "A" }, f.options.map((o, i) =>
          h("li", { class: i === f.answer ? "rv-right" : null, text: tx(o) + (i === f.answer ? ` (${t("correct")})` : "") }))),
        h("p", { class: "cs-small", text: tx(f.explain) })))),
    ] : null,
    tx(c.action) ? [h("h2", { text: t("action_title") }), h("p", { text: tx(c.action) })] : null,
    tx(c.deep) ? [h("h2", { text: t("deep_title") }), h("p", { text: tx(c.deep) })] : null,
    layer.el,
  ];
}

function reviewTier(id) {
  const x = TIERS.get(id);
  const docId = `tier-${id}`;
  const actions = reviewActions(docId, "tier", () => ({ edits: {}, problem: null }));
  const core = ORDER.filter((c) => c.tiers?.[id] === "core");
  const stretch = ORDER.filter((c) => c.tiers?.[id] === "stretch");
  const fu = ORDER.reduce((n, c) => n + (c.followups || []).filter((f) => f.tiers.includes(id)).length, 0);
  const lessons = (DATA.lessons || []).map((l) => [l, l.tiers?.[id] || "optional"]);
  const link = (c) => h("li", null, h("a", { href: `#review-${c.id}`, text: c.id }), ` · ${dxName(c.answer)}`);
  put(
    h("article", { class: "rv" },
      reviewNav(DATA.tiers.map((y) => `tier-${y.id}`), docId),
      h("h1", { class: "cs-q", text: tx(x.name) }),
      actions.status,
      h("p", { class: "tr-intro", text: tx(x.who) }),
      h("ul", { class: "cs-list" }, (tx(x.goals) || []).map((g) => h("li", { text: g }))),
      h("p", { class: "cs-small", text: `${t("review_explain")}: ${t(`explain_${x.explain}`)} · ${t("review_drills")}: ${(x.drills || []).map((k) => t(`drill_${k}`)).join(", ") || "–"} · ${t("review_followups")}: ${fu}` }),
      h("p", { class: "cs-small", text: [
        `${t("review_first_view")}: ${t(x.first_view === "strip" ? "review_view_strip" : "review_view_12lead")}`,
        `${t("review_hints")}: ${t(x.hints ? "review_yes" : "review_no")}`,
        x.question ? `${t("review_question")}: ${tx(x.question)}` : "",
        x.focus?.length ? `${t("review_focus")}: ${x.focus.map((f) => tx(f.name) + (f.stretch?.length ? ` (${f.stretch.join(", ")}: ${t("fit_stretch")})` : "")).join(" · ")}` : "",
      ].filter(Boolean).join(" · ") }),
      x.action_set ? [h("h2", { text: t("review_action_set") }),
        h("ol", { class: "cs-list", type: "A" }, x.action_set.map((o) => h("li", { text: tx(o) })))] : null,
      h("div", { class: "rv-grid" },
        h("section", { class: "rv-side" },
          h("h2", { text: `${t("review_fit_core")} (${core.length})` }), h("ul", { class: "cs-list" }, core.map(link)),
          h("h2", { text: `${t("fit_stretch")} (${stretch.length})` }), h("ul", { class: "cs-list" }, stretch.map(link)),
          h("h2", { text: t("review_lessons") }),
          h("ul", { class: "cs-list" }, lessons.map(([l, f]) => h("li", null,
            h("a", { href: `#review-lesson-${l.id}`, text: tx(l.title) }), ` · ${t(`fit_${f}`)}`)))),
        h("section", { class: "rv-form" }, actions.el)),
    ),
  );
}

function reviewLesson(id) {
  const docId = `lesson-${id}`;
  const actions = reviewActions(docId, "lesson", () => ({ edits: {}, problem: null }));
  const l = LESSONS.get(id);
  put(
    h("div", { class: "rv" },
      reviewNav(DATA.lessons.map((x) => `lesson-${x.id}`), docId),
      h("p", { class: "cs-small", text: `${t("review_lesson_tiers")}: ${Object.entries(l.tiers || {}).map(([k, v]) => `${tx(TIERS.get(k)?.name) || k}: ${t(`fit_${v}`)}`).join(" · ")}` }),
      actions.status,
      actions.el),
  );
  viewLesson(id, true);
}

function measureTable(c) {
  const single = c.source.dataset === "mimic";
  return h("div", { class: "tr-table-wrap" }, h("table", { class: "tr-table rv-measure" },
    h("thead", null, h("tr", null, [t("review_col_measure"), t("review_col_value"), single ? t("review_col_machine") : "Glasgow / GE", t("review_col_check")].map((x) => h("th", { scope: "col", text: x })))),
    h("tbody", null, MEASURES.map((k) => {
      const v = c.measure[k];
      const src = c.measure_sources[k];
      let srcText = "–";
      if (src === "manual") srcText = t("review_manual");
      else if (Array.isArray(src)) srcText = src.map((x) => (x == null ? "–" : Math.round(x))).join(" / ") + (k === "axis" && !single ? ` (${t("review_axis_ours")})` : "");
      const ok = c.agree[k];
      if (single) {
        return h("tr", null,
          h("th", { scope: "row", text: t(`m_${k}`) }),
          h("td", { text: v == null ? t("na") : k === "axis" ? angle(v) : String(v) }),
          h("td", { text: srcText }),
          h("td", { text: v == null ? "" : t("review_single") }));
      }
      return h("tr", null,
        h("th", { scope: "row", text: t(`m_${k}`) }),
        h("td", { text: v == null ? t("na") : k === "axis" ? angle(v) : String(v) }),
        h("td", { text: srcText }),
        h("td", { class: ok ? "ok" : "bad", text: v == null ? "" : ok ? t("review_agree") : t("review_disagree") }));
    }))));
}

function reviewDiagnosis(key) {
  const d = DATA.diagnoses[key];
  const docId = `dx-${key}`;
  const ed = reviews.get(docId)?.edits || {};
  const val = (k) => (ed[k] !== undefined ? ed[k] : d[k]);
  const name = pairField(t("review_name"), "input", val("name").ro, val("name").en);
  const tell = pairField(t("review_tell"), "text", val("tell").ro, val("tell").en);
  const crit = d.criteria ? pairField(t("review_criteria"), "lines", val("criteria").ro, val("criteria").en) : null;
  const pit = d.pitfalls ? pairField(t("review_pitfalls"), "lines", val("pitfalls").ro, val("pitfalls").en) : null;
  const led = reviews.get(`dxa-${key}`)?.edits || {};
  const lval = (k) => (led[k] !== undefined ? led[k] : d[k]);
  const plain = d.plain ? pairField(t("review_plain"), "input", lval("plain").ro, lval("plain").en) : null;
  const act = d.action ? pairField(t("review_action"), "text", lval("action").ro, lval("action").en) : null;
  const layer = (plain || act) && reviewActions(`dxa-${key}`, "diagnosis-profiles", () => {
    const cur = {};
    if (plain) cur.plain = plain.get();
    if (act) cur.action = act.get();
    return { edits: diffEdits(cur, d), problem: null };
  });
  const actions = reviewActions(docId, "diagnosis", () => {
    const cur = { name: name.get(), tell: tell.get() };
    if (crit) cur.criteria = crit.get();
    if (pit) cur.pitfalls = pit.get();
    return { edits: diffEdits(cur, d), problem: null };
  });
  const keys = dxKeys();
  const used = ORDER.filter((c) => c.answer === key || c.options.includes(key));

  put(
    h("article", { class: "rv" },
      reviewNav(keys.map((k) => `dx-${k}`), docId),
      h("h1", { class: "cs-q" }, h("span", { class: "rv-id", text: key }), " ", dxName(key)),
      actions.status,
      h("div", { class: "rv-grid" },
        h("section", { class: "rv-side" },
          h("h2", { text: t("review_used_in") }),
          used.length
            ? h("ul", { class: "cs-list" }, used.map((c) => h("li", null,
              h("a", { href: `#review-${c.id}`, text: c.id }),
              ` · ${c.answer === key ? t("review_answer") : t("review_options")}`)))
            : h("p", { class: "cs-small", text: "–" }),
          !d.criteria && h("p", { class: "cs-small", text: t("review_distractor_note") }),
        ),
        h("section", { class: "rv-form" }, name.el, tell.el, crit?.el, pit?.el, actions.el,
          layer ? [h("h2", { text: t("review_layer_dx") }), layer.status, plain?.el, act?.el, layer.el] : null),
      ),
    ),
  );
}

/* ---------------------------------------------------------------- start */
menuPanel.addEventListener("click", (e) => {
  if (e.target.closest("a")) {
    menuPanel.removeAttribute("data-open");
    menuBtn.setAttribute("aria-expanded", "false");
  }
});
langBtn.addEventListener("click", () => {
  lang = lang === "ro" ? "en" : "ro";
  store.setLang(lang);
  render(false);
});

async function start() {
  renderChrome(parseHash()[0]);
  try {
    const r = await fetch("data/cases.json");
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    DATA = await r.json();
  } catch (e) {
    main.replaceChildren(h("p", { class: "tr-msg", text: t("load_error") }));
    return;
  }
  try {
    const r = await fetch("data/lessons.json");
    if (r.ok) DATA.lessons = (await r.json()).lessons;
  } catch (e) {
    DATA.lessons = [];
  }
  (DATA.lessons || []).forEach((l) => LESSONS.set(l.id, l));
  (DATA.tiers || []).forEach((tr) => TIERS.set(tr.id, tr));
  if (store.tier && !TIERS.has(store.tier)) store.setTier(null);
  DATA.modules.forEach((m, i) => MODULES.set(m.id, { ...m, index: i }));
  ORDER = DATA.cases.slice().sort((a, b) =>
    MODULES.get(a.module).index - MODULES.get(b.module).index || a.level - b.level || a.id.localeCompare(b.id));
  ORDER.forEach((c) => CASES.set(c.id, c));
  window.addEventListener("hashchange", () => render(true));
  render(false);
  connect();
}

start();
