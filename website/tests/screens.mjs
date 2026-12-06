// Screenshots at 390 and 1440 px. Usage:
//   node tests/screens.mjs [--base dist] [--out /mnt/project-files/redesign/screens/] [--legacy]
// --legacy is for a build of the old design: it waits a fixed time instead of for the new markup
// and maps #cases to #practice.
import http from "node:http";
import { readFile, readdir, mkdir } from "node:fs/promises";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");

const arg = (n, d) => { const i = process.argv.indexOf("--" + n); return i > 0 ? process.argv[i + 1] : d; };
const DIST = resolve(arg("base", fileURLToPath(new URL("../dist/", import.meta.url))));
const OUT = arg("out", "/mnt/project-files/redesign/screens/").replace(/\/?$/, "/");
await mkdir(OUT, { recursive: true });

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

// one case solved, one missed, one lesson done: enough for #progress to show something
const SOME = { answers: [{ id: "isch-01", correct: true }, { id: "isch-02", correct: false }], lessons: { "basics-start": { done: true } } };
const azSlug = (await readdir(join(DIST, "ecg-a-z"))).includes("stemi-inferior-acut") ? "stemi-inferior-acut" : null;
const issue = await readdir(join(DIST, "ecg-saptamanii")).then((l) => l.find((x) => /^\d/.test(x))).catch(() => null);

const shots = [
  ["home", "/"], ["home-en", "/en/"], ["az", "/ecg-a-z/"],
  ...(azSlug ? [["az-entry", `/ecg-a-z/${azSlug}/`]] : []),
  ["search", "/cauta/?q=stemi", "#search-results li"],
  ...(issue ? [["digest-issue", `/ecg-saptamanii/${issue}/`]] : []),
  ["app-cases", "/app/#cases", "main .topics"],
  ["case-isch-01-before", "/app/#case-isch-01", "main h1"],
  ["case-isch-01-after", "/app/#case-isch-01", "main h1", async (p) => { await p.click('main .answer:has-text("STEMI inferior acut")'); await p.waitForTimeout(400); }],
  ["learn", "/app/#learn", "main ol.lessons"],
  ["lesson", "/app/#lesson-basics-start", "main h1"],
  ["drills", "/app/#drills", "main h1"],
  ["progress", "/app/#progress", "main h1"],
  ["progress-some", "/app/#progress", "main h1", null, SOME],
  ["404", "/404.html"],
];

const legacy = process.argv.includes("--legacy");
const browser = await chromium.launch();
for (const width of [390, 1440]) {
  for (const [name, url, wait, act, store] of shots) {
    const ctx = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    if (store) await page.addInitScript((s) => localStorage.setItem("ecggym.trainer.v1", s), JSON.stringify(store));
    try {
      await page.goto(base + (legacy ? url.replace("#cases", "#practice") : url));
      if (legacy) await page.waitForTimeout(1500);
      else if (wait) await page.waitForSelector(wait, { timeout: 4000 });
      if (act) await act(page);
      await page.evaluate(() => document.fonts.ready);
      await page.waitForTimeout(250);
      await page.screenshot({ path: `${OUT}${name}-${width}.png`, fullPage: true });
      console.log("wrote", `${name}-${width}.png`);
    } catch (e) { console.log("SKIP ", `${name}-${width}`, String(e).split("\n")[0]); }
    await ctx.close();
  }
}
await browser.close();
server.close();
