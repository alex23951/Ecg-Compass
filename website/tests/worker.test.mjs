import { test } from "node:test";
import assert from "node:assert/strict";
import worker, { canonicalRedirect } from "../worker.js";

const env = (extra = {}) => ({
  ASSETS: { fetch: async () => new Response("page", { status: 200 }) },
  ...extra,
});
const basic = (p) => "Basic " + btoa(`any:${p}`);

test("www goes to the bare domain, same path and query, before the password box", async () => {
  const r = await worker.fetch(
    new Request("https://www.ecgcompass.com/en/ecg-a-z/?q=wpw"),
    env({ SITE_PASSWORD: "s3cret" }));
  assert.equal(r.status, 301);
  assert.equal(r.headers.get("Location"), "https://ecgcompass.com/en/ecg-a-z/?q=wpw");
});

test("http goes to https", () => {
  const r = canonicalRedirect(new Request("http://ecgcompass.com/app/"));
  assert.equal(r.status, 301);
  assert.equal(r.headers.get("Location"), "https://ecgcompass.com/app/");
  const w = canonicalRedirect(new Request("http://www.ecgcompass.com/"));
  assert.equal(w.headers.get("Location"), "https://ecgcompass.com/");
});

test("bare https domain, workers.dev and local dev are served as they are", () => {
  assert.equal(canonicalRedirect(new Request("https://ecgcompass.com/")), null);
  assert.equal(canonicalRedirect(new Request("https://ecg-compass.alexroungos.workers.dev/")), null);
  assert.equal(canonicalRedirect(new Request("http://localhost:8787/")), null);
});

test("the bare domain still asks for the test password", async () => {
  const e = env({ SITE_PASSWORD: "s3cret" });
  const locked = await worker.fetch(new Request("https://ecgcompass.com/"), e);
  assert.equal(locked.status, 401);
  const open = await worker.fetch(
    new Request("https://ecgcompass.com/", { headers: { Authorization: basic("s3cret") } }), e);
  assert.equal(open.status, 200);
  assert.equal(open.headers.get("X-Robots-Tag"), "noindex");
});
