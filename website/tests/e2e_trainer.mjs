// The trainer's Cazuri view. Run after `python3 build.py`:  node tests/e2e_trainer.mjs
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
import { noOverflow } from "./overflow.mjs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const DIST = fileURLToPath(new URL("../dist/", import.meta.url));
const types = { ".html": "text/html", ".css": "text/css", ".js": "text/javascript", ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".woff2": "font/woff2" };
const server = http.createServer(async (req, res) => {
  let path = decodeURIComponent(req.url.split("?")[0]);
  if (path.endsWith("/")) path += "index.html";
  try {
    const body = await readFile(join(DIST, path));
    res.writeHead(200, { "content-type": types[extname(path)] || "application/octet-stream" });
    res.end(body);
  } catch { res.writeHead(404); res.end("not found"); }
});
await new Promise((r) => server.listen(0, r));
const base = `http://localhost:${server.address().port}`;

const browser = await chromium.launch();
const errors = [];
let failed = 0;
const check = (ok, msg) => { console.log((ok ? "ok   " : "FAIL ") + msg); if (!ok) failed++; };
// src: serve the trainer data from the source (website/app/data) instead of the build, for
// what the live build leaves out (profiles, deeper notes, actions, most lessons); case
// numbers come from the build.
const SRC = fileURLToPath(new URL("../app/data/", import.meta.url));
let NUMS = null;
async function fromSource(route) {
  const name = decodeURIComponent(new URL(route.request().url()).pathname).replace(/^\/app\/data\//, "");
  try {
    let body = await readFile(join(SRC, name));
    if (name === "cases.json") {
      NUMS ||= Object.fromEntries(JSON.parse(await readFile(join(DIST, "app/data/cases.json"), "utf8")).cases.map((c) => [c.id, c.num]));
      const d = JSON.parse(body);
      d.cases.forEach((c) => { if (NUMS[c.id] != null) c.num = NUMS[c.id]; });
      body = JSON.stringify(d);
    }
    await route.fulfill({ body, contentType: "application/json" });
  } catch { await route.fulfill({ status: 404, body: "not found" }); }
}
async function open(url, { width = 1440, store, lsBlocked, src } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(url + ": " + e));
  if (src) await page.route("**/app/data/**", fromSource);
  if (store) await page.addInitScript((s) => localStorage.setItem("ecggym.trainer.v1", s), JSON.stringify(store));
  if (lsBlocked) await page.addInitScript(() => { Object.defineProperty(window, "localStorage", { get() { throw new Error("blocked"); } }); });
  await page.goto(base + url);
  await page.waitForSelector("main h1");
  return page;
}
const html = (page) => page.$eval("main", (m) => m.innerHTML);

