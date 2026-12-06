# ECG Compass

Free ECG practice site (Romanian and English). The site lives in `website/`; see
`website/README.md` and `website/FREE-LAUNCH.md`.

`ecg-digest/issues/` is a read-only copy of the weekly issues (the digest is written elsewhere);
the build reads it for the "ECG of the week" pages.

## Cloudflare settings (Workers)

The site runs as a Cloudflare Worker with static assets (`wrangler.jsonc`, `website/worker.js`).

- Build command: `cd website && pip install jinja2 && python3 build.py`
- Deploy command: `npx wrangler deploy`
- Variable `SITE_PASSWORD` (Worker → Settings → Variables and Secrets, type Secret): while set,
  every page asks for this password (test phase). Delete it to open the site.

## Domain: ecgcompass.com

Registered at Cloudflare Registrar (2026-12-06), so the DNS zone is already in the same Cloudflare
account. `wrangler.jsonc` attaches `ecgcompass.com` and `www.ecgcompass.com` to the Worker as
custom domains: on deploy Cloudflare creates the DNS records and the HTTPS certificates itself.
`website/worker.js` sends `www` and `http://` to `https://ecgcompass.com` (same path), before the
password box. The old `ecg-compass.alexroungos.workers.dev` link and the PR preview links keep
working (`workers_dev` and `preview_urls` are on). `site.config.json` uses the domain for
canonical links, the sitemap and the contact address `salut@ecgcompass.com`, which needs
Cloudflare Email Routing (free) to reach a real inbox.

(Cloudflare Pages also works: root `website`, build `pip install jinja2 && python3 build.py`,
output `dist`; there `functions/_middleware.js` does the same lock.)
