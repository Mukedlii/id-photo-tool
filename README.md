# PhotoSpec — passport, visa & ID photo maker (MVP)

A pay-per-use web tool: a visitor uploads a phone portrait and gets a document
photo that follows the official size/proportion rules for their document —
framed automatically by on-device face detection, checked on screen
(head size, eye level, head width where specified, background evenness,
resolution, DV file size), exported as an exact-size digital file plus
4×6″ and A4 print sheets.

**Everything runs client-side.** Photos never leave the visitor's device.
MediaPipe (BlazeFace + selfie segmentation) is vendored under `vendor/`
(self-hosted, no CDN dependency, no API keys, $0 running cost).

## Why this product (evidence, Dec 2026)
- Snap2Pass (same niche): **$5,161–5,727 revenue in the last 30 days,
  Stripe-verified via TrustMRR**, ~$200K all-time, steady $4.7–8.2K/mo band.
- Passport Photo Ready: **$2,162/mo on a DR 1 site** (TrustMRR pull,
  DirectoryGems) — small players demonstrably enter this niche.
- Demand is permanent bureaucracy (passports, visas, DV lottery), not hype.
- Distribution: one SEO page per document type (this build ships 7 + home),
  the pattern Snap2Pass scaled to ~166 pages.

## Monetisation
- Free: full checking + watermarked half-size preview.
- **$4.95 one-time** (no subscription): full-resolution digital file +
  print sheets, unlimited re-exports on that device.
- Checkout: **Polar** (Merchant of Record; Hungary is on Polar's official
  supported-payout list; individuals sell via Stripe Connect Express;
  fee 5% + $0.50; payout minimum $10).

## Structure
- `app/` — source: `specs.json` (all document specs + copy), `app.js`,
  `geometry.js` (pure math, Node-tested), `style.css`, `config.js`.
- `tools/build.py` — generates `site/` (one page per spec + llms.txt,
  llms-full.txt, sitemap.xml, robots.txt with AI crawlers allowed).
- `tools/test_geometry.js` — `node tools/test_geometry.js` (33 checks).
- `site/` — deployable static output. Rebuild: `python3 tools/build.py`
  (set `PHOTOSPEC_DOMAIN` env to the real domain before the final build).

## Launch checklist (remaining steps)
1. **Owner (one step):** register at polar.sh as an individual (Hungary,
   Stripe Connect Express onboarding, ~5 min), create product
   "PhotoSpec — full export", one-time price **$4.95**, set its checkout
   success/return URL to `https://<domain>/us-passport-photo/?paid=1`.
2. Paste the Polar checkout link into `app/config.js` → `checkoutUrl`,
   rebuild.
3. Create GitHub repo `Mukedlii/id-photo-tool`, push this folder, import
   into Vercel (Lovi team, same as the transcript tool), set the domain,
   rebuild with `PHOTOSPEC_DOMAIN` set, redeploy.
4. **Browser verification pass (important):** open the live page, upload a
   real portrait, confirm (a) face detection fires and auto-crop lands in
   the green, (b) "Make background white" keeps the PERSON and whites the
   background — the selfie-segmenter category polarity (0 = background)
   is implemented from the model card but was not browser-verified; if the
   composite is inverted, flip the `mask[i] > 0` test in `app/app.js`
   (`makeWhiteBg`), (c) paid exports download at exact pixel sizes
   (test with `?demo=1` in the URL, which unlocks exports locally).
5. Submit sitemap in Google Search Console; announce in r/passports /
   r/visas / DV-lottery communities with the free checker (no spam —
   answer real photo-rejection threads).

## Honesty rules baked into the product
- Checks are labelled estimates; no acceptance guarantee is claimed anywhere.
- Canada page states the commercial-photographer rule for actual passports.
- No fake reviews, no government affiliation implied.
