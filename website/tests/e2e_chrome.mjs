// The shared header and footer on the site and in the trainer, and the progress script.
// Run after `python3 build.py`:  node tests/e2e_chrome.mjs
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
const navTexts = (page) => page.$$eval(".top .nav a", (a) => a.map((x) => x.textContent.trim()));
const THREE = ["Lecții", "Cazuri", "ECG de la A la Z"]; // the weekly-ECG link joins only when an issue exists

// 1. Same header links on the site and in the trainer, no icons in the nav.
const site = await open("/");
const app = await open("/app/#cases");
await app.waitForSelector(".top .nav a");
const siteNav = await navTexts(site);
check(THREE.every((x, i) => siteNav[i] === x) && siteNav.length <= 4, "site header links: " + siteNav.join(" | "));
check(JSON.stringify(await navTexts(app)) === JSON.stringify(siteNav), "trainer header links match the site");
for (const href of await app.$$eval(".top .nav a, [data-foot]", (a) => a.map((x) => x.getAttribute("href")).filter((h) => h && !h.startsWith("#") && !h.startsWith("mailto:")))) {
  const r = await app.request.get(new URL(href, base + "/app/").href);
  check(r.ok(), "trainer link resolves: " + href);
}
check((await site.$$("nav svg")).length === 0 && (await app.$$("nav svg")).length === 0, "no svg inside nav");
check((await app.getAttribute(".top .logo", "href")) === "../", "trainer logo links to the site home");
check((await app.$$(".tr-brand-suffix, .tr-nav")).length === 0, "trainer has no old brand suffix or nav");
check((await site.$$("footer.foot")).length === 1 && (await app.$$("footer.foot")).length === 1, "footer on both");
check((await site.textContent("footer.foot")).includes("înlocuiește evaluarea medicală a unui pacient"), "site footer text");
check((await app.textContent("footer.foot")).includes("înlocuiește evaluarea medicală a unui pacient") && (await app.textContent("footer.foot")).includes("PTB-XL"), "trainer footer: education line and credits");
check((await site.$$("footer.foot .logo")).length === 1 && (await app.$$("footer.foot .logo")).length === 1, "footer logo on both");

// 2. Empty storage: count hidden. With one solved case: "1 din 28 rezolvate".
check(await site.isHidden(".tools [data-progress]"), "progress hidden with empty storage");
// "gone-99" stands for a case answered earlier and later withdrawn: it must not count.
await site.evaluate(() => localStorage.setItem("ecggym.trainer.v1", JSON.stringify({ answers: [{ id: "isch-01", correct: true }, { id: "isch-01", correct: false }, { id: "x", correct: false }, { id: "gone-99", correct: true }] })));
await site.reload();
check((await site.textContent(".tools [data-progress]")).trim() === "1 din 28 rezolvate", "site shows '1 din 28 rezolvate'");
check(await site.isVisible(".tools [data-progress]"), "progress visible when solved");
await app.evaluate(() => localStorage.setItem("ecggym.trainer.v1", JSON.stringify({ answers: [{ id: "isch-01", correct: true }, { id: "gone-99", correct: true }] })));
await app.reload();
await app.waitForSelector(".top .nav a");
check((await app.textContent(".tools [data-progress]")).trim() === "1 din 28 rezolvate", "trainer shows '1 din 28 rezolvate'");
check((await app.textContent(".tr-lang")).trim() === "EN" && (await app.getAttribute(".tr-lang", "aria-label")) === "Switch to English" && (await app.getAttribute(".tr-lang", "title")) === "English", "trainer language button shows EN, full name in title/aria-label");
check((await site.textContent(".tools a.lang")).trim() === "EN", "site language link shows EN");
// Broken storage must not throw.
await site.evaluate(() => localStorage.setItem("ecggym.trainer.v1", "{not json"));
await site.reload();
check(await site.isHidden(".tools [data-progress]"), "invalid JSON leaves count hidden");

