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
const nums = await cases.$$eval("main .topic .nums a[data-case]", (a) => a.map((x) => x.textContent.trim()));
check(nums.length === 28 && nums.every((n, i) => n === String(i + 1)), "28 case links numbered 1..28");
check(await cases.$$eval("main .topic .nums a[data-case]", (a) => a.every((x) => x.getAttribute("href") === "#case-" + x.dataset.case)), "numbers link to #case-<id>");
check((await cases.getAttribute("main .topic h3 a:text-is('Ischemie și infarct')", "href")) === "#practice-ischaemia", "theme name links to #practice-ischaemia");
const topicRows = await cases.$$eval("main .topic", (rows) => rows.map((r) => [r.querySelector("h3").textContent, r.querySelector("p").textContent.length > 20, r.querySelectorAll(".nums a").length]));
check(topicRows.length === 6 && topicRows.every((r) => r[1] && r[2] > 0), "6 topic rows, each with a title, a blurb and number squares: " + topicRows.map((r) => r[0]).join(", "));
check((await cases.$$("main a.next")).length === 0, "no next square without progress");
check((await cases.$$("main .icon")).length === 0, "no .icon element in main");
check((await cases.$$("main [data-continue], main a.done")).length === 0, "no Continuă row and no solved squares without progress");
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
const doneStyle = await prog.$eval("a[data-case='isch-01']", (a) => { const c = getComputedStyle(a); return [c.backgroundColor, c.color]; });
check(doneStyle[0] === "rgb(14, 116, 144)" && doneStyle[1] === "rgb(255, 255, 255)", "solved square is filled teal with white text: " + doneStyle);
check((await prog.$$eval("main a.next", (a) => a.map((x) => x.dataset.num))).join() === "1", "the lowest unsolved case (1) is the next square");
const cont = (await prog.textContent("[data-continue]")).replace(/\s+/g, " ").trim();
check(/^Ai rezolvat 1 din 28 de cazuri\. Urmează cazul 1, din Frecvență și ritm\./.test(cont) && (await prog.$$("[data-continue] h3")).length === 0, "continue sentence, no heading: " + cont);
check(/Continuă cu cazul 1/.test(cont) && (await prog.getAttribute("[data-continue] .btn:not(.quiet)", "href")) === "#case-rhythm-01", "primary button -> next case");
{
  const s = await prog.$eval("[data-continue]", (e) => { const c = getComputedStyle(e); return [c.backgroundColor, c.borderTopWidth, c.boxShadow]; });
  check(s[1] === "1px" && s[2] === "none" && s[0] !== "rgba(0, 0, 0, 0)", "continue box is the site's grey box: " + s);
}
check(/Recapitulează \(1\)/.test(cont) && /Exersează cazuri noi/.test(cont), "buttons: " + cont);
{
  // every published case solved: the box stays with the all-solved sentence
  const ids = await cases.$$eval("main a[data-case]", (a) => a.map((x) => x.dataset.case));
  const all = await open("/app/#cases", { store: { answers: ids.map((id) => ({ id, correct: true })) } });
  const t = (await all.textContent("[data-continue] p")).replace(/\s+/g, " ").trim();
  check(t === "Ai rezolvat toate cele 28 de cazuri. Le poți relua oricând.", "all solved: " + t);
}
// the review and new-case buttons must not touch, wide and narrow
for (const [w, hgt] of [[1440, 900], [390, 844]]) {
  await prog.setViewportSize({ width: w, height: hgt });
  const gap = await prog.evaluate(() => {
    const [a, b] = [...document.querySelectorAll("main .continue .btn.quiet")].map((x) => x.getBoundingClientRect());
    return Math.max(b.left - a.right, b.top - a.bottom, a.left - b.right, a.top - b.bottom);
  });
  check(gap >= 8, `Recapitulează and Exersează cazuri noi do not touch at ${w}px (gap ${gap}px)`);
}
await prog.setViewportSize({ width: 1440, height: 900 });
await prog.click("text=Recapitulează (1)");
await prog.waitForSelector(".crumbs");
check(/#practice$/.test(prog.url()) && (await prog.textContent(".cs-count")).trim() === "1 din 1", "Recapitulează starts a session of the 1 due card: " + (await prog.textContent(".cs-count")));
await prog.goBack();
await prog.waitForSelector("[data-continue]");
await prog.click("text=Exersează cazuri noi");
await prog.waitForSelector(".crumbs");
check(/5/.test(await prog.textContent(".cs-count")), "Exersează cazuri noi starts a session of 5 new cases: " + (await prog.textContent(".cs-count")));
check((await prog.$$("main .icon")).length === 0, "session screen has no icon");
check((await cases.textContent("main section.measure h2")).trim() === "Măsurători" && (await cases.getAttribute("main section.measure a.btn", "href")) === "#drills", "Cazuri ends with a Măsurători block linking #drills");

// A ctrl-click on "Recapitulează" (new tab) must not turn a later plain #practice visit into a due-only session.
const stale = await open("/app/#cases", { store: {
  answers: [{ id: "isch-01", correct: true }],
  cards: { "rhythm-01": { due: 0, last: 1, ease: 2.5, interval: 1, reps: 1, lapses: 0 } },
} });
await stale.click("text=Recapitulează (1)", { modifiers: ["Control"] });
await stale.evaluate(() => { location.hash = "#practice"; });
await stale.waitForSelector(".crumbs");
check(!/^1 din 1$/.test((await stale.textContent(".cs-count")).trim()), "ctrl-click leaves no stale due-only mode: " + (await stale.textContent(".cs-count")));
// and a mode that was not consumed is dropped on the next route change
const stale2 = await open("/app/#cases", { store: { cards: { "rhythm-01": { due: 0, last: 1, ease: 2.5, interval: 1, reps: 1, lapses: 0 } } } });
await stale2.click("text=Exersează cazuri noi");
await stale2.waitForSelector(".crumbs");
await stale2.evaluate(() => { location.hash = "#learn"; });
await stale2.waitForSelector("main h1:text-is('Lecții')");
await stale2.evaluate(() => { location.hash = "#practice"; });
await stale2.waitForSelector(".crumbs");
check(/^1 din \d+$/.test((await stale2.textContent(".cs-count")).trim()), "a later plain #practice is a normal session");

// 3. English.
const en = await open("/app/?lang=en#cases");
check((await en.textContent("main h1")) === "Cases", "English h1");
check((await en.$$("main .topic .nums a[data-case]")).length === 28, "English table has 28 links");

// 4. Blocked and broken storage.
for (const [name, opts] of [["blocked", { lsBlocked: true }], ["broken", { store: "x" }]]) {
  const p = await open("/app/#cases", opts.store ? {} : opts);
  check((await p.$$("main .topic .nums a[data-case]")).length === 28 && (await p.$$("main [data-continue], main a.done")).length === 0, `${name} storage: table, no progress`);
}
const bad = await browser.newContext();
const bp = await bad.newPage();
bp.on("pageerror", (e) => errors.push("broken: " + e));
await bp.addInitScript(() => localStorage.setItem("ecggym.trainer.v1", "{nope"));
await bp.goto(base + "/app/#cases");
await bp.waitForSelector("main .topics");
check((await bp.$$("main [data-continue]")).length === 0, "broken JSON: no Continuă row");

// 5. Phone.
const ph = await open("/app/#cases", { width: 390, store: { answers: [{ id: "isch-01", correct: true }] } });
check((await noOverflow(ph)) === "", "no horizontal scroll at 390");

// 6. The case screen (Task 9).
const DATA = JSON.parse(await readFile(join(DIST, "app/data/cases.json"), "utf8"));
const isch01 = DATA.cases.find((c) => c.id === "isch-01");
const isch01Dx = DATA.diagnoses[isch01.answer];
// the headings of the part below the question, in order (a follow-up's question is not a heading of the page)
const afterLabels = (page) => page.$$eval("main .case-after h2, main .case-after h3:not(.fu-q)", (l) => l.map((x) => x.textContent.trim()));
const optClass = (page, name) => page.$eval(`main .answer:has-text("${name}")`, (b) => b.className);
const canvasBox = (page) => page.$eval("main .vw canvas", (c) => { const r = c.getBoundingClientRect(); return { w: r.width, h: r.height }; });
const noSideScroll = async (page) => (await noOverflow(page)) === "";

const cs = await open("/app/#case-isch-01", { store: { answers: [{ id: "isch-02", correct: true }] } });
await cs.waitForSelector("main .vw canvas");
check((await cs.textContent("main h1")) === "Cazul 12", "case h1 is 'Cazul 12': " + (await cs.textContent("main h1")));
check(/^Femeie, 67 de ani\. Caz ușor\.$/.test(await cs.textContent("main .case-title p")), "meta line: " + (await cs.textContent("main .case-title p")));
check((await cs.textContent("main .crumbs .topic-name")) === "Ischemie și infarct" && (await cs.textContent("main .crumbs a.btn.quiet.sm")) === "Toate cazurile", "crumbs: Toate cazurile button and the topic name");
check((await cs.$$eval("main .crumbs .nums a", (a) => a.map((x) => x.textContent))).join(",") === "12,13,14,15,16", "crumbs list the topic's numbers 12-16");
check((await cs.getAttribute("main .crumbs .nums a.cur", "aria-current")) === "page" && (await cs.textContent("main .crumbs .nums a.cur")) === "12", "current case is a.cur");
check((await cs.$$eval("main .crumbs .nums a.done", (a) => a.map((x) => x.textContent))).join(",") === "13", "solved case is a.done");
check(/PTB-XL/.test(await cs.textContent("main .vw .credit")), "source credit under the figure");
check((await cs.textContent("main .vw .credit .vw-scale")) === "25\u00a0mm/s, 10\u00a0mm/mV.", "paper speed and gain stated under the figure");
check((await cs.$$eval("main .answers .answer .k", (k) => k.map((x) => x.textContent))).join("") === "ABCD", "4 answer tiles with letter discs A-D");
// nothing of the answer before answering: no verdict, no tile state, no tag text, no explanation, no marks
check(!/\bInterpretare\b/.test(await cs.textContent("main")) && (await afterLabels(cs)).length === 0, "no Interpretare before answering");
check(await cs.isHidden("main .verdict") && (await cs.$$("main .answer.right, main .answer.wrong, main .answers.done")).length === 0 && (await cs.$$eval("main .answer .tag", (t) => t.every((x) => x.textContent === ""))), "no verdict and no tile state before answering");
check((await cs.$$("main .case-next, main .rate, main .concl, main .finding")).length === 0, "no conclusion, findings, rating or next row before answering");
check(await cs.isDisabled("main .vw button:text-is('Evidențiază derivațiile')") && await cs.isDisabled("main .vw button:text-is('Marcaje')"), "highlight and marks buttons are disabled before answering");
check((await cs.$$("main .icon, main .pearl, main .chip")).length === 0, "no icons, pearls or chips");
const toolbarLabels = await cs.$$eval("main .vw .toolbar .tool", (t) => t.map((x) => x.firstChild.textContent.trim()));
check(toolbarLabels.join("|") === "Mărire|Amplificare|Compas", "toolbar groups: " + toolbarLabels.join("|"));
check((await cs.$$eval("main .vw .seg button", (b) => b.map((x) => x.getAttribute("aria-label") || x.textContent))).join("|") === "Micșorează|Încadrare|Mărește|5 mm/mV|10 mm/mV|20 mm/mV|Oprit|Timp|Amplitudine", "toolbar buttons");
check((await cs.getAttribute("main .vw .seg button:text-is('Încadrare')", "aria-pressed")) === "true" && (await cs.getAttribute("main .vw .seg button[aria-label='10 mm/mV']", "aria-pressed")) === "true" && (await cs.getAttribute("main .vw .seg button:text-is('Oprit')", "aria-pressed")) === "true", "Încadrare, 10 and Oprit start pressed");
const big = await canvasBox(cs);
check(big.w > big.h && big.w <= 1120 && big.w > 1000, "1440: 3x4 layout across the 1120 wrap, wider than tall: " + JSON.stringify(big));
await cs.click("main .vw button[aria-label='Mărește']");
await cs.waitForTimeout(300);
const zoomed = await canvasBox(cs);
check(Math.abs(zoomed.w - 1.5 * big.w) < 4 && (await noSideScroll(cs)) && (await cs.getAttribute("main .vw .seg button:text-is('Încadrare')", "aria-pressed")) === "false", "Mărește zooms inside the figure, no page scroll: " + JSON.stringify(zoomed));
await cs.click("main .vw button[aria-label='Micșorează']");
check(Math.abs((await canvasBox(cs)).w - big.w) < 4, "Micșorează returns to the full width");
await cs.click("main .vw button[aria-label='Mărește']");
await cs.click("main .vw button:text-is('Încadrare')");
await cs.waitForTimeout(200);
check(Math.abs((await canvasBox(cs)).w - big.w) < 4, "Încadrare fits the ECG to the panel again");
await cs.click('main .answer:has-text("STEMI inferior acut")');
check(/\bright\b/.test(await optClass(cs, "STEMI inferior acut")) && (await cs.textContent("main .answer.right .tag")) === "Corect" && (await cs.textContent("main .verdict")) === "Corect. Mai jos ai interpretarea completă.", "correct tile is .right with 'Corect' and the verdict line");
check((await cs.$$("main .answer.wrong")).length === 0 && (await cs.$$eval("main .answers .answer", (b) => b.every((x) => x.disabled))), "no wrong tile; the tiles are locked");
check(JSON.stringify(await afterLabels(cs)) === JSON.stringify(["Interpretare", "Măsurători", "Concluzie", "STEMI inferior acut", "Criterii ECG", "Capcane", "De ce nu celelalte", "Cum ți-a mers?"]), "headings after answering: " + (await afterLabels(cs)).join(" | "));
check((await cs.textContent("main .concl")).includes(isch01.takeaway.ro), "takeaway verbatim in .concl");
check((await cs.textContent("main .concl h3")) === "Concluzie", ".concl has the h3 'Concluzie'");
check((await cs.$$eval("main .pair .findings .n", (n) => n.length)) > 0 && (await cs.$$eval("main .pair table.meas tr", (r) => r.length)) === 5, "Interpretare (numbered findings) and Măsurători (5 rows) sit side by side in a .pair");
check(await cs.evaluate(() => { const [a, b] = [...document.querySelectorAll("main .pair")[0].children].map((x) => x.getBoundingClientRect()); return a.right <= b.left + 1 && Math.abs(a.top - b.top) < 2; }), "1440: the two panels are side by side");
check((await cs.$$eval("main dl.why dt", (d) => d.length)) === 3, "'De ce nu celelalte' lists the three other options");
check((await cs.$$("main .pair.even .panel")).length === 2, "Criterii ECG and Capcane are two panels");
check(await cs.$eval("main .findings .n", (n) => getComputedStyle(n).backgroundColor) === "rgb(29, 78, 216)", "finding discs are blue #1d4ed8");
check((await cs.evaluate(() => document.activeElement?.textContent)) === "Interpretare", "focus moves to Interpretare");
check((await cs.$$eval("main .vw button:text-is('Evidențiază derivațiile'), main .vw button:text-is('Marcaje')", (b) => b.map((x) => x.disabled))).join() === "false,false", "highlight and marks buttons are enabled after answering");
const azLink = await cs.$$eval("main a[href*='ecg-a-z/']", (l) => l.map((x) => [x.textContent, x.getAttribute("href")]));
check(azLink.length === 1 && azLink[0][0] === "STEMI inferior acut în ECG de la A la Z" && azLink[0][1] === "../ecg-a-z/stemi-inferior-acut/", "A–Z link under Capcane: " + JSON.stringify(azLink));
const critShown = await cs.$$eval("main li", (l) => l.map((x) => x.textContent));
check(critShown.includes(isch01Dx.criteria.ro[0]) && critShown.includes(isch01Dx.pitfalls.ro[0]), "criteria and pitfalls of the right diagnosis shown verbatim");
// the marks: a finding button toggles its marks on the ECG (pressed state follows), the Marcaje button hides them all
const f0 = cs.locator("main button.finding").first();
check((await f0.getAttribute("aria-pressed")) === "false", "finding starts unpressed");
await f0.click();
check((await f0.getAttribute("aria-pressed")) === "true" && (await cs.$$("main .vw .ecg-ann .is-focus")).length > 0, "a finding button shows its marks on the ECG (focus)");
await f0.click();
check((await f0.getAttribute("aria-pressed")) === "false" && (await cs.$$("main .vw .ecg-ann .is-focus")).length === 0, "pressing it again clears the focus");
check((await cs.$$("main .vw .ecg-ann .a-badge")).length > 0, "finding badges are drawn after answering");
check(await cs.$eval("main .vw .ecg-ann .a-badge", (b) => getComputedStyle(b).fill) === "rgb(29, 78, 216)", "badges are blue #1d4ed8");
await cs.click("main .vw button:text-is('Marcaje')");
check((await cs.$$("main .vw .ecg-ann .a-badge")).length === 0 && (await cs.getAttribute("main .vw button:text-is('Marcaje')", "aria-pressed")) === "false", "Marcaje switches the marks off");
await cs.click("main .vw button:text-is('Marcaje')");
check((await cs.$$("main .vw .ecg-ann .a-badge")).length > 0, "and on again");
// the lead highlight redraws the paper
const paperNow = () => cs.$eval("main .vw .vw-ecg canvas:not(.ecg-overlay)", (c) => c.toDataURL());
const hlOn = await paperNow();
await cs.click("main .vw button:text-is('Evidențiază derivațiile')");
const hlOff = await paperNow();
check(hlOn !== hlOff && (await cs.getAttribute("main .vw button:text-is('Evidențiază derivațiile')", "aria-pressed")) === "false", "Evidențiază derivațiile toggles the lead boxes");
await cs.click("main .vw button:text-is('Evidențiază derivațiile')");
// gain redraws the paper
await cs.click("main .vw button[aria-label='20 mm/mV']");
check((await cs.getAttribute("main .vw button[aria-label='20 mm/mV']", "aria-pressed")) === "true" && (await cs.getAttribute("main .vw button[aria-label='10 mm/mV']", "aria-pressed")) === "false" && (await paperNow()) !== hlOn, "Amplificare 20 redraws the ECG and presses 20");
check((await cs.textContent("main .vw .credit .vw-scale")) === "25\u00a0mm/s, 20\u00a0mm/mV.", "the stated gain follows the buttons");
await cs.click("main .vw button[aria-label='10 mm/mV']");
await cs.locator("main .concl").scrollIntoViewIfNeeded();
await cs.screenshot({ path: process.env.CASE_SHOT || "/tmp/case-1440.png" });
check((await cs.$$eval("main .rate button", (b) => b.map((x) => x.textContent))).join(",") === "Greu,Bine,Ușor", "correct answer offers Greu, Bine, Ușor");
check((await cs.textContent(".tools [data-progress]")).trim() === "2 din 28 rezolvate", "header count updates after a correct answer");
const nextRow = await cs.$$eval("main .case-next a", (a) => a.map((x) => [x.textContent, x.getAttribute("href"), x.className]));
check(JSON.stringify(nextRow.slice(0, 2)) === JSON.stringify([["Cazul 13", "#case-isch-02", "btn"], ["Toate cazurile", "#cases", "btn quiet"]]), "next row: primary Cazul 13, quiet Toate cazurile: " + JSON.stringify(nextRow));
check((await cs.$$("main .case-next .report")).length === 1 && await cs.$eval("main .case-next .report", (r) => { const n = r.closest(".case-next").getBoundingClientRect(); return n.right - r.getBoundingClientRect().right < 4; }), "the report line is in the next row, right-aligned");
check(await cs.isVisible("main .rate-note"), "a new case says when it comes back");
await cs.click("main .rate button:text-is('Bine')");
await cs.waitForFunction(() => document.querySelector("main h1")?.textContent === "Cazul 13");
check(/#case-isch-02$/.test(cs.url()), "rating moves on to the next case in the module");
const storedNow = () => cs.evaluate(() => JSON.parse(localStorage.getItem("ecggym.trainer.v1")));
const stored = await storedNow();
check(stored.answers.some((a) => a.id === "isch-01" && a.correct === true) && stored.cards["isch-01"], "answer and card stored");
check((await cs.getAttribute("main .crumbs .nums a:text-is('12')", "href")) === "#case-isch-01", "the crumbs link back to case 12 from case 13");
// back to case 12 (not due again until tomorrow): answering and rating it again is logged but not graded
await cs.click("main .crumbs .nums a:text-is('12')");
await cs.waitForFunction(() => document.querySelector("main h1")?.textContent === "Cazul 12");
await cs.click('main .answer:has-text("STEMI inferior acut")');
check((await cs.$$("main .rate-note")).length === 0 && (await cs.$$("main .rate button")).length === 3, "a case that is not due: Greu, Bine, Ușor without the scheduling note");
await cs.click("main .rate button:text-is('Bine')");
await cs.waitForFunction(() => document.querySelector("main h1")?.textContent === "Cazul 13");
const again = await storedNow();
check(JSON.stringify(again.cards["isch-01"]) === JSON.stringify(stored.cards["isch-01"]), "re-rating a case that is not due leaves its card unchanged: " + JSON.stringify(again.cards["isch-01"]));
check(again.answers.filter((a) => a.id === "isch-01").length === 2, "the second answer is still logged");

const kb = await open("/app/#case-isch-03");
await kb.waitForSelector("main .answers .answer");
const firstName = (await kb.textContent("main .answers li:first-child .answer")).trim();
await kb.keyboard.press("1");
check(/\b(right|wrong)\b/.test(await kb.$eval("main .answers li:first-child .answer", (b) => b.className)), "pressing 1 picks the first option: " + firstName);
const kb2 = await open("/app/#case-isch-03");
await kb2.waitForSelector("main .answers .answer");
await kb2.keyboard.press("d");
check(await kb2.$eval("main .answers li:nth-child(4) .answer", (b) => b.disabled), "pressing d picks the fourth option");

const wr = await open("/app/#case-isch-01");
await wr.click('main .answer:has-text("Pericardită acută")');
check(/\bwrong\b/.test(await optClass(wr, "Pericardită acută")) && /\bright\b/.test(await optClass(wr, "STEMI inferior acut")), "wrong pick: chosen .wrong, answer .right");
check((await wr.textContent("main .answer.wrong .tag")) === "Răspunsul tău" && (await wr.textContent("main .answer.right .tag")) === "Răspunsul corect", "wrong pick: tags 'Răspunsul tău' and 'Răspunsul corect'");
check((await wr.textContent("main .verdict")) === "Nu chiar. Răspunsul corect este STEMI inferior acut; mai jos vezi de ce.", "wrong pick verdict: " + (await wr.textContent("main .verdict")));
const dt0 = await wr.textContent("main dl.why dt");
check(dt0.includes("Pericardită acută") && (await wr.textContent("main dl.why")).includes("Răspunsul tău"), "wrong pick shows 'Răspunsul tău' first in 'De ce nu celelalte': " + dt0);
const report = (await wr.textContent("main .case-next .report")).replace(/\s+/g, " ").trim();
check(/^Ai găsit o greșeală în acest caz\? Scrie-ne la \S+@\S+ și menționează cazul 12 \(cod isch-01\)\.$/.test(report), "report line gives the case number, then the code: " + report);
check(decodeURIComponent(await wr.getAttribute("main .case-next .report a", "href")).endsWith("?subject=Greșeală în cazul 12 (cod isch-01)"), "report email subject names the case");
check((await wr.$$("main .rate")).length === 0 && (await wr.$$eval("main .case-next a.btn", (a) => a.map((x) => x.textContent))).join(",") === "Cazul 13,Toate cazurile", "wrong answer: no rating, the next row offers Cazul 13 and Toate cazurile");
check((await wr.$$eval("main .concl", (c) => c.length)) === 1 && (await wr.$$eval("main .block h2", (h) => h.map((x) => x.textContent))).join("|") === "STEMI inferior acut|De ce nu celelalte", "wrong answer shows the same explanation");

const en9 = await open("/app/?lang=en#case-isch-01");
check((await en9.textContent("main h1")) === "Case 12", "English h1 'Case 12'");

const ph9 = await open("/app/#case-isch-01", { width: 390 });
await ph9.waitForSelector("main .vw canvas");
const small = await canvasBox(ph9);
check(small.w <= 390 && small.h > small.w, "390: 6x2 layout fits the screen: " + JSON.stringify(small));
check(await noSideScroll(ph9), "390: no horizontal scroll before answering");
check(await ph9.evaluate(() => { const r = [...document.querySelectorAll("main .answers .answer")].map((b) => b.getBoundingClientRect()); return r.every((x) => Math.abs(x.left - r[0].left) < 2 && x.width > 300); }), "390: answer tiles are one column");
check(await ph9.evaluate(() => { const b = document.querySelector("main .vw .toolbar").getBoundingClientRect(); return b.right <= 390; }), "390: the toolbar wraps inside the screen");
await ph9.click('main .answer:has-text("Pericardită acută")');
check(await noSideScroll(ph9), "390: no horizontal scroll after answering");
check(await ph9.evaluate(() => { const [a, b] = [...document.querySelectorAll("main .pair")[0].children].map((x) => x.getBoundingClientRect()); return b.top >= a.bottom - 1; }), "390: Interpretare and Măsurători stack");

// Crossing 820px redraws the ECG (3x4 <-> 6x2): the calipers stay where the reader left them.
const cal = await open("/app/#case-isch-01");
await cal.waitForSelector("main .vw canvas");
await cal.click("main .vw .seg button:text-is('Timp')");
check((await cal.getAttribute("main .vw .seg button:text-is('Timp')", "aria-pressed")) === "true" && (await cal.getAttribute("main .vw .seg button:text-is('Oprit')", "aria-pressed")) === "false", "Compas Timp is pressed, Oprit is not");
const readout = () => cal.textContent("main .vw .vw-readout");
const calStart = await readout();
await cal.focus("main .vw .ecg-overlay");
await cal.keyboard.press(" ");
for (let k = 0; k < 5; k++) await cal.keyboard.press("Shift+ArrowRight");
const calSet = await readout();
await cal.setViewportSize({ width: 390, height: 900 });
await cal.waitForTimeout(400);
check(calSet !== calStart && (await readout()) === calSet, `time calipers keep their place across 820px: ${calStart} -> ${calSet} -> ${await readout()}`);
await cal.click("main .vw .seg button:text-is('Amplitudine')");
await cal.focus("main .vw .ecg-overlay");
for (let k = 0; k < 3; k++) await cal.keyboard.press("ArrowUp");
const voltSet = await readout();
await cal.setViewportSize({ width: 1440, height: 900 });
await cal.waitForTimeout(400);
check((await readout()) === voltSet, `voltage calipers keep their place across 820px: ${voltSet} -> ${await readout()}`);
await cal.click("main .vw .seg button:text-is('Oprit')");
check((await readout()) === "" && (await cal.$$("main .vw .vw-hint:not([hidden])")).length === 0, "Compas Oprit clears the readout and the hint");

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

const mixed = await open("/app/#practice");
await mixed.waitForSelector("main .answers .answer");
check((await mixed.$$("main .crumbs .topic-name:not(.cs-count)")).length === 0, "a mixed session does not show the theme");
// 7. A practice session uses the same screen, without the pager, and moves on.
const ses = await open("/app/#practice-ischaemia");
await ses.waitForSelector("main .answers .answer");
check(/^Cazul \d+$/.test(await ses.textContent("main h1")) && (await ses.$$("main .crumbs .nums")).length === 0, "session: 'Cazul N', no case numbers in the crumbs");
check((await ses.textContent("main .crumbs .cs-quit")) === "Ieșire" && (await ses.textContent("main .crumbs .topic-name:not(.cs-count)")) === "Ischemie și infarct", "theme session: Ieșire button and the theme name");
check(/^1 din \d+$/.test(await ses.textContent(".cs-count")), "session count: " + (await ses.textContent(".cs-count")));
await ses.click("main .answers li:first-child .answer");
await ses.click("main .rate button:text-is('Bine'), main .case-next button.btn:text-is('Continuă')");
await ses.waitForFunction(() => /^2 din/.test(document.querySelector(".cs-count")?.textContent || ""));
check(/^2 din \d+$/.test((await ses.textContent(".cs-count")).trim()), "session advances after rating: " + (await ses.textContent(".cs-count")));

// 8. The profile sets the depth of the explanation (source data: the live build has no profiles):
// "Mai în detaliu" only for specialists and EP, the "Ce faci" row only for nurses and paramedics;
// everyone else finds the action folded under the conclusion.
for (const [tierId, deep, actionRow] of [["specialist", true, false], ["nurse", false, true], ["student", false, false]]) {
  const p = await open("/app/#case-isch-01", { store: { tier: tierId }, src: true });
  await p.waitForSelector("main .answers .answer");
  await p.click('main .answer:has-text("STEMI inferior acut")');
  if (await p.isVisible("main .fu-skip")) await p.click("main .fu-skip");
  const labels = await afterLabels(p);
  const folded = (await p.$$("main .concl details.case-more")).length;
  check(labels.includes("Mai în detaliu") === deep && labels.includes("Ce faci") === actionRow && folded === (actionRow ? 0 : 1),
    `${tierId}: ${labels.join(" | ")}${folded ? " + folded 'Ce faci'" : ""}`);
}

// 9. Lessons, drills, progress, profile, session end (Task 10).
const learn = await open("/app/#learn");
const discs = await learn.$$eval("main [data-course=basics] .lrow .disc", (n) => n.map((x) => x.textContent).join(""));
check(discs === "12345678", "#learn lists the beginners' course as a bordered list, steps 1-8 with a numbered disc: " + discs);
check((await learn.$$("main [data-course=basics] .lrow")).length === 9 && (await learn.$$("main [data-course=basics] .lrow:first-child .disc")).length === 0 && (await learn.$$("main [data-course=basics] .lrow:first-child .disc-gap")).length === 1, "the intro row has no disc, only a spacer");
check((await learn.textContent("main .lrow:nth-child(2) h3 a")) === "Ritmul", "step names lose the 'Pasul N:' prefix");
check((await learn.$$("main .lrow")).length >= 9 && (await learn.$$eval("main .lrow", (r) => r.every((x) => x.querySelector("h3 a") && x.querySelector("p").textContent.length > 20 && /min/.test(x.querySelector(".lside").textContent)))), "each lesson row has a link, a summary and its length");
const lessonsListed = (await learn.$$("main [data-course=basics] .lrow")).length;
check((await learn.textContent("main [data-course=basics] > .small")) === `${lessonsListed} lecții scurte, pentru începători`,
  `the list counts what it lists (${lessonsListed}): ` + (await learn.textContent("main [data-course=basics] > .small")));
check((await learn.$$("main [data-course=full]")).length === 0, "live build: no 'Cursul complet' list");
check((await learn.$$("main .lrow.done")).length === 0 && (await learn.$$("main .card, main .eyebrow, main .icon")).length === 0, "no lesson is done without progress");
check(await noSideScroll(learn), "#learn: no sideways scroll at 1440");
const lessonLive = await open("/app/#lesson-basics-rhythm");
await lessonLive.waitForSelector("main .vw canvas");
check((await lessonLive.$$("main h1")).length === 1, "lesson has one h1");
check((await lessonLive.$$("main .ls-check .answers .answer .k")).length > 0 && (await lessonLive.$$("main .cs-option, main .cs-letter, main .mk, main .icon, main .opts")).length === 0, "lesson checks are answer tiles with letter discs");
check(await lessonLive.evaluate(() => [...document.querySelectorAll("main .ls-body")].every((b) => b.getBoundingClientRect().width <= 761)), "lesson text columns are at most 760px wide");
check((await lessonLive.$$("main .crumbs .nums a")).length === 8 && (await lessonLive.textContent("main .crumbs .nums a.cur")) === "1", "lesson crumbs: a square per lesson, the current one outlined");
// a lesson check: wrong pick marks both tiles, right pick marks only the right one; each gets a verdict line
const chk = lessonLive.locator("main .ls-check").first();
const stepAnswer = await lessonLive.evaluate(async () => {
  const d = await (await fetch("data/lessons.json")).json();
  const l = d.lessons.find((x) => x.id === "basics-rhythm");
  return l.steps.find((s) => s.type === "check").answer;
});
const pickWrong = stepAnswer === 0 ? 1 : 0;
await chk.locator(".answer").nth(pickWrong).click();
check(/\bwrong\b/.test(await chk.locator(".answer").nth(pickWrong).getAttribute("class")) && /\bright\b/.test(await chk.locator(".answer").nth(stepAnswer).getAttribute("class")), "lesson check: the wrong pick is .wrong, the answer is .right");
check((await chk.locator(".answer.wrong .tag").textContent()) === "Răspunsul tău" && (await chk.locator(".answer.right .tag").textContent()) === "Răspunsul corect" && (await chk.locator(".verdict").textContent()) === "Incorect.", "lesson check: tags and the verdict line 'Incorect.'");
check((await chk.locator(".answers.done").count()) === 1 && (await chk.locator(".answer:not(:disabled)").count()) === 0, "lesson check: the tiles are locked once answered");
const chk2 = lessonLive.locator("main .ls-check").nth(1);
const second = await lessonLive.evaluate(async () => {
  const d = await (await fetch("data/lessons.json")).json();
  return d.lessons.find((x) => x.id === "basics-rhythm").steps.filter((s) => s.type === "check")[1].answer;
});
await chk2.locator(".answer").nth(second).click();
check((await chk2.locator(".answer.wrong").count()) === 0 && (await chk2.locator(".answer.right .tag").textContent()) === "Corect" && (await chk2.locator(".verdict").textContent()) === "Corect.", "lesson check: a right pick shows only .right 'Corect' and the verdict 'Corect.'");
check(/Treci la pasul următor|Treci la lecția următoare|Am terminat/.test(await lessonLive.textContent("main .lesson-end")), "lesson ends with the next-step button");
check((await lessonLive.textContent("main .lesson-end a.btn.quiet")) === "Pasul anterior" && (await lessonLive.getAttribute("main .lesson-end a.btn.quiet", "href")) === "#lesson-basics-start" && (await lessonLive.$eval("main .lesson-end > .btn", (b) => b.tagName === "BUTTON" && !b.classList.contains("quiet"))), "lesson end: primary next, quiet previous step");
await lessonLive.click("main .lesson-end button.btn");
await lessonLive.waitForFunction(() => /#lesson-basics-rate$/.test(location.hash));
const lsStore = await lessonLive.evaluate(() => JSON.parse(localStorage.getItem("ecggym.trainer.v1")));
check(lsStore.lessons?.["basics-rhythm"]?.done, "finishing a step stores it as done");
await lessonLive.goto(base + "/app/#learn");
await lessonLive.waitForSelector("main ol.lessons");
check((await lessonLive.$$("main .lrow.done")).length === 1 && /Terminată/.test(await lessonLive.textContent("main .lrow.done .lside")), "#learn shows the done lesson: .done row with 'Terminată'");
const doneDisc = await lessonLive.$eval("main .lrow.done .disc", (d) => { const c = getComputedStyle(d); return [c.backgroundColor, c.color]; });
check(doneDisc[0] === "rgb(14, 116, 144)" && doneDisc[1] === "rgb(255, 255, 255)", "the done lesson's disc is filled teal with white text: " + doneDisc);
check((await lessonLive.$eval("main .lrow:not(.done) .disc", (d) => getComputedStyle(d).backgroundColor)) === "rgb(255, 255, 255)", "an undone lesson's disc is white");
// a guided lesson step: frames, one primary and one quiet button, no arrows
const guided = await open("/app/#lesson-basics-start");
await guided.waitForSelector("main .ls-guided .vw canvas");
check((await guided.textContent("main .ls-guided .gd-btns .btn:not(.quiet)")) === "Mai departe" && (await guided.textContent("main .ls-guided .gd-btns .btn.quiet")) === "Înapoi" && await guided.isDisabled("main .ls-guided .gd-btns .btn.quiet"), "guided frames: 'Înapoi' (quiet, disabled on frame 1) and 'Mai departe' (primary)");
await guided.click("main .ls-guided .gd-btns .btn:not(.quiet)");
check(/^2 din \d+$/.test(await guided.textContent("main .ls-guided .gd-count")) && (await guided.getAttribute("main .ls-guided .gd-dot:nth-child(2)", "aria-current")) === "step", "'Mai departe' shows frame 2");
// a calipers exercise: the segmented toolbar, an input, a result panel (lesson "pr", source data)
const task = await open("/app/#lesson-basics-pr", { src: true });
await task.waitForSelector("main .ls-task .vw canvas");
check((await task.$$("main .ls-task .vw .toolbar .seg button")).length >= 9 && (await task.$$("main .ls-task .dr-panel input")).length === 1, "calipers exercise: the viewer toolbar with its segmented controls and an input");
await task.fill("main .ls-task input", "160");
await task.click("main .ls-task button:text-is('Verifică')");
check(/Referință/.test(await task.textContent("main .ls-task .dr-result")) && /good|off/.test(await task.getAttribute("main .ls-task .dr-result", "class")), "calipers exercise: the result panel shows the reference");
const prEmpty = await open("/app/#progress");
check(/0 din 28/.test(await prEmpty.textContent("main")), "#progress shows '0 din 28' with empty storage");
check((await prEmpty.$$("main [data-progress-row=profile]")).length === 0, "live build: no 'Profilul tău' row");
check(/Progresul rămâne doar în acest browser\./.test(await prEmpty.textContent("main [data-progress-row=data]")), "Datele tale note");
check((await prEmpty.$$("main .topic .nums a.done")).length === 0 && (await prEmpty.$$("main .topic")).length >= 6, "empty progress: topic rows, no filled squares");
check((await prEmpty.textContent("main .empty a.btn")) === "Începe cu primul caz" && (await prEmpty.getAttribute("main .empty a.btn", "href")) === "#case-rhythm-01", "empty progress invites the first case with a primary button: " + (await prEmpty.getAttribute("main .empty a.btn", "href")));
const prBlocked = await open("/app/#progress", { lsBlocked: true });
check(/0 din 28/.test(await prBlocked.textContent("main")), "#progress renders with blocked storage");
const prSome = await open("/app/#progress", { store: { answers: [{ id: "isch-01", correct: true }, { id: "isch-02", correct: false }], lessons: { "basics-start": { done: true }, "basics-rhythm": { done: true } } } });
const ischRow = prSome.locator("main .topic:has(h3 a:text-is('Ischemie și infarct'))");
check(/1 din 28/.test(await prSome.textContent("main")) && (await ischRow.locator("p").textContent()) === "1 din 5", "progress counts a case as solved once answered correctly");
check((await ischRow.locator(".nums a.done").allTextContents()).join() === "12" && (await prSome.$$("main [data-progress-row=cases] .nums a.done")).length === 1, "progress: only the solved case's square is filled (12)");
check(await prSome.$eval("main [data-progress-row=cases] .nums a.done", (a) => { const c = getComputedStyle(a); return c.backgroundColor === "rgb(14, 116, 144)" && c.color === "rgb(255, 255, 255)"; }), "the solved square is filled teal with white text");
check((await prSome.$$("main .empty")).length === 0, "no first-case invitation once something is solved");
const lessonSquares = (await prSome.$$eval("main [data-progress-row=lessons] .nums a", (a) => a.map((x) => x.textContent + (x.classList.contains("done") ? "*" : "")))).join();
check(/2 din 9/.test(await prSome.textContent("main [data-progress-row=lessons]")) && lessonSquares === "1*,2,3,4,5,6,7,8", "lessons done / total; squares 1-8 (no intro square), the done step filled: " + lessonSquares);
check((await prSome.$$("main [data-progress-row=drills] table.stats tbody tr")).length === 4, "drills summary: a row per measurement");
const drillsErr = errors.length;
const dr = await open("/app/#drills");
check((await dr.$$("main .topics [data-drill]")).length === 5 && errors.length === drillsErr, "#drills lists 4 measurements and 'Toate la un loc' as rows, without errors");
check((await dr.$$eval("main [data-drill]", (r) => r.every((x) => x.querySelector("h3") && x.querySelector("a.btn[href^='#drill-']")))), "each drill row has a title and a primary start button");
await dr.click("main a.btn[href='#drill-pr']");
await dr.waitForSelector("main .vw canvas");
check((await dr.textContent("main h1")) === "Intervalul PR" && (await dr.$$("main .card, main .icon, main .tag")).length === 0, "drill screen: h1 and no icons or tags");
check((await dr.textContent("main .crumbs .cs-quit")) === "Ieșire" && /^1 din \d+$/.test(await dr.textContent("main .crumbs .cs-count")), "drill crumbs: Ieșire and the count");
await dr.fill("#dr-value", "160");
await dr.click("main button:text-is('Verifică')");
check(/Referință/.test(await dr.textContent("main .dr-result")), "drill shows the reference after Verifică");
check(/\b(good|close|off)\b/.test(await dr.getAttribute("main .dr-result", "class")) && (await dr.$$("main .dr-result .dr-verdict")).length === 1 && await dr.isDisabled("main button:text-is('Verifică')"), "drill check: the result panel with a verdict, the check button locked");
check((await dr.$$eval("main .dr-actions .btn", (b) => b.map((x) => x.textContent))).join("|") === "Continuă|Vezi diagnosticul acestui ECG", "drill result: primary Continuă, quiet link to the case");
check(await noSideScroll(dr), "drill: no sideways scroll at 1440");
const pph = await open("/app/#progress", { width: 390 });
check(await noSideScroll(pph), "390: #progress has no horizontal scroll");
// a session of one due case ends with the score, a next-step note and two buttons
const endS = await open("/app/#practice", { store: { cards: { "rhythm-01": { due: 0, last: 1, ease: 2.5, interval: 1, reps: 1, lapses: 0 } } } });
await endS.evaluate(() => { location.hash = "#cases"; });
await endS.waitForSelector("[data-continue]");
await endS.click("text=Recapitulează (1)");
await endS.waitForSelector("main .answers .answer");
// a wrong first pick queues the case once more, so keep answering until the end
for (let k = 0; k < 4 && !(await endS.$("main .done-view")); k++) {
  await endS.click("main .answers li:first-child .answer");
  await endS.click("main .rate button:last-child, main .case-next button.btn");
  await endS.waitForTimeout(200);
}
await endS.waitForSelector("main h1:text-is('Sesiune încheiată')");
check(/\d din 1 corecte/.test(await endS.textContent("main .done-view .lede")) && (await endS.$$("main .done-view .btn")).length === 2, "session end: score and two buttons");
// the profile choice (source data: the live build has no profiles)
const prof = await open("/app/#profile", { src: true });
check((await prof.textContent("main h1")) === "Cine ești?" && (await prof.$$("main .answers .answer")).length === 6 && (await prof.$$("main .answers .answer .k")).length === 0, "#profile lists six options as answer tiles");
check((await prof.$$("main .answers .answer[aria-pressed=true]")).length === 0, "no profile is chosen on a first visit");
const firstProfile = (await prof.textContent("main .answers li:first-child .opt-name")).trim();
await prof.click("main .answers li:first-child .answer");
const storedTier = await prof.evaluate(() => JSON.parse(localStorage.getItem("ecggym.trainer.v1")).tier);
check(!!storedTier, "choosing a profile stores it: " + storedTier);
await prof.goto(base + "/app/#profile");
await prof.waitForSelector("main .answers .answer");
check((await prof.$$("main .answers .answer[aria-pressed=true]")).length === 1 && (await prof.textContent("main .answers .answer[aria-pressed=true] .opt-name")).trim() === firstProfile && (await prof.textContent("main .answers .answer[aria-pressed=true] .tag")) === "Profilul tău", "the stored profile is shown chosen, with the words 'Profilul tău'");
check(await noSideScroll(prof), "#profile: no sideways scroll at 1440");
const profPh = await open("/app/#profile", { width: 390, src: true, store: { tier: "student" } });
check(await noSideScroll(profPh), "#profile: no sideways scroll at 390");
const profProg = await open("/app/#progress", { store: { tier: "student" }, src: true });
check((await profProg.$$("main [data-progress-row=profile] a[href='#profile']")).length === 1, "with profiles live, Progres links 'Schimbă' to #profile");
// the stylesheet is light only
const css = await (await fetch(base + "/app/css/app.css")).text();
check(!/prefers-color-scheme: dark|data-theme/.test(css), "app.css has no dark theme or data-theme");
const enL = await open("/app/?lang=en#learn");
check((await enL.textContent("main [data-course=basics] h2")).startsWith("Read an ECG step by step") && /^\d+ short lessons for beginners$/.test(await enL.textContent("main [data-course=basics] > .small")), "English #learn heading and count");

check(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
await browser.close();
server.close();
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
