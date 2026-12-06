// The free home page: rows, case table, continue row, no cards/eyebrows/hero, no sideways scroll.
// Run after `python3 build.py`:  node tests/e2e_home.mjs
import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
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
const labels = (page) => page.$$eval("main .row .label", (els) => els.map((e) => e.childNodes[0].textContent.trim()));

// 1. Romanian home, empty storage.
const ro = await open("/");
check((await ro.$$("h1")).length === 1, "exactly one h1");
const got = await labels(ro);
const want = ["Citește un ECG pas cu pas", "Cazuri", "ECG de la A la Z", "Măsurători"];
check(JSON.stringify(got.filter((l) => l !== "Continuă" && l !== "ECG-ul săptămânii")) === JSON.stringify(want), "row labels in order: " + got.join(" | "));
if (got.includes("ECG-ul săptămânii")) check(got.indexOf("ECG-ul săptămânii") === got.length - 2, "weekly row comes before Măsurători");
const nums = await ro.$$eval("table.cases a[data-case]", (a) => a.map((x) => x.textContent.trim()));
check(nums.length === 28 && nums.every((t, i) => t === String(i + 1)), "case table has 28 links numbered 1..28");
check((await ro.getAttribute("table.cases a[data-case]:text-is('12')", "href")) === "app/#case-isch-01", "link 12 -> app/#case-isch-01");
check((await ro.$$eval("table.cases a[data-case]", (a) => a.every((x) => x.dataset.num === x.textContent.trim()))), "every case link carries data-num");
check(await ro.isHidden("[data-continue]"), "continue row hidden with empty storage");
check((await ro.$$("ol.steps li a")).length === 8, "eight lesson steps");
check((await ro.$$eval("ol.steps li a, .row a[href*='#lesson-']", (a) => a.every((x) => /app\/#lesson-/.test(x.getAttribute("href"))))), "lesson links go to app/#lesson-<id>");
check((await ro.$$(".card, .eyebrow, .hero")).length === 0, "no card, eyebrow or hero element");
check((await ro.$$eval(".az a", (a) => a.length)) >= 3, "A-Z letters shown");

// 2. Progress: solved case ticks, continue row names the next one.
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const p = await ctx.newPage();
p.on("pageerror", (e) => errors.push("/: " + e));
await p.addInitScript(() => localStorage.setItem("ecggym.trainer.v1", JSON.stringify({ answers: [{ id: "isch-01", correct: true }] })));
await p.goto(base + "/");
check(await p.isVisible("[data-continue]"), "continue row visible with progress");
const cont = (await p.textContent("[data-continue]")).replace(/\s+/g, " ").trim();
check(/Ai rezolvat 1 din 28 de cazuri\. Următorul este .*1\./.test(cont), "continue sentence: " + cont);
check(await p.$eval("table.cases a[data-case='isch-01']", (a) => a.classList.contains("done")), "solved case gets .done");

// 3. Broken storage: no progress, no error.
const bad = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const bp = await bad.newPage();
bp.on("pageerror", (e) => errors.push("bad storage: " + e));
await bp.addInitScript(() => localStorage.setItem("ecggym.trainer.v1", "{nope"));
await bp.goto(base + "/");
check(await bp.isHidden("[data-continue]"), "continue hidden with broken storage");

// 4. English.
const en = await open("/en/");
const enLabels = await labels(en);
check(enLabels.includes("Read an ECG step by step") && enLabels.includes("Cases") && enLabels.includes("ECG A to Z") && enLabels.includes("Measurements"), "EN labels: " + enLabels.join(" | "));
check((await en.getAttribute("table.cases a[data-case]:text-is('12')", "href")) === "../app/?lang=en#case-isch-01", "EN link 12 -> app/?lang=en#case-isch-01");
check((await en.textContent("[data-continue]")).includes("You've solved"), "EN continue sentence present");

// 5. Phone: no sideways scroll.
const phone = await open("/", 390);
check(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "390px: no horizontal scroll");
const phoneEn = await open("/en/", 390);
check(await phoneEn.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "390px EN: no horizontal scroll");

check(errors.length === 0, "no script errors" + (errors.length ? ": " + errors.join(" | ") : ""));
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