// 3. Trainer routes still render.
for (const h of ["home", "learn", "progress", "cases", "library"]) {
  await app.goto(base + "/app/#" + h);
  await app.reload();
  await app.waitForSelector(".tr-main h1, .tr-main h2");
}
check(true, "trainer routes render");

// 4. Phone: nav hidden, menu button opens the panel, Escape closes it.
const phone = await open("/", 390);
check(await phone.isHidden(".top .nav"), "390px: nav hidden");
check(await phone.isVisible(".menu-btn"), "390px: menu button visible");
check(await phone.isHidden(".menu-panel"), "390px: panel closed");
await phone.click(".menu-btn");
check((await phone.getAttribute(".menu-btn", "aria-expanded")) === "true", "aria-expanded true");
const panel = await phone.locator(".menu-panel a:visible").allInnerTexts();
check(THREE.every((t) => panel.includes(t)), "panel has the links: " + panel.join(" | "));
await phone.keyboard.press("Escape");
check(await phone.isHidden(".menu-panel"), "Escape closes the panel");
check(await phone.evaluate(() => document.activeElement === document.querySelector(".menu-btn")), "focus returns to the button");
check((await noOverflow(phone)) === "", "390px: no horizontal scroll");
const phoneApp = await open("/app/#cases", 390);
await phoneApp.waitForSelector(".menu-panel a", { state: "attached" });
await phoneApp.click(".menu-btn");
check((await phoneApp.locator(".menu-panel a:visible").count()) >= 3, "trainer menu opens at 390px");
await phoneApp.keyboard.press("Escape");
check(await phoneApp.isHidden(".menu-panel"), "trainer menu closes with Escape");

// 4b. Trainer phone menu: language button, closes after a link tap.
await phoneApp.click(".menu-btn");
await phoneApp.click(".menu-panel .menu-lang");
check((await phoneApp.getAttribute(".top .logo", "href")) === "../en/", "390px trainer panel switches to English");
check(await phoneApp.isHidden(".menu-panel"), "panel closed after language switch");
await phoneApp.click(".menu-btn");
check((await phoneApp.locator(".menu-panel a:visible").first().innerText()).trim() === "Lessons", "panel links in English");
await phoneApp.click(".menu-panel a:visible >> nth=1");
check(await phoneApp.isHidden(".menu-panel"), "panel closes after a link tap");
check((await phoneApp.getAttribute(".menu-btn", "aria-expanded")) === "false", "aria-expanded false after a link tap");

// 4c. Footer credits.
for (const path of ["/", "/en/"]) {
  const pg = await open(path);
  check((await pg.textContent("footer.foot")).includes("PTB-XL"), path + " footer credits PTB-XL");
}

// 5. English.
const en = await open("/en/");
check((await navTexts(en)).includes("ECG A to Z"), "EN header shows 'ECG A to Z'");
check((await en.getAttribute(".tools a[hreflang]", "href")) === "../", "EN language link goes to the Romanian home");

await app.goto(base + "/app/#cases");
await app.click(".tr-lang");
check((await app.getAttribute(".top .logo", "href")) === "../en/", "trainer logo follows the language: ../en/");
check((await navTexts(app)).includes("ECG A to Z") && (await app.textContent(".tools [data-progress]")).trim() === "1 of 28 solved", "trainer header in English");

// A to Z index: the filter hides non-matching rows and empty letter groups (accents ignored); rows carry "Cazul N".
const azp = await open("/ecg-a-z/");
check((await azp.$$(".az-list li span")).length > 20, "A to Z rows show Cazul N");
await azp.fill("#az-q", "fibrilatie");
const azShown = await azp.$$eval(".az-list li:not([hidden]) a", (a) => a.map((x) => x.textContent));
check(azShown.length >= 2 && azShown.every((x) => x.includes("Fibrilație")) && (await azp.$$(".az-group:not([hidden])")).length === 1, "A to Z filter keeps only matching rows and their letter");
await azp.fill("#az-q", "zzzz");
check(await azp.isVisible(".az-none"), "A to Z filter shows the empty message");

