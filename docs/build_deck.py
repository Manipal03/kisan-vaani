"""Turn docs/DECK.md into docs/Kisan-Vaani-Pitch-Deck.pdf (one slide per page, real selectable text).

Needs: pip install markdown pypdf   and Microsoft Edge or Google Chrome (headless print to PDF).
Run:   python docs/build_deck.py
The judges read only the text of the PDF, so everything is real text, no images.
"""
import re
import subprocess
import sys
from pathlib import Path

import markdown
from pypdf import PdfReader

DOCS = Path(__file__).parent
SRC = DOCS / "DECK.md"
HTML = DOCS / "_deck.html"
PDF = DOCS / "Kisan-Vaani-Pitch-Deck.pdf"

BROWSERS = [
    r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
    r"C:\Program Files\Google\Chrome\Application\chrome.exe",
    "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
]

CSS = """
@page { size: 13.333in 7.5in; margin: 0; }
* { box-sizing: border-box; }
body { margin: 0; font-family: 'Segoe UI', 'Noto Sans', Arial, sans-serif; color: #0f172a; }
.slide { width: 13.333in; height: 7.5in; padding: 0.45in 0.7in 0.4in; overflow: hidden; page-break-after: always; position: relative;
         background: linear-gradient(180deg, #f1faee 0%, #fffdf3 100%); }
.slide::before { content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 0.18in; background: #15803d; }
.slide h1 { font-size: 46pt; margin: 1.1in 0 0.1in; color: #14532d; line-height: 1.05; }
.slide h2 { font-size: 25pt; margin: 0 0 0.12in; color: #14532d; border-bottom: 3px solid #86efac; padding-bottom: 0.06in; }
.slide.title h2 { font-size: 24pt; border: 0; color: #166534; }
.slide p { margin: 0.06in 0; line-height: 1.32; }
.slide ul, .slide ol { margin: 0.05in 0; padding-left: 0.28in; }
.slide li { margin: 0.045in 0; line-height: 1.28; }
.slide strong { color: #14532d; }
.slide code { background: #e2e8f0; border-radius: 4px; padding: 0 4px; font-family: Consolas, monospace; font-size: 0.92em; }
.slide a { color: #1d4ed8; text-decoration: none; }
.foot { position: absolute; right: 0.5in; bottom: 0.18in; font-size: 9pt; color: #64748b; }
"""


def size_for(n: int) -> float:
    return 16.5 if n < 900 else 15 if n < 1300 else 13.8 if n < 1700 else 12.6 if n < 2100 else 11.6 if n < 2500 else 10.6


def main() -> int:
    raw = SRC.read_text(encoding="utf-8").replace("\r\n", "\n")
    parts = [p.strip() for p in re.split(r"\n---\n", raw) if p.strip()]
    slides = []
    for i, part in enumerate(parts):
        html = markdown.markdown(part, extensions=["tables", "sane_lists"])
        pt = size_for(len(part))
        cls = "slide title" if i == 0 else "slide"
        slides.append(f'<section class="{cls}" style="font-size:{pt}pt">{html}<div class="foot">Kisan Vaani · {i + 1}/{len(parts)}</div></section>')
    HTML.write_text(f"<!doctype html><html><head><meta charset='utf-8'><title>Kisan Vaani pitch deck</title><style>{CSS}</style></head><body>{''.join(slides)}</body></html>", encoding="utf-8")

    browser = next((b for b in BROWSERS if Path(b).exists()), None)
    if not browser:
        print("No Edge/Chrome found. Open docs/_deck.html in a browser and print to PDF (landscape, no margins).")
        return 1
    subprocess.run([browser, "--headless=new", "--disable-gpu", "--no-pdf-header-footer", f"--print-to-pdf={PDF}", HTML.resolve().as_uri()],
                   check=True, timeout=120, capture_output=True)
    reader = PdfReader(str(PDF))
    pages = len(reader.pages)
    print(f"slides in DECK.md: {len(parts)}   pages in PDF: {pages}   size: {PDF.stat().st_size / 1024:.0f} KB")
    # every slide must fit on exactly one page: check the last words of each slide appear on its own page
    ok = pages == len(parts)
    for i, part in enumerate(parts):
        if i >= pages:
            break
        tail = re.sub(r"[`*#_\[\]]", "", part.strip().splitlines()[-1])[-25:].strip()
        text = " ".join((reader.pages[i].extract_text() or "").split())
        if tail and tail.replace("  ", " ") not in text:
            print(f"  slide {i + 1}: end of text not found on its page (probably cut off or merged)")
            ok = False
    HTML.unlink(missing_ok=True)
    print("OK: one slide per page, all text present" if ok else "CHECK: some slides overflow, shorten them")
    return 0 if ok else 2


if __name__ == "__main__":
    sys.exit(main())
