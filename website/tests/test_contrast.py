"""WCAG contrast check for the colour tokens in static/css/base.css."""
import re
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent / "static" / "css" / "base.css"


def _lum(hex_):
    h = hex_.lstrip("#")
    if len(h) == 3:
        h = "".join(c * 2 for c in h)
    chan = []
    for i in (0, 2, 4):
        v = int(h[i:i + 2], 16) / 255
        chan.append(v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4)
    return 0.2126 * chan[0] + 0.7152 * chan[1] + 0.0722 * chan[2]


def contrast(hex1, hex2):
    a, b = sorted((_lum(hex1), _lum(hex2)), reverse=True)
    return (a + 0.05) / (b + 0.05)


def root_vars():
    css = BASE.read_text()
    root = re.search(r":root\s*\{(.*?)\}", css, re.S).group(1)
    return dict(re.findall(r"--([\w-]+)\s*:\s*(#[0-9a-fA-F]{3,6})\b", root))


def test_text_pairs_meet_aa():
    v = root_vars()
    pairs = [("ink-2", "#fff"), ("muted", "#fff"), ("muted", "panel"), ("ink", "paper"), ("teal-text", "#fff"),
             ("teal-text", "teal-soft"), ("#fff", "teal"), ("#fff", "teal-hover"), ("ink", "teal-soft"),
             ("ok", "ok-soft"), ("bad", "bad-soft"), ("ann", "#fff")]
    for fg, bg in pairs:
        f = fg if fg.startswith("#") else v[fg]
        b = bg if bg.startswith("#") else v[bg]
        assert contrast(f, b) >= 4.5, f"{fg} {f} on {bg} {b}: {contrast(f, b):.2f}"


def test_contrast_helper():
    assert round(contrast("#000000", "#ffffff"), 1) == 21.0