// 6. Search: typing finds diagnoses without diacritics, never cases; ?q= prefills; header link on site and trainer.
const srch = await open("/cauta/");
await srch.fill("#search-q", "fibrilatie");
await srch.waitForSelector("#search-results li");
const found = await srch.$$eval("#search-results li a", (a) => a.map((x) => x.textContent.trim()));
check(found.includes("Fibrilație atrială"), "search 'fibrilatie' lists Fibrilație atrială");
check((await srch.textContent("#search-results h2")).trim() === "Diagnostice", "results grouped under 'Diagnostice'");
await srch.fill("#search-q", "isch-01");
check((await srch.textContent("#search-results")).includes("Nu am găsit nimic pentru „isch-01”"), "empty state names the query");
const pre = await open("/cauta/?q=stemi");
await pre.waitForSelector("#search-results li");
check((await pre.inputValue("#search-q")) === "stemi", "?q= prefills the input");
check((await site.getAttribute(".tools a[href$='cauta/']", "href")) === "cauta/", "site header has Caută");
await app.goto(base + "/app/#cases");
await app.waitForSelector(".top .nav a");
const trSearch = (await app.textContent(".tools .tr-search")).trim() + " " + (await app.getAttribute(".tools .tr-search", "href"));
check(trSearch === "Search diagnoses ../en/search/" || trSearch === "Caută un diagnostic ../cauta/", "trainer header has the search link: " + trSearch);
check((await site.textContent(".tools a.search")).trim() === "Caută un diagnostic", "site search link reads like an input: Caută un diagnostic");
const ph = await open("/cauta/", 390);
check(await ph.isVisible(".tools a.search") && await ph.isVisible(".menu-btn") && await ph.isHidden(".tools a.search span"), "390px: icon-only search link beside Meniu");
check((await ph.getAttribute(".tools a.search", "aria-label")) === "Caută un diagnostic", "390px: icon-only search link keeps its name");
const wide = await open("/", 1100);
check(await wide.isVisible(".tools a.search span"), "1100px: search shows its text");
const mid = await open("/", 900);
check(await mid.isHidden(".tools a.search span") && await mid.isVisible(".tools a.search"), "900px: search is icon-only");
check(await site.isVisible(".tools .lang"), "language button visible on desktop");
check(await phone.isHidden(".tools .lang"), "language button leaves the bar on phones (it is in the menu)");

// The bar stays on one line from 821px up, also once the weekly-ECG link joins (4 links)
// and in the trainer, with the solved count showing.
for (const url of ["/", "/en/", "/app/#cases"]) for (const w of [821, 900, 1024, 1081, 1100, 1280]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 } });
  const p = await ctx.newPage();
  await p.addInitScript(() => localStorage.setItem("ecggym.trainer.v1", JSON.stringify({ answers: [{ id: "rhythm-01", correct: true }] })));
  await p.goto(base + url);
  await p.waitForSelector(".top .nav a");
  const r = await p.evaluate(() => {
    const nav = document.querySelector(".top .nav");
    if (nav.children.length < 4) { const a = nav.lastElementChild.cloneNode(true); a.removeAttribute("aria-current"); a.textContent = document.documentElement.lang === "en" ? "ECG of the week" : "ECG-ul săptămânii"; nav.append(a); }
    const lines = (el) => { const g = document.createRange(); g.selectNodeContents(el); return new Set([...g.getClientRects()].filter((x) => x.width > 1).map((x) => Math.round(x.top))).size; };
    const bar = document.querySelector(".top .wrap");
    const items = [...document.querySelectorAll(".top .nav a, .top .count")].filter((a) => a.offsetParent);
    return { over: bar.scrollWidth > bar.clientWidth, wrapped: items.filter((a) => lines(a) > 1).length, logo: document.querySelector(".top .logo").offsetHeight };
  });
  check(!r.over && r.wrapped === 0 && r.logo < 32, `${url} at ${w}px: header on one line with 4 links`);
  await ctx.close();
}

check(errors.length === 0, "no script errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
