// The free home page (round-5 look): hero, topic rows, number squares, continue box, beginners band, A to Z, FAQ, no sideways scroll.
// Run after `python3 build.py`:  node tests/e2e_home.mjs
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
async function open(url, width = 1440) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(url + ": " + e));
  await page.goto(base + url);
  return page;
}
// 1. Romanian home, empty storage.
const ro = await open("/");
check((await ro.$$("h1")).length === 1, "exactly one h1");
check((await ro.textContent("h1")) === "Citește ECG-uri reale, pas cu pas", "hero title");
const h2s = await ro.$$eval("main h2", (e) => e.map((x) => x.textContent.trim()));
const wantH2 = ["Cazuri", "Primul tău ECG, citit pas cu pas", "ECG de la A la Z", "Măsurători", "Pentru cine", "Întrebări frecvente"];
check(JSON.stringify(h2s.filter((l) => l !== "ECG-ul săptămânii")) === JSON.stringify(wantH2), "section headings in order: " + h2s.join(" | "));
if (h2s.includes("ECG-ul săptămânii")) check(h2s.indexOf("ECG-ul săptămânii") === h2s.indexOf("ECG de la A la Z") + 1, "weekly block follows A to Z");
// hero
check((await ro.getAttribute(".hero .actions a.btn:not(.quiet)", "href")) === "app/#case-rhythm-01", "hero primary -> first case in the trainer");
check((await ro.textContent(".hero .btn.quiet")) === "Lecții pentru începători" && (await ro.getAttribute(".hero .btn.quiet", "href")) === "#incepatori", "hero quiet button -> beginners band");
check((await ro.textContent(".hero .note")).includes("rămâne doar în acest browser"), "hero privacy line");
check(await ro.isVisible("[data-first-visit]") && await ro.isHidden("[data-continue]"), "first visit: buttons shown, continue box hidden");
check((await ro.getAttribute(".hero-ecg img", "src")).endsWith("static/img/hero-ecg.svg"), "hero ECG image");
const cap = (await ro.textContent(".hero-ecg figcaption")).replace(/\s+/g, " ");
check(cap.includes("Cazul 1: DI, DII și V1, 25 mm/s, 10 mm/mV") && cap.includes("PTB-XL, înregistrarea 33, CC BY 4.0"), "hero caption and credit: " + cap);
check((await ro.$$(".hero-ecg img[alt]")).length === 1, "hero ECG has alt text");
// cases: topic rows with blurbs, number squares
const nums = await ro.$$eval(".topics a[data-case]", (a) => a.map((x) => x.textContent.trim()));
check(nums.length === 28 && nums.every((t, i) => t === String(i + 1)), "case list has 28 links numbered 1..28");
const rows = await ro.$$eval(".topic", (r) => r.map((x) => ({ h: x.querySelector("h3 a")?.textContent.trim(), p: x.querySelector("p")?.textContent.trim().length, n: x.querySelectorAll(".nums a").length })));
check(rows.length === 6 && rows.every((r) => r.h && r.p > 20), "6 topic rows with title and blurb: " + rows.map((r) => r.h).join(" | "));
check(JSON.stringify(rows.map((r) => r.n)) === "[5,6,5,6,3,3]", "squares per topic");
check((await ro.textContent("#cazuri .section-head p")).startsWith("28 de cazuri în 6 teme."), "cases intro: 'de' from 20 up, none below");
check((await ro.getAttribute(".topics a[data-case]:text-is('12')", "href")) === "app/#case-isch-01", "link 12 -> app/#case-isch-01");
check((await ro.$$eval(".topics a[data-case]", (a) => a.every((x) => x.dataset.num === x.textContent.trim()))), "every case link carries data-num");
check((await ro.$$(".nums a.done, .nums a.next")).length === 0, "no solved or next square on first visit");
// beginners
check((await ro.$$(".steps li a")).length === 8, "eight lesson steps");
check((await ro.$$eval(".steps a, #incepatori .btn, #incepatori .actions a", (a) => a.every((x) => /app\/#(lesson-|learn)/.test(x.getAttribute("href"))))), "lesson links go to app/#lesson-<id> or #learn");
check((await ro.textContent("#incepatori .actions .btn")) === "Începe cu prima lecție" && (await ro.textContent("#incepatori .actions a:not(.btn)")) === "Toate lecțiile", "beginners buttons");
check((await ro.textContent("#incepatori .intro")).startsWith("9 lecții scurte"), "lesson count 9, no 'de'");
check((await ro.$$eval("svg.beat .lbl rect", (r) => r.length === 6 && r.every((x) => x.getAttribute("rx") === "5"))), "beat diagram: six labels, rx 5");
check(!!(await ro.getAttribute("svg.beat", "aria-label")), "beat diagram has an aria-label");
// A to Z
const letters = await ro.$$eval(".letters a", (a) => a.map((x) => x.textContent.trim()));
check(letters.length >= 3 && letters.every((l) => /^[A-Z]$/.test(l)) && JSON.stringify(letters) === JSON.stringify([...letters].sort()), "A-Z letters shown, sorted: " + letters.join(""));
const ex = await ro.$$eval("#az .rows li", (l) => l.map((x) => ({ name: x.querySelector("a").childNodes[0].textContent.trim(), num: x.querySelector("span").textContent.trim(), href: x.querySelector("a").getAttribute("href") })));
check(ex.length === 6 && ex.every((e) => /^Cazul \d+$/.test(e.num) && /^ecg-a-z\/.+\/$/.test(e.href)), "6 A-Z examples with 'Cazul N': " + ex.map((e) => e.name + " " + e.num).join(" | "));
check(JSON.stringify(ex.map((e) => e.name)) === JSON.stringify([...ex.map((e) => e.name)].sort((a, b) => a.localeCompare(b, "ro"))), "examples sorted by name");
// the example's number matches the "Exersează pe acest ECG: Cazul N" on its own A-Z page
{
  const first = ex[0];
  const pg = await open("/" + first.href);
  const link = (await pg.textContent("a[href*='#case-']")).trim();
  check(link.endsWith(first.num), "example " + first.num + " matches the entry page link: " + link);
}
check((await ro.textContent("#az .btn.quiet")).startsWith("Toate cele ") && /diagnostice$/.test(await ro.textContent("#az .btn.quiet")), "all-diagnoses button");
// measurements, who, FAQ
check((await ro.getAttribute("#masuratori .btn", "href")) === "app/#drills", "measurements button -> app/#drills");
check((await ro.textContent(".who")).includes("Site-ul e doar educațional"), "education-only line");
check(!/cardiolog|electrofiziolog|scrie cazurile/i.test(await ro.textContent("main")), "nothing about the author");
const faq = await ro.$$("details");
check(faq.length === 5, "five FAQ items");
check(await ro.$eval("details:first-child", (d) => !d.open), "FAQ closed by default");
await ro.click("details:first-child summary");
check(await ro.$eval("details:first-child", (d) => d.open), "FAQ opens on click");
await ro.click("details:first-child summary");
check(await ro.$eval("details:first-child", (d) => !d.open), "FAQ closes on second click");
check((await ro.textContent(".faq")).includes("salut@ecgcompass.com"), "FAQ email filled in");
check((await ro.$$(".card, .eyebrow, .row .label, table.cases")).length === 0, "no card, eyebrow, margin label or table");

// 2. Progress: solved squares, next outline, hero continue box.
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
p.on("pageerror", (e) => errors.push("/: " + e));
await p.addInitScript(() => localStorage.setItem("ecggym.trainer.v1", JSON.stringify({ answers: [{ id: "rhythm-01", correct: true }, { id: "isch-01", correct: true }, { id: "withdrawn-99", correct: true }] })));
await p.goto(base + "/");
check(await p.isVisible("[data-continue]") && await p.isHidden("[data-first-visit]"), "returning visitor: continue box replaces first-visit buttons");
const cont = (await p.textContent("[data-continue] p")).replace(/\s+/g, " ").trim();
check(cont === "Ai rezolvat 2 din 28 de cazuri. Urmează cazul 2, din Frecvență și ritm.", "continue sentence: " + cont);
check((await p.textContent("[data-continue] .btn:not(.quiet)")) === "Continuă cu cazul 2" && (await p.getAttribute("[data-continue] .btn:not(.quiet)", "href")) === "app/#case-rhythm-02", "continue button -> next case");
check((await p.getAttribute("[data-continue] .btn.quiet", "href")) === "#cazuri" && (await p.textContent("[data-continue] .btn.quiet")) === "Toate cazurile", "all cases button");
check(await p.$eval(".topics a[data-case='isch-01']", (a) => a.classList.contains("done")), "solved case gets .done");
check(await p.$eval(".topics a[data-case='rhythm-01']", (a) => a.classList.contains("done")), "case 1 solved");
check((await p.$$eval(".nums a.done", (a) => a.length)) === 2, "only published solved cases are filled");
check((await p.$$eval(".nums a.next", (a) => a.map((x) => x.textContent))).join() === "2", "only the lowest unsolved square is .next (2)");
{
  const s = await p.$eval(".topics a[data-case='rhythm-01']", (a) => { const c = getComputedStyle(a); return [c.backgroundColor, c.color]; });
  check(s[0] === "rgb(14, 116, 144)" && s[1] === "rgb(255, 255, 255)", "solved square is filled teal with white number: " + s);
  const o = await p.$eval(".topics a.next", (a) => getComputedStyle(a).outlineStyle + " " + getComputedStyle(a).outlineWidth);
  check(o === "solid 2px", "next square has an ink outline: " + o);
}
check((await p.textContent("header [data-progress]")).includes("2"), "header count shows 2");
// all solved: no next square, first-visit buttons stay
const done = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const dp = await done.newPage();
dp.on("pageerror", (e) => errors.push("all solved: " + e));
const allIds = await ro.$$eval("a[data-case]", (a) => a.map((x) => x.dataset.case));
await dp.addInitScript((ids) => localStorage.setItem("ecggym.trainer.v1", JSON.stringify({ answers: ids.map((id) => ({ id, correct: true })) })), allIds);
await dp.goto(base + "/");
check((await dp.$$(".nums a.next")).length === 0 && (await dp.$$(".nums a.done")).length === 28, "all solved: 28 filled, no next square");
check(await dp.isVisible("[data-continue]") && await dp.isHidden("[data-first-visit]"), "all solved: continue box stays, first-visit buttons hidden");
check((await dp.textContent("[data-continue] p")).replace(/\s+/g, " ").trim() === "Ai rezolvat toate cele 28 de cazuri. Le poți relua oricând.", "all solved: sentence");
check((await dp.textContent("[data-continue] .btn:not(.quiet)")) === "Toate cazurile" && (await dp.getAttribute("[data-continue] .btn:not(.quiet)", "href")) === "#cazuri" && await dp.isHidden("[data-continue] .btn.quiet"), "all solved: one primary 'Toate cazurile' button -> #cazuri");
const doneEn = await browser.newContext({ viewport: { width: 1440, height: 900 } }).then((c) => c.newPage());
await doneEn.addInitScript((ids) => localStorage.setItem("ecggym.trainer.v1", JSON.stringify({ answers: ids.map((id) => ({ id, correct: true })) })), allIds);
await doneEn.goto(base + "/en/");
check((await doneEn.textContent("[data-continue] p")).replace(/\s+/g, " ").trim() === "You've solved all 28 cases. You can go through them again any time.", "EN all solved: sentence");
// hero lead is ink-2, topic titles open their practice list, header count number is bold
check((await p.$eval(".hero .lead", (e) => getComputedStyle(e).color)) === "rgb(61, 76, 96)", "hero lead is ink-2");
check((await ro.$$eval(".topic h3 a", (a) => a.every((x) => /^app\/#practice-[a-z0-9-]+$/.test(x.getAttribute("href"))))), "topic titles link to #practice-<module>");
check((await p.textContent("header [data-progress] b")) === "2" && Number((await p.$eval("header [data-progress] b", (e) => getComputedStyle(e).fontWeight))) >= 600, "header count number is bold");
// keyboard focus on the outlined next-case square must differ from its resting outline
{
  const rest = await p.$eval(".topics a.next", (a) => { const c = getComputedStyle(a); return c.outlineColor + " " + c.outlineWidth; });
  await p.focus("a.next");
  await p.keyboard.press("Shift+Tab");
  await p.keyboard.press("Tab");
  const foc = await p.$eval(".topics a.next", (a) => { const c = getComputedStyle(a); return [a === document.activeElement, c.outlineColor + " " + c.outlineWidth]; });
  check(foc[0] && foc[1] !== rest && foc[1] === "rgb(124, 196, 214) 3px", `focused next square shows the focus ring (${rest} -> ${foc[1]})`);
}

// 3. Broken or blocked storage: first-visit state, no error.
const bad = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const bp = await bad.newPage();
bp.on("pageerror", (e) => errors.push("bad storage: " + e));
await bp.addInitScript(() => localStorage.setItem("ecggym.trainer.v1", "{nope"));
await bp.goto(base + "/");
check(await bp.isHidden("[data-continue]") && await bp.isVisible("[data-first-visit]"), "broken storage: first-visit state");
const blocked = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const blp = await blocked.newPage();
blp.on("pageerror", (e) => errors.push("blocked storage: " + e));
await blp.addInitScript(() => { Object.defineProperty(window, "localStorage", { get() { throw new DOMException("blocked", "SecurityError"); } }); });
await blp.goto(base + "/");
check(await blp.isHidden("[data-continue]") && await blp.isVisible("[data-first-visit]"), "blocked storage: first-visit state");

// 4. English.
const en = await open("/en/");
const enH2 = await en.$$eval("main h2", (e) => e.map((x) => x.textContent.trim()));
check(["Cases", "ECG A to Z", "Measurements"].every((l) => enH2.includes(l)), "EN headings: " + enH2.join(" | "));
check((await en.getAttribute(".topics a[data-case]:text-is('12')", "href")) === "../app/?lang=en#case-isch-01", "EN link 12 -> app/?lang=en#case-isch-01");
check((await en.textContent("#cazuri .section-head p")).startsWith("28 cases in 6 topics."), "EN counts have no 'de'");
check((await en.textContent(".hero-ecg figcaption")).includes("Case 1: I, II and V1"), "EN hero caption");
const enp = await browser.newContext({ viewport: { width: 1440, height: 900 } }).then((c) => c.newPage());
await enp.addInitScript(() => localStorage.setItem("ecggym.trainer.v1", JSON.stringify({ answers: [{ id: "rhythm-01", correct: true }] })));
await enp.goto(base + "/en/");
check((await enp.textContent("[data-continue] p")).replace(/\s+/g, " ").trim() === "You've solved 1 of 28 cases. Next is case 2, from Rate and rhythm.", "EN continue sentence");

// 5. Phone: no sideways scroll.
const phone = await open("/", 390);
{ const o = await noOverflow(phone); check(o === "", "390px: no horizontal scroll " + o); }
const phoneEn = await open("/en/", 390);
check((await noOverflow(phoneEn)) === "", "390px EN: no horizontal scroll");

check(errors.length === 0, "no script errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
