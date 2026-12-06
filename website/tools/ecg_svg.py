"""Draw a real 12-lead tracing from the app's signal files as an SVG.

25 mm/s, 10 mm/mV. Layout: 4 columns x 3 rows of 2.5 s each, plus a 10 s DII strip.
Signal files: app/data/signals/<ecg_id>.json, int16 microvolts as base64, -32768 = gap.
"""
import base64
import json
import struct
from pathlib import Path

SIGNALS = Path(__file__).resolve().parent.parent / "app" / "data" / "signals"
LEADS = [["I", "II", "III"], ["aVR", "aVL", "aVF"], ["V1", "V2", "V3"], ["V4", "V5", "V6"]]
LIMB_RO = {"I": "DI", "II": "DII", "III": "DIII"}
PAPER, MINOR, MAJOR = "#fbeeeb", "#f6d8d3", "#e9aba3"
TRACE, LABEL, STROKE = "#1a1a1a", "#6d6d6d", 1.2
SANS = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif"
SEG, LEFT, ROW_H = 2.5, 10, 26  # seconds per column, mm of left margin, mm per row


def load(ecg_id):
    doc = json.loads((SIGNALS / f"{ecg_id}.json").read_text(encoding="utf-8"))
    leads = {}
    for name, b in zip(doc["leads"], doc["data"]):
        raw = base64.b64decode(b)
        vals = struct.unpack("<%dh" % (len(raw) // 2), raw)
        leads[name] = [None if v == -32768 else v / 1000.0 for v in vals]
    return doc["fs"], leads


def trace(sig, fs, t0, t1, x0, y0, px_mm, step=4):
    """One path; a gap in the recording starts a new sub-path."""
    out, pen_up = [], True
    for k in range(int(t0 * fs), min(int(t1 * fs), len(sig)), step):
        v = sig[k]
        if v is None:
            pen_up = True
            continue
        x = x0 + (k / fs - t0) * 25 * px_mm
        y = y0 - v * 10 * px_mm
        out.append(f"{'M' if pen_up else 'L'}{x:.1f},{y:.1f}")
        pen_up = False
    return "".join(out)


def grid(w, h, px_mm):
    def lines(every, colour, width):
        d = [f"M{x * px_mm * every:.2f},0V{h:.2f}" for x in range(int(w / (px_mm * every)) + 1)]
        d += [f"M0,{y * px_mm * every:.2f}H{w:.2f}" for y in range(int(h / (px_mm * every)) + 1)]
        return f'<path d="{"".join(d)}" stroke="{colour}" stroke-width="{width}" fill="none"/>'
    return (f'<rect width="{w:.0f}" height="{h:.0f}" fill="{PAPER}"/>'
            + lines(1, MINOR, 0.5) + lines(5, MAJOR, 1))


def calibration(x, y, u):
    """1 mV pulse: 5 mm wide, 10 mm tall."""
    return (f'<path d="M{x:.1f},{y:.1f}h{2*u:.1f}v{-10*u:.1f}h{5*u:.1f}v{10*u:.1f}h{2*u:.1f}" '
            f'fill="none" stroke="{TRACE}" stroke-width="{STROKE}"/>')


def line(d):
    return f'<path d="{d}" fill="none" stroke="{TRACE}" stroke-width="{STROKE}" stroke-linejoin="round"/>'


def twelve(ecg_id, px_mm=3.0, lang="ro"):
    """The SVG as a string. Limb leads are DI, DII, DIII in Romanian and I, II, III in English."""
    fs, sig = load(ecg_id)
    names = LIMB_RO if lang == "ro" else {}
    w = (LEFT + len(LEADS) * SEG * 25 + 2) * px_mm
    h = (4 * ROW_H + 4) * px_mm
    body = [grid(w, h, px_mm)]

    def label(x, row, text):
        body.append(f'<text x="{x:.1f}" y="{(row * ROW_H + 6.5) * px_mm:.1f}" font-size="11" '
                    f'font-weight="600" fill="{LABEL}">{names.get(text, text)}</text>')

    for c, column in enumerate(LEADS):
        x0 = (LEFT + c * SEG * 25) * px_mm
        for r, lead in enumerate(column):
            y0 = (r * ROW_H + ROW_H * 0.62 + 2) * px_mm
            if c == 0:
                body.append(calibration(px_mm, y0, px_mm))
            body.append(line(trace(sig[lead], fs, c * SEG, (c + 1) * SEG, x0, y0, px_mm)))
            label(x0 + (2.2 if c else 1.2) * px_mm, r, lead)
    y0 = (3 * ROW_H + ROW_H * 0.62 + 2) * px_mm
    body.append(calibration(px_mm, y0, px_mm))
    body.append(line(trace(sig["II"], fs, 0, 4 * SEG, LEFT * px_mm, y0, px_mm)))
    label((LEFT + 1.2) * px_mm, 3, "II")
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="{w:.0f}" height="{h:.0f}" '
            f'viewBox="0 0 {w:.0f} {h:.0f}" font-family="{SANS}">{"".join(body)}</svg>')
