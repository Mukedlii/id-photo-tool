#!/usr/bin/env python3
"""PhotoSpec static site builder: one tool page per document spec + SEO/AI files."""
import json, os, shutil, sys, html

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
APP = os.path.join(ROOT, "app")
SITE = os.path.join(ROOT, "site")
DOMAIN = os.environ.get("PHOTOSPEC_DOMAIN", "https://photospec.example")  # set real domain at deploy

with open(os.path.join(APP, "specs.json"), encoding="utf-8") as f:
    data = json.load(f)
SPECS = data["specs"]
PRICE = "$4.95"

def esc(s):
    return html.escape(s, quote=True)

def page_for(spec, is_root=False):
    with open(os.path.join(ROOT, "tools", "template.html"), encoding="utf-8") as f:
        t = f.read()
    path = "/" if is_root else f"/{spec['slug']}/"
    canonical = DOMAIN + path
    title = f"{spec['name']} Maker & Checker — {spec['short']} | PhotoSpec"
    desc = (f"Make a {spec['name']} ({spec['short']}) from a phone photo. Automatic face framing, "
            f"head-size and eye-level checks against the official rules, print-ready sheet. Free preview.")
    facts = "".join(f"<li>{esc(x)}</li>" for x in spec["facts"])
    faq_html = "".join(
        f"<details><summary>{esc(q)}</summary><p>{esc(a)}</p></details>" for q, a in spec["faq"])
    links = " ".join(
        f'<a href="/{s["slug"]}/">{esc(s["name"])}</a>' for s in SPECS if s["id"] != spec["id"])
    jsonld = {
        "@context": "https://schema.org",
        "@graph": [
            {"@type": "WebApplication", "name": f"PhotoSpec — {spec['name']} Maker",
             "applicationCategory": "UtilitiesApplication", "operatingSystem": "Any (browser)",
             "offers": {"@type": "Offer", "price": "4.95", "priceCurrency": "USD"},
             "url": canonical},
            {"@type": "FAQPage", "mainEntity": [
                {"@type": "Question", "name": q, "acceptedAnswer": {"@type": "Answer", "text": a}}
                for q, a in spec["faq"]]},
            {"@type": "HowTo", "name": f"How to make a {spec['name']} at home",
             "step": [
                 {"@type": "HowToStep", "text": "Take a portrait photo in daylight against a plain light wall."},
                 {"@type": "HowToStep", "text": "Upload it to PhotoSpec; the face is detected and framed to the official proportions."},
                 {"@type": "HowToStep", "text": "Check the compliance measurements and adjust the frame if needed."},
                 {"@type": "HowToStep", "text": "Export the exact-size digital file or a print sheet."}]},
        ],
    }
    out_size = f"{spec['outW']} × {spec['outH']} px"
    repl = {
        "{{TITLE}}": esc(title), "{{DESC}}": esc(desc), "{{CANONICAL}}": canonical,
        "{{SPEC_ID}}": spec["id"], "{{SPECS_JSON}}": json.dumps(SPECS),
        "{{H1}}": esc(f"{spec['name']} maker & checker"),
        "{{SUB}}": esc(f"Turn a phone photo into a {spec['name']} ({spec['short']}) that follows the "
                       f"published {spec['authority']} rules — framed automatically, measured on screen, "
                       f"exported at exact size with a print sheet."),
        "{{SPEC_NAME}}": esc(spec["name"]), "{{AUTHORITY}}": esc(spec["authority"]),
        "{{FACTS_LIS}}": facts, "{{FAQ_HTML}}": faq_html, "{{JSONLD}}": json.dumps(jsonld),
        "{{SPEC_LINKS}}": links, "{{PRICE}}": PRICE, "{{OUT_SIZE}}": out_size,
    }
    for k, v in repl.items():
        t = t.replace(k, v)
    return t

def main():
    if os.path.exists(SITE):
        shutil.rmtree(SITE)
    os.makedirs(SITE)
    # static assets
    for name in ("app.js", "geometry.js", "style.css", "config.js"):
        shutil.copy(os.path.join(APP, name), os.path.join(SITE, name))
    shutil.copytree(os.path.join(ROOT, "vendor"), os.path.join(SITE, "vendor"))
    # pages
    urls = []
    for spec in SPECS:
        d = os.path.join(SITE, spec["slug"])
        os.makedirs(d)
        with open(os.path.join(d, "index.html"), "w", encoding="utf-8") as f:
            f.write(page_for(spec))
        urls.append(f"{DOMAIN}/{spec['slug']}/")
    root_spec = SPECS[0]
    with open(os.path.join(SITE, "index.html"), "w", encoding="utf-8") as f:
        f.write(page_for(root_spec, is_root=True))
    urls.insert(0, DOMAIN + "/")
    # sitemap
    sm = ['<?xml version="1.0" encoding="UTF-8"?>',
          '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    sm += [f"<url><loc>{u}</loc></url>" for u in urls]
    sm.append("</urlset>")
    with open(os.path.join(SITE, "sitemap.xml"), "w") as f:
        f.write("\n".join(sm))
    # robots: allow search + AI crawlers explicitly (AI discoverability)
    robots = ["User-agent: *", "Allow: /", "",
              "User-agent: GPTBot", "Allow: /", "",
              "User-agent: OAI-SearchBot", "Allow: /", "",
              "User-agent: ChatGPT-User", "Allow: /", "",
              "User-agent: ClaudeBot", "Allow: /", "",
              "User-agent: PerplexityBot", "Allow: /", "",
              "User-agent: Google-Extended", "Allow: /", "",
              f"Sitemap: {DOMAIN}/sitemap.xml", ""]
    with open(os.path.join(SITE, "robots.txt"), "w") as f:
        f.write("\n".join(robots))
    # llms.txt — machine-readable product description
    lines = ["# PhotoSpec — passport, visa & ID photo maker", "",
             "PhotoSpec turns a phone portrait into a document photo that follows the official "
             "size and proportion rules for a chosen document. Face detection, framing, compliance "
             "checks (head size, eye level, head width where specified, background evenness, output "
             "resolution and file size) and exports all run locally in the browser; photos are never uploaded.", "",
             "## Tools (one per document type)"]
    for s in SPECS:
        lines.append(f"- {s['name']} ({s['short']}): {DOMAIN}/{s['slug']}/ — head "
                     f"{int(s['headMin']*100)}–{int(s['headMax']*100)}% of frame height, output {s['outW']}×{s['outH']} px"
                     + (f", max file {s['maxFileKB']} KB" if s.get("maxFileKB") else ""))
    lines += ["", "## Pricing",
              f"Free: full checking + watermarked preview. One-time {PRICE}: full-resolution digital file at the "
              "exact official size, 4x6 inch print sheet with cut guides, A4 print sheet. No subscription.",
              "", "## Honesty note",
              "Measurements are estimates from automatic face detection. PhotoSpec is not affiliated with any "
              "government; final acceptance is decided by the issuing authority.", ""]
    with open(os.path.join(SITE, "llms.txt"), "w") as f:
        f.write("\n".join(lines))
    with open(os.path.join(SITE, "llms-full.txt"), "w") as f:
        f.write("\n".join(lines) + "\n\n## Full specifications\n" +
                json.dumps(SPECS, indent=1, ensure_ascii=False))
    print(f"Built {len(urls)} pages into {SITE}")

if __name__ == "__main__":
    main()