// 1. Live build, empty storage.
const cases = await open("/app/#cases");
const nums = await cases.$$eval("main table.cases a[data-case]", (a) => a.map((x) => x.textContent.trim()));
check(nums.length === 28 && nums.every((n, i) => n === String(i + 1)), "28 case links numbered 1..28");
check(await cases.$$eval("main table.cases a[data-case]", (a) => a.every((x) => x.getAttribute("href") === "#case-" + x.dataset.case)), "numbers link to #case-<id>");
check((await cases.getAttribute("main table.cases a:text-is('Ischemie și infarct')", "href")) === "#practice-ischaemia", "theme name links to #practice-ischaemia");
check((await cases.$$("main .icon")).length === 0, "no .icon element in main");
check((await cases.$$("main [data-continue], main a.done")).length === 0, "no Continuă row and no ticks without progress");
check((await cases.$$("main .card, main .eyebrow, main .chip, main .tag")).length === 0, "no card, eyebrow, chip or tag");
check(!/#profile/.test(cases.url()) && (await cases.$$("main .tier-grid")).length === 0, "live build never sends a first visit to #profile");
check((await noOverflow(cases)) === "", "no sideways overflow at 1440");
const casesHtml = await html(cases);
for (const hash of ["#home", "#library", ""]) {
  const p = await open("/app/" + hash);
  check((await html(p)) === casesHtml, `/app/${hash} renders the same view as #cases`);
}

// 2. Progress: ticks, Continuă row, buttons.
const prog = await open("/app/#cases", { store: {
  answers: [{ id: "isch-01", correct: true }, { id: "rhythm-01", correct: false }],
  cards: { "rhythm-01": { due: 0, last: 1, ease: 2.5, interval: 1, reps: 1, lapses: 0 } },
} });
check(await prog.$eval("a[data-case='isch-01']", (a) => a.classList.contains("done")), "correctly answered case is .done");
check(!(await prog.$eval("a[data-case='rhythm-01']", (a) => a.classList.contains("done"))), "wrongly answered case is not .done");
check((await prog.$eval("a[data-case='isch-01']", (a) => getComputedStyle(a, "::after").content)).includes("✓"), "tick is a text glyph");
const cont = (await prog.textContent("[data-continue]")).replace(/\s+/g, " ").trim();
check(/^Continuă\s*Ai rezolvat 1 din 28 de cazuri\. Următorul este cazul 1\./.test(cont), "Continuă sentence: " + cont);
check(/Recapitulează \(1\)/.test(cont) && /Exersează cazuri noi/.test(cont), "buttons: " + cont);
// the two start buttons must not touch (.tr-start gap), wide and narrow
for (const [w, hgt] of [[1440, 900], [390, 844]]) {
  await prog.setViewportSize({ width: w, height: hgt });
  const gap = await prog.evaluate(() => {
    const [a, b] = [...document.querySelectorAll("main .tr-start .btn")].map((x) => x.getBoundingClientRect());
    return Math.max(b.left - a.right, b.top - a.bottom, a.left - b.right, a.top - b.bottom);
  });
  check(gap >= 8, `Recapitulează and Exersează cazuri noi do not touch at ${w}px (gap ${gap}px)`);
}
await prog.setViewportSize({ width: 1440, height: 900 });
await prog.click("text=Recapitulează (1)");
await prog.waitForSelector(".cs-bar");
check(/#practice$/.test(prog.url()) && (await prog.textContent(".cs-count")).trim() === "1 din 1", "Recapitulează starts a session of the 1 due card: " + (await prog.textContent(".cs-count")));
await prog.goBack();
await prog.waitForSelector("[data-continue]");
await prog.click("text=Exersează cazuri noi");
await prog.waitForSelector(".cs-bar");
check(/5/.test(await prog.textContent(".cs-count")), "Exersează cazuri noi starts a session of 5 new cases: " + (await prog.textContent(".cs-count")));
check((await prog.$$("main .icon")).length === 0, "session screen has no icon");
check((await cases.textContent("main .row:last-child .label")).trim() === "Măsurători" && (await cases.getAttribute("main .row:last-child a", "href")) === "#drills", "Cazuri ends with a Măsurători row linking #drills");

// A ctrl-click on "Recapitulează" (new tab) must not turn a later plain #practice visit into a due-only session.
const stale = await open("/app/#cases", { store: {
  answers: [{ id: "isch-01", correct: true }],
  cards: { "rhythm-01": { due: 0, last: 1, ease: 2.5, interval: 1, reps: 1, lapses: 0 } },
} });
await stale.click("text=Recapitulează (1)", { modifiers: ["Control"] });
await stale.evaluate(() => { location.hash = "#practice"; });
await stale.waitForSelector(".cs-bar");
check(!/^1 din 1$/.test((await stale.textContent(".cs-count")).trim()), "ctrl-click leaves no stale due-only mode: " + (await stale.textContent(".cs-count")));
// and a mode that was not consumed is dropped on the next route change
const stale2 = await open("/app/#cases", { store: { cards: { "rhythm-01": { due: 0, last: 1, ease: 2.5, interval: 1, reps: 1, lapses: 0 } } } });
await stale2.click("text=Exersează cazuri noi");
await stale2.waitForSelector(".cs-bar");
await stale2.evaluate(() => { location.hash = "#learn"; });
await stale2.waitForSelector("main h1:text-is('Lecții')");
await stale2.evaluate(() => { location.hash = "#practice"; });
await stale2.waitForSelector(".cs-bar");
check(/^1 din \d+$/.test((await stale2.textContent(".cs-count")).trim()), "a later plain #practice is a normal session");

// 3. English.
const en = await open("/app/?lang=en#cases");
check((await en.textContent("main h1")) === "Cases", "English h1");
check((await en.$$("main table.cases a[data-case]")).length === 28, "English table has 28 links");

// 4. Blocked and broken storage.
for (const [name, opts] of [["blocked", { lsBlocked: true }], ["broken", { store: "x" }]]) {
  const p = await open("/app/#cases", opts.store ? {} : opts);
  check((await p.$$("main table.cases a[data-case]")).length === 28 && (await p.$$("main [data-continue], main a.done")).length === 0, `${name} storage: table, no progress`);
}
const bad = await browser.newContext();
const bp = await bad.newPage();
bp.on("pageerror", (e) => errors.push("broken: " + e));
await bp.addInitScript(() => localStorage.setItem("ecggym.trainer.v1", "{nope"));
await bp.goto(base + "/app/#cases");
await bp.waitForSelector("main table.cases");
check((await bp.$$("main [data-continue]")).length === 0, "broken JSON: no Continuă row");

// 5. Phone.
const ph = await open("/app/#cases", { width: 390, store: { answers: [{ id: "isch-01", correct: true }] } });
check((await noOverflow(ph)) === "", "no horizontal scroll at 390");

// 6. The case screen (Task 9).
const DATA = JSON.parse(await readFile(join(DIST, "app/data/cases.json"), "utf8"));
const isch01 = DATA.cases.find((c) => c.id === "isch-01");
const isch01Dx = DATA.diagnoses[isch01.answer];
const afterLabels = (page) => page.$$eval("main h2.label", (l) => l.map((x) => x.childNodes[0].textContent.trim()));
const optClass = (page, name) => page.$eval(`main .opt:has-text("${name}")`, (b) => b.className);
const canvasBox = (page) => page.$eval("main .figure canvas", (c) => { const r = c.getBoundingClientRect(); return { w: r.width, h: r.height }; });
const noSideScroll = async (page) => (await noOverflow(page)) === "";

const cs = await open("/app/#case-isch-01", { store: { answers: [{ id: "isch-02", correct: true }] } });
await cs.waitForSelector("main .figure canvas");
check((await cs.textContent("main h1")) === "Cazul 12", "case h1 is 'Cazul 12': " + (await cs.textContent("main h1")));
check(/^Femeie, 67 de ani\. ECG în 12 derivații, 25 mm\/s, 10 mm\/mV\.$/.test(await cs.textContent("main .meta")), "meta line: " + (await cs.textContent("main .meta")));
check((await cs.$$eval("main .casenav a", (a) => a.map((x) => x.textContent))).join(",") === "12,13,14,15,16", "casenav lists the module's numbers 12-16");
check((await cs.getAttribute("main .casenav a.cur", "aria-current")) === "page" && (await cs.textContent("main .casenav a.cur")) === "12", "current case is a.cur");
check((await cs.$$eval("main .casenav a.done", (a) => a.map((x) => x.textContent))).join(",") === "13", "solved case is a.done");
check(/PTB-XL/.test(await cs.textContent("main .figbar .cap")), "source caption in the figure bar");
check((await cs.$$("main .opts .opt .dot")).length === 4, "4 answer rows with a dot");
// the hint says "Interpretarea apare imediat după": the row label "Interpretare" must not be there yet
check(!/\bInterpretare\b/.test(await cs.textContent("main")) && (await afterLabels(cs)).length === 0, "no Interpretare before answering");
check((await cs.$$("main .cs-letter, main .tag:not(.opt .tag), main .mk, main .icon, main .pearl")).length === 0, "no letters, tags, icons or cards");
const big = await canvasBox(cs);
check(big.w > big.h && big.w <= 1056, "1440: 3x4 layout, wider than tall: " + JSON.stringify(big));
await cs.click("main .figbar button:text-is('Mărește')");
await cs.waitForTimeout(300);
const zoomed = await canvasBox(cs);
check(Math.abs(zoomed.w - 1.5 * big.w) < 4 && (await noSideScroll(cs)), "Mărește zooms inside the figure, no page scroll: " + JSON.stringify(zoomed));
await cs.click("main .figbar button:text-is('Micșorează')");
await cs.click('main .opt:has-text("STEMI inferior acut")');
check(/\bright\b/.test(await optClass(cs, "STEMI inferior acut")), "correct option gets class right");
check(JSON.stringify(await afterLabels(cs)) === JSON.stringify(["Interpretare", "Criterii ECG", "Capcane", "De ce nu celelalte", "Măsurători", "Cum ți-a mers?"]), "labels after answering: " + (await afterLabels(cs)).join(" | "));
check((await cs.textContent("main .concl")).includes(isch01.takeaway.ro), "takeaway verbatim in .concl");
check((await cs.textContent("main .concl")).startsWith("Concluzie."), ".concl starts with 'Concluzie.'");
check((await cs.$$eval("main dl.why dt", (d) => d.length)) === 3, "dl.why lists the three other options");
check((await cs.evaluate(() => document.activeElement?.textContent)) === "Interpretare", "focus moves to Interpretare");
const azLink = await cs.$$eval("main a[href*='ecg-a-z/']", (l) => l.map((x) => [x.textContent, x.getAttribute("href")]));
check(azLink.length === 1 && azLink[0][0] === "STEMI inferior acut în ECG de la A la Z" && azLink[0][1] === "../ecg-a-z/stemi-inferior-acut/", "A–Z link under Capcane: " + JSON.stringify(azLink));
const critShown = await cs.$$eval("main li", (l) => l.map((x) => x.textContent));
check(critShown.includes(isch01Dx.criteria.ro[0]) && critShown.includes(isch01Dx.pitfalls.ro[0]), "criteria and pitfalls of the right diagnosis shown verbatim");
await cs.locator("main .concl").scrollIntoViewIfNeeded();
await cs.screenshot({ path: process.env.CASE_SHOT || "/tmp/case-1440.png" });
check((await cs.$$eval("main .rate button", (b) => b.map((x) => x.textContent))).join(",") === "Greu,Bine,Ușor", "correct answer offers Greu, Bine, Ușor");
check((await cs.textContent(".tools [data-progress]")).trim() === "2 din 28 rezolvate", "header count updates after a correct answer");
const pager = await cs.$$eval("main .pager a", (a) => a.map((x) => [x.textContent, x.getAttribute("href")]));
check(JSON.stringify(pager) === JSON.stringify([["Toate cazurile", "#cases"], ["Cazul 13 ›", "#case-isch-02"]]), "pager: " + JSON.stringify(pager));
check(await cs.isVisible("main .rate-note"), "a new case says when it comes back");
await cs.click("main .rate button:text-is('Bine')");
await cs.waitForFunction(() => document.querySelector("main h1")?.textContent === "Cazul 13");
check(/#case-isch-02$/.test(cs.url()), "rating moves on to the next case in the module");
const storedNow = () => cs.evaluate(() => JSON.parse(localStorage.getItem("ecggym.trainer.v1")));
const stored = await storedNow();
check(stored.answers.some((a) => a.id === "isch-01" && a.correct === true) && stored.cards["isch-01"], "answer and card stored");
check((await cs.$$eval("main .pager a", (a) => a[0].textContent)) === "‹ Cazul 12", "pager has a previous link on case 13");
// back to case 12 (not due again until tomorrow): answering and rating it again is logged but not graded
await cs.click("main .pager a:text-is('‹ Cazul 12')");
await cs.waitForFunction(() => document.querySelector("main h1")?.textContent === "Cazul 12");
await cs.click('main .opt:has-text("STEMI inferior acut")');
check((await cs.$$("main .rate-note")).length === 0 && (await cs.$$("main .rate button")).length === 3, "a case that is not due: Greu, Bine, Ușor without the scheduling note");
await cs.click("main .rate button:text-is('Bine')");
await cs.waitForFunction(() => document.querySelector("main h1")?.textContent === "Cazul 13");
const again = await storedNow();
check(JSON.stringify(again.cards["isch-01"]) === JSON.stringify(stored.cards["isch-01"]), "re-rating a case that is not due leaves its card unchanged: " + JSON.stringify(again.cards["isch-01"]));
check(again.answers.filter((a) => a.id === "isch-01").length === 2, "the second answer is still logged");

const kb = await open("/app/#case-isch-03");
await kb.waitForSelector("main .opts .opt");
const firstName = (await kb.textContent("main .opts li:first-child .opt")).trim();
await kb.keyboard.press("1");
check(/\b(right|wrong)\b/.test(await kb.$eval("main .opts li:first-child .opt", (b) => b.className)), "pressing 1 picks the first option: " + firstName);

const wr = await open("/app/#case-isch-01");
await wr.click('main .opt:has-text("Pericardită acută")');
check(/\bwrong\b/.test(await optClass(wr, "Pericardită acută")) && /\bright\b/.test(await optClass(wr, "STEMI inferior acut")), "wrong pick: chosen .wrong, answer .right");
const dt0 = await wr.textContent("main dl.why dt");
check(dt0.includes("Pericardită acută") && (await wr.textContent("main dl.why")).includes("Răspunsul tău"), "wrong pick shows 'Răspunsul tău' first in dl.why: " + dt0);
const report = (await wr.textContent("main .case-end .report")).replace(/\s+/g, " ").trim();
check(/^Ai găsit o greșeală în acest caz\? Scrie-ne la \S+@\S+ și menționează cazul 12 \(cod isch-01\)\.$/.test(report), "report line gives the case number, then the code: " + report);
check(decodeURIComponent(await wr.getAttribute("main .case-end .report a", "href")).endsWith("?subject=Greșeală în cazul 12 (cod isch-01)"), "report email subject names the case");
check((await wr.$$eval("main .rate button", (b) => b.map((x) => x.textContent))).join(",") === "Continuă", "wrong answer offers one 'Continuă' button");

const en9 = await open("/app/?lang=en#case-isch-01");
check((await en9.textContent("main h1")) === "Case 12", "English h1 'Case 12'");

const ph9 = await open("/app/#case-isch-01", { width: 390 });
await ph9.waitForSelector("main .figure canvas");
const small = await canvasBox(ph9);
check(small.w <= 390 && small.h > small.w, "390: 6x2 layout fits the screen: " + JSON.stringify(small));
check(await noSideScroll(ph9), "390: no horizontal scroll before answering");
check(await ph9.isHidden("main .label:text-is('Întrebarea')"), "390: 'Întrebarea' label hidden");
await ph9.click('main .opt:has-text("Pericardită acută")');
check(await noSideScroll(ph9), "390: no horizontal scroll after answering");

// Crossing 820px redraws the ECG (3x4 <-> 6x2): the calipers stay where the reader left them.
const cal = await open("/app/#case-isch-01");
await cal.waitForSelector("main .figure canvas");
await cal.click("main .figbar button:text-is('Măsoară cu compasul')");
const readout = () => cal.textContent("main .vw-readout");
const calStart = await readout();
await cal.focus("main .figure .ecg-overlay");
await cal.keyboard.press(" ");
for (let k = 0; k < 5; k++) await cal.keyboard.press("Shift+ArrowRight");
const calSet = await readout();
await cal.setViewportSize({ width: 390, height: 900 });
await cal.waitForTimeout(400);
check(calSet !== calStart && (await readout()) === calSet, `time calipers keep their place across 820px: ${calStart} -> ${calSet} -> ${await readout()}`);
await cal.click("main .figbar button:text-is('Amplitudine')");
await cal.focus("main .figure .ecg-overlay");
for (let k = 0; k < 3; k++) await cal.keyboard.press("ArrowUp");
const voltSet = await readout();
await cal.setViewportSize({ width: 1440, height: 900 });
await cal.waitForTimeout(400);
check((await readout()) === voltSet, `voltage calipers keep their place across 820px: ${voltSet} -> ${await readout()}`);

// The same redraw in a lesson figure keeps the set of shaded bands the reader chose
// (lesson "read", step s4: 5 sets on a 12-lead; source data, the live build leaves it out).
const fig = 'main section.ls-figure:has(button:text-is("ST și T"))';
const paper = (page) => page.$eval(`${fig} .vw-ecg canvas:not(.ecg-overlay)`, (c) => c.toDataURL());
const openFig = async (width) => {
  const p = await open("/app/#lesson-read", { width, src: true });
  await p.waitForSelector(`${fig} .vw-ecg canvas`);
  await p.waitForTimeout(300);
  return p;
};
const ls = await openFig(1440);
const ritm = await paper(ls);
await ls.click(`${fig} button:text-is("ST și T")`);
const st1440 = await paper(ls);
check(st1440 !== ritm, "lesson figure: 'ST și T' draws other bands than 'Ritm'");
await ls.setViewportSize({ width: 390, height: 900 });
await ls.waitForTimeout(400);
const ref390 = await openFig(390);
await ref390.click(`${fig} button:text-is("ST și T")`);
await ref390.waitForTimeout(300);
check((await paper(ls)) === (await paper(ref390)), "lesson figure turned to 390px (6x2) still shows the 'ST și T' bands");
await ls.setViewportSize({ width: 1440, height: 900 });
await ls.waitForTimeout(400);
check((await paper(ls)) === st1440, "lesson figure back at 1440px (3x4) still shows the 'ST și T' bands");

// 7. A practice session uses the same screen, without the pager, and moves on.
const ses = await open("/app/#practice-ischaemia");
await ses.waitForSelector("main .opts .opt");
check(/^Cazul \d+$/.test(await ses.textContent("main h1")) && (await ses.$$("main .pager")).length === 0, "session: 'Cazul N', no pager");
check(/^1 din \d+$/.test(await ses.textContent(".cs-count")), "session count: " + (await ses.textContent(".cs-count")));
await ses.click("main .opts li:first-child .opt");
await ses.click("main .rate button:text-is('Bine'), main .rate button:text-is('Continuă')");
await ses.waitForFunction(() => /^2 din/.test(document.querySelector(".cs-count")?.textContent || ""));
check(/^2 din \d+$/.test((await ses.textContent(".cs-count")).trim()), "session advances after rating: " + (await ses.textContent(".cs-count")));

// 8. The profile sets the depth of the explanation (source data: the live build has no profiles):
// "Mai în detaliu" only for specialists and EP, the "Ce faci" row only for nurses and paramedics;
// everyone else finds the action folded under the conclusion.
for (const [tierId, deep, actionRow] of [["specialist", true, false], ["nurse", false, true], ["student", false, false]]) {
  const p = await open("/app/#case-isch-01", { store: { tier: tierId }, src: true });
  await p.waitForSelector("main .opts .opt");
  await p.click('main .opt:has-text("STEMI inferior acut")');
  if (await p.isVisible("main .fu-skip")) await p.click("main .fu-skip");
  const labels = await afterLabels(p);
  const folded = (await p.$$("main details.case-more")).length;
  check(labels.includes("Mai în detaliu") === deep && labels.includes("Ce faci") === actionRow && folded === (actionRow ? 0 : 1),
    `${tierId}: ${labels.join(" | ")}${folded ? " + folded 'Ce faci'" : ""}`);
}

// 9. Lessons, drills, progress, profile, session end (Task 10).
const learn = await open("/app/#learn");
check((await learn.$$("main ol.steps li .n")).length === 8 && (await learn.$$eval("main ol.steps li .n", (n) => n.map((x) => x.textContent).join(""))) === "12345678", "#learn lists 8 numbered steps");
check((await learn.textContent("main ol.steps li:first-child a")) === "Ritmul", "step names lose the 'Pasul N:' prefix");
const lessonsListed = (await learn.$$("main [data-course=basics] a")).length;
check((await learn.textContent("main [data-course=basics] .label .sub")) === `${lessonsListed} lecții scurte, pentru începători`,
  `the steps row counts what it lists (${lessonsListed}): ` + (await learn.textContent("main [data-course=basics] .label .sub")));
check((await learn.$$("main [data-course=full]")).length === 0, "live build: no 'Cursul complet' row");
const lessonLive = await open("/app/#lesson-basics-rhythm");
await lessonLive.waitForSelector("main .figure canvas");
check((await lessonLive.$$("main h1")).length === 1, "lesson has one h1");
check((await lessonLive.$$("main .opts .opt")).length > 0 && (await lessonLive.$$("main .cs-option, main .cs-letter, main .mk, main .icon")).length === 0, "lesson checks are .opts rows, no old option buttons");
await lessonLive.click("main .ls-check .opts .opt >> nth=0");
check((await lessonLive.$$("main .ls-check .opts.answered")).length >= 1, "answering a lesson check marks the rows");
check(/Treci la pasul următor|Treci la lecția următoare|Am terminat/.test(await lessonLive.textContent("main .lesson-end")), "lesson ends with the next-step button");
await lessonLive.click("main .lesson-end .btn");
await lessonLive.waitForFunction(() => /#lesson-basics-rate$/.test(location.hash));
const lsStore = await lessonLive.evaluate(() => JSON.parse(localStorage.getItem("ecggym.trainer.v1")));
check(lsStore.lessons?.["basics-rhythm"]?.done, "finishing a step stores it as done");
await lessonLive.goto(base + "/app/#learn");
await lessonLive.waitForSelector("main ol.steps");
check((await lessonLive.$$("main ol.steps a.done")).length === 1, "done lesson is muted with a tick on #learn");
const prEmpty = await open("/app/#progress");
check(/0 din 28/.test(await prEmpty.textContent("main")), "#progress shows '0 din 28' with empty storage");
check((await prEmpty.$$("main [data-progress-row=profile]")).length === 0, "live build: no 'Profilul tău' row");
check(/Progresul rămâne doar în acest browser\./.test(await prEmpty.textContent("main [data-progress-row=data]")), "Datele tale note");
const prBlocked = await open("/app/#progress", { lsBlocked: true });
check(/0 din 28/.test(await prBlocked.textContent("main")), "#progress renders with blocked storage");
const prSome = await open("/app/#progress", { store: { answers: [{ id: "isch-01", correct: true }, { id: "isch-02", correct: false }], lessons: { "basics-start": { done: true } } } });
check(/1 din 28/.test(await prSome.textContent("main")) && /Ischemie și infarct1 din 5/.test(await prSome.textContent("main table.cases")), "progress counts a case as solved once answered correctly");
check(/1 din 9/.test(await prSome.textContent("main [data-progress-row=lessons]")), "lessons done / total");
const drillsErr = errors.length;
const dr = await open("/app/#drills");
check((await dr.$$("main .row[data-drill]")).length === 5 && errors.length === drillsErr, "#drills lists 4 measurements and 'Toate, amestecate' without errors");
await dr.click("main a.btn[href='#drill-pr']");
await dr.waitForSelector("main .figure canvas");
check((await dr.textContent("main h1")) === "Intervalul PR" && (await dr.$$("main .card, main .icon, main .tag")).length === 0, "drill screen: h1 and no icons or tags");
await dr.fill("#dr-value", "160");
await dr.click("main button:text-is('Verifică')");
check(/Referință/.test(await dr.textContent("main .dr-result")), "drill shows the reference after Verifică");
const pph = await open("/app/#progress", { width: 390 });
check(await noSideScroll(pph), "390: #progress has no horizontal scroll");
// a session of one due case ends with the score, a next-step note and two buttons
const endS = await open("/app/#practice", { store: { cards: { "rhythm-01": { due: 0, last: 1, ease: 2.5, interval: 1, reps: 1, lapses: 0 } } } });
await endS.evaluate(() => { location.hash = "#cases"; });
await endS.waitForSelector("[data-continue]");
await endS.click("text=Recapitulează (1)");
await endS.waitForSelector("main .opts .opt");
// a wrong first pick queues the case once more, so keep answering until the end
for (let k = 0; k < 4 && !(await endS.$("main .done-view")); k++) {
  await endS.click("main .opts li:first-child .opt");
  await endS.click("main .rate button:last-child");
  await endS.waitForTimeout(200);
}
await endS.waitForSelector("main h1:text-is('Sesiune încheiată')");
check(/\d din 1 corecte/.test(await endS.textContent("main .lead")) && (await endS.$$("main .done-view .btn")).length === 2, "session end: score and two buttons");
// the profile choice (source data: the live build has no profiles)
const prof = await open("/app/#profile", { src: true });
check((await prof.textContent("main h1")) === "Cine ești?" && (await prof.$$("main .opts .opt")).length === 6, "#profile lists six options as .opts rows");
await prof.click("main .opts li:first-child .opt");
check(await prof.evaluate(() => !!JSON.parse(localStorage.getItem("ecggym.trainer.v1")).tier), "choosing a profile stores it");
const profProg = await open("/app/#progress", { store: { tier: "student" }, src: true });
check((await profProg.$$("main [data-progress-row=profile] a[href='#profile']")).length === 1, "with profiles live, Progres links 'Schimbă' to #profile");
// the stylesheet is light only
const css = await (await fetch(base + "/app/css/app.css")).text();
check(!/prefers-color-scheme: dark|data-theme/.test(css), "app.css has no dark theme or data-theme");
const enL = await open("/app/?lang=en#learn");
check((await enL.textContent("main .row[data-course=basics] .label")).startsWith("Read an ECG step by step"), "English #learn label");

check(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
await browser.close();
server.close();
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
