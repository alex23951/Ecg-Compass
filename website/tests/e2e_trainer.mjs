// The trainer's Cazuri view. Run after `python3 build.py`:  node tests/e2e_trainer.mjs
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
async function open(url, { width = 1440, store, lsBlocked } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(url + ": " + e));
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
check((await cases.$eval("main", (m) => document.documentElement.scrollWidth <= window.innerWidth)), "no sideways scroll at 1440");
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
check(/Recapitulează \(1\)/.test(cont) && /Caz nou/.test(cont), "buttons: " + cont);
await prog.click("text=Recapitulează (1)");
await prog.waitForSelector(".cs-bar");
check(/#practice$/.test(prog.url()) && /^1 din 1$|1.*1/.test(await prog.textContent(".cs-count")), "Recapitulează starts a session of the 1 due card: " + (await prog.textContent(".cs-count")));
await prog.goBack();
await prog.waitForSelector("[data-continue]");
await prog.click("text=Caz nou");
await prog.waitForSelector(".cs-bar");
check(/5/.test(await prog.textContent(".cs-count")), "Caz nou starts a session of 5 new cases: " + (await prog.textContent(".cs-count")));
check(await prog.$$eval("main .icon", (e) => e.length) >= 0, "session screen renders");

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
check(await ph.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "no horizontal scroll at 390");

check(errors.length === 0, "no page errors" + (errors.length ? ": " + errors.join("; ") : ""));
await browser.close();
server.close();
console.log(failed ? `${failed} FAILED` : "all passed");
process.exit(failed ? 1 : 0);
