#!/usr/bin/env python3
"""Build the TrK0 brand kit (SVG masters + PNG exports + preview board).

Everything is generated from code so the geometric dot-matrix wordmark,
symbol, and app icons stay consistent. No third-party fonts are embedded
in the SVGs.

Run from the repo root:
    python3 brand/tools/build_brand.py
"""
from __future__ import annotations

import os
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
BRAND = ROOT / "brand"

# Palette
INK = "#080808"
PAPER = "#F2F2F0"
RED = "#D71921"

# Dot grid proportions inherited from the reference wordmark:
# horizontal pitch = 2.54, vertical pitch = 3.81, dot radius = 1.27 (1:1.5:0.5)
PITCH_X = 1.0
PITCH_Y = 1.5
RADIUS = 0.5
ROWS = 5

# 5-row dot-matrix glyphs (same proportions/spirit as the reference wordmark).
GLYPHS: dict[str, list[str]] = {
    "T": [
        "#####",
        "..#..",
        "..#..",
        "..#..",
        "..#..",
    ],
    "r": [
        "....",
        "#.##",
        "##..",
        "#...",
        "#...",
    ],
    "K": [
        "#...#",
        "#..#.",
        "###..",
        "#..#.",
        "#...#",
    ],
    "0": [
        ".###.",
        "#...#",
        "#...#",
        "#...#",
        ".###.",
    ],
}

# The "core" dot sits in the middle of the 0 ring and carries the red accent.
CORE = (2, 2)  # (col, row) inside the "0" glyph


def wordmark_dots() -> tuple[list[tuple[float, float, bool]], float, float]:
    """Return dot centers (x, y, is_core) on the grid, plus width/height."""
    dots: list[tuple[float, float, bool]] = []
    col = 0
    for ch in "TrK0":
        rows = GLYPHS[ch]
        width = len(rows[0])
        for r, line in enumerate(rows):
            for c, value in enumerate(line):
                if value == "#":
                    dots.append((col + c, r, False))
        if ch == "0":
            dots.append((col + CORE[0], CORE[1], True))
        col += width + 1  # one empty column between glyphs
    cols = col - 1
    width = (cols - 1) * PITCH_X + 2 * RADIUS
    height = (ROWS - 1) * PITCH_Y + 2 * RADIUS
    # convert grid coords to unit-box coords with radius as padding
    out = [
        (RADIUS + x * PITCH_X, RADIUS + y * PITCH_Y, core)
        for x, y, core in dots
    ]
    return out, width, height


def symbol_dots() -> tuple[list[tuple[float, float, bool]], float, float]:
    rows = GLYPHS["0"]
    dots = []
    for r, line in enumerate(rows):
        for c, value in enumerate(line):
            if value == "#":
                dots.append((RADIUS + c * PITCH_X, RADIUS + r * PITCH_Y, False))
    dots.append((RADIUS + CORE[0] * PITCH_X, RADIUS + CORE[1] * PITCH_Y, True))
    width = (len(rows[0]) - 1) * PITCH_X + 2 * RADIUS
    height = (ROWS - 1) * PITCH_Y + 2 * RADIUS
    return dots, width, height


def svg_circles(
    dots: list[tuple[float, float, bool]],
    width: float,
    height: float,
    ink: str,
    accent: str | None,
    pad: float = 0.0,
    bg: str | None = None,
) -> str:
    parts = [
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{width + 2 * pad:g}" '
        f'height="{height + 2 * pad:g}" viewBox="{-pad:g} {-pad:g} '
        f'{width + 2 * pad:g} {height + 2 * pad:g}">'
    ]
    if bg:
        parts.append(
            f'<rect x="{-pad:g}" y="{-pad:g}" width="{width + 2 * pad:g}" '
            f'height="{height + 2 * pad:g}" fill="{bg}"/>'
        )
    for x, y, core in dots:
        fill = accent if (core and accent) else ink
        parts.append(
            f'<circle cx="{x:g}" cy="{y:g}" r="{RADIUS:g}" fill="{fill}"/>'
        )
    parts.append("</svg>")
    return "".join(parts) + "\n"


def render_dots(
    dots: list[tuple[float, float, bool]],
    width: float,
    height: float,
    px_w: int,
    px_h: int,
    ink: str,
    accent: str | None,
    bg: str | None = None,
    scale: float = 1.0,
    offset: tuple[float, float] = (0.0, 0.0),
    ss: int = 4,
) -> Image.Image:
    """Rasterize dots into a px_w x px_h RGBA image."""
    W, H = px_w * ss, px_h * ss
    im = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if bg:
        d.rectangle((0, 0, W, H), fill=bg)
    s = scale * ss
    ox, oy = offset[0] * ss, offset[1] * ss
    for x, y, core in dots:
        cx = ox + x * s
        cy = oy + y * s
        r = RADIUS * s
        fill = accent if (core and accent) else ink
        d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=fill)
    return im.resize((px_w, px_h), Image.LANCZOS) if ss != 1 else im


def hex_rgba(value: str) -> tuple[int, int, int, int]:
    value = value.lstrip("#")
    return (
        int(value[0:2], 16),
        int(value[2:4], 16),
        int(value[4:6], 16),
        255,
    )


def fit_scale(width: float, height: float, box_w: float, box_h: float) -> tuple[float, float, float]:
    scale = min(box_w / width, box_h / height)
    ox = (box_w - width * scale) / 2
    oy = (box_h - height * scale) / 2
    return scale, ox, oy


def write(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def save_png(im: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    im.save(path, "PNG", optimize=True)


def build() -> None:
    svg_dir = BRAND / "svg"
    png_dir = BRAND / "png"
    preview_dir = BRAND / "preview"

    wm_dots, wm_w, wm_h = wordmark_dots()
    sym_dots, sym_w, sym_h = symbol_dots()

    # --- SVG masters -----------------------------------------------------
    # Wordmark: ink on transparent, paper on transparent, mono
    write(svg_dir / "wordmark.svg", svg_circles(wm_dots, wm_w, wm_h, INK, RED))
    write(svg_dir / "wordmark-light.svg", svg_circles(wm_dots, wm_w, wm_h, PAPER, RED))
    write(svg_dir / "wordmark-mono.svg", svg_circles(wm_dots, wm_w, wm_h, "currentColor", None))
    # Symbol
    write(svg_dir / "symbol.svg", svg_circles(sym_dots, sym_w, sym_h, INK, RED))
    write(svg_dir / "symbol-light.svg", svg_circles(sym_dots, sym_w, sym_h, PAPER, RED))
    write(svg_dir / "symbol-mono.svg", svg_circles(sym_dots, sym_w, sym_h, "currentColor", None))
    # Stacked lockup: symbol above wordmark, both horizontally centered
    gap = 1.4
    lock_w = max(sym_w, wm_w)
    lock_h = sym_h + gap + wm_h
    sym_x = (lock_w - sym_w) / 2
    wm_x = (lock_w - wm_w) / 2
    lock_dots = [
        (x + sym_x, y, core) for x, y, core in sym_dots
    ] + [
        (x + wm_x, y + sym_h + gap, core) for x, y, core in wm_dots
    ]
    write(svg_dir / "lockup-stacked.svg", svg_circles(lock_dots, lock_w, lock_h, INK, RED))
    write(
        svg_dir / "lockup-stacked-light.svg",
        svg_circles(lock_dots, lock_w, lock_h, PAPER, RED),
    )
    # Horizontal lockup: symbol left of wordmark, vertically centered
    hgap = 1.6
    hor_w = sym_w + hgap + wm_w
    hor_h = max(sym_h, wm_h)
    hor_dots = [
        (x, y + (hor_h - sym_h) / 2, core) for x, y, core in sym_dots
    ] + [
        (x + sym_w + hgap, y + (hor_h - wm_h) / 2, core)
        for x, y, core in wm_dots
    ]
    write(svg_dir / "lockup-horizontal.svg", svg_circles(hor_dots, hor_w, hor_h, INK, RED))
    write(
        svg_dir / "lockup-horizontal-light.svg",
        svg_circles(hor_dots, hor_w, hor_h, PAPER, RED),
    )

    ink = hex_rgba(INK)
    paper = hex_rgba(PAPER)
    red = hex_rgba(RED)

    # --- PNG exports -----------------------------------------------------
    # App icon: ink bg, paper symbol, red core (mark ~58% of canvas)
    icon = Image.new("RGBA", (1024, 1024), ink)
    scale, ox, oy = fit_scale(sym_w, sym_h, 1024 * 0.58, 1024 * 0.58)
    # center within the 1024 box
    ox = (1024 - sym_w * scale) / 2
    oy = (1024 - sym_h * scale) / 2
    icon.alpha_composite(
        render_dots(sym_dots, sym_w, sym_h, 1024, 1024, PAPER, RED, scale=scale, offset=(ox, oy))
    )
    save_png(icon, png_dir / "icon-1024.png")

    # Light icon
    icon_light = Image.new("RGBA", (1024, 1024), paper)
    icon_light.alpha_composite(
        render_dots(sym_dots, sym_w, sym_h, 1024, 1024, INK, RED, scale=scale, offset=(ox, oy))
    )
    save_png(icon_light, png_dir / "icon-light-1024.png")

    # Android adaptive foreground: transparent, mark inside the 66% safe zone
    fg_scale = min(1024 * 0.42 / sym_w, 1024 * 0.42 / sym_h)
    fg_ox = (1024 - sym_w * fg_scale) / 2
    fg_oy = (1024 - sym_h * fg_scale) / 2
    fg = render_dots(
        sym_dots, sym_w, sym_h, 1024, 1024, PAPER, RED, scale=fg_scale, offset=(fg_ox, fg_oy)
    )
    save_png(fg, png_dir / "adaptive-foreground-1024.png")
    # Monochrome (white silhouette, no accent colour)
    mono = render_dots(
        sym_dots, sym_w, sym_h, 1024, 1024, "#FFFFFF", None, scale=fg_scale, offset=(fg_ox, fg_oy)
    )
    save_png(mono, png_dir / "adaptive-monochrome-1024.png")

    # Splash logo (symbol, transparent)
    splash_box = 512
    sp_scale, sp_ox, sp_oy = fit_scale(sym_w, sym_h, splash_box * 0.72, splash_box * 0.72)
    splash = render_dots(
        sym_dots, sym_w, sym_h, splash_box, splash_box, PAPER, RED, scale=sp_scale,
        offset=((splash_box - sym_w * sp_scale) / 2, (splash_box - sym_h * sp_scale) / 2),
    )
    save_png(splash, png_dir / "splash-512.png")

    # Favicon
    fav = Image.new("RGBA", (64, 64), ink)
    fscale, fox, foy = fit_scale(sym_w, sym_h, 64 * 0.64, 64 * 0.64)
    fav.alpha_composite(
        render_dots(
            sym_dots, sym_w, sym_h, 64, 64, PAPER, RED, scale=fscale,
            offset=((64 - sym_w * fscale) / 2, (64 - sym_h * fscale) / 2),
        )
    )
    save_png(fav, png_dir / "favicon-64.png")

    # README banner: 1280x320, ink bg, horizontal lockup centered
    banner = Image.new("RGBA", (1280, 320), ink)
    bscale, _, _ = fit_scale(hor_w, hor_h, 1280 * 0.62, 320 * 0.58)
    banner.alpha_composite(
        render_dots(
            hor_dots, hor_w, hor_h, 1280, 320, PAPER, RED, scale=bscale,
            offset=((1280 - hor_w * bscale) / 2, (320 - hor_h * bscale) / 2),
        )
    )
    save_png(banner, png_dir / "readme-banner-1280x320.png")

    # GitHub social preview: 1280x640
    social = Image.new("RGBA", (1280, 640), ink)
    # subtle dot grid texture
    sd = ImageDraw.Draw(social)
    for gy in range(20, 640, 40):
        for gx in range(20, 1280, 40):
            sd.ellipse((gx - 2, gy - 2, gx + 2, gy + 2), fill=(38, 38, 38, 255))
    sscale, _, _ = fit_scale(hor_w, hor_h, 1280 * 0.58, 640 * 0.42)
    social.alpha_composite(
        render_dots(
            hor_dots, hor_w, hor_h, 1280, 640, PAPER, RED, scale=sscale,
            offset=((1280 - hor_w * sscale) / 2, (640 - hor_h * sscale) / 2 - 30),
        )
    )
    font = ImageFont.truetype(str(ROOT / "apps/mobile/assets/fonts/GeistMono-Medium.otf"), 28)
    sd.text((640, 520), "unofficial  ·  ad-free  ·  open source  ·  android + iOS", font=font, fill=(170, 170, 165, 255), anchor="mm")
    save_png(social, png_dir / "social-preview-1280x640.png")

    # --- Preview board ---------------------------------------------------
    board = Image.new("RGBA", (1600, 1900), (24, 24, 26, 255))
    bd = ImageDraw.Draw(board)
    f_title = ImageFont.truetype(str(ROOT / "apps/mobile/assets/fonts/Geist-Medium.otf"), 34)
    f_label = ImageFont.truetype(str(ROOT / "apps/mobile/assets/fonts/GeistMono-Regular.otf"), 20)

    # Row 1: wordmark on dark + light
    for i, (bg, ink_col, label, accent) in enumerate(
        [(ink, PAPER, "wordmark / light-on-dark", RED), (paper, INK, "wordmark / dark-on-light", RED)]
    ):
        tile = Image.new("RGBA", (1240, 250), bg)
        sc, _, _ = fit_scale(wm_w, wm_h, 1240 * 0.72, 250 * 0.62)
        tile.alpha_composite(
            render_dots(wm_dots, wm_w, wm_h, 1240, 250, ink_col, accent, scale=sc,
                        offset=((1240 - wm_w * sc) / 2, (250 - wm_h * sc) / 2))
        )
        x = 60
        y = 60 + i * 300
        board.alpha_composite(tile, (x, y))
        bd.text((x + 4, y + 258), label, font=f_label, fill=(160, 160, 158, 255))

    # Row 3: lockups (stacked + horizontal) on ink
    y0 = 700
    # stacked
    tile = Image.new("RGBA", (560, 480), ink)
    sc, _, _ = fit_scale(lock_w, lock_h, 560 * 0.62, 480 * 0.62)
    tile.alpha_composite(
        render_dots(lock_dots, lock_w, lock_h, 560, 480, PAPER, RED, scale=sc,
                    offset=((560 - lock_w * sc) / 2, (480 - lock_h * sc) / 2))
    )
    board.alpha_composite(tile, (60, y0))
    bd.text((64, y0 + 488), "lockup / stacked", font=f_label, fill=(160, 160, 158, 255))
    # horizontal
    tile = Image.new("RGBA", (860, 480), ink)
    sc, _, _ = fit_scale(hor_w, hor_h, 860 * 0.72, 480 * 0.42)
    tile.alpha_composite(
        render_dots(hor_dots, hor_w, hor_h, 860, 480, PAPER, RED, scale=sc,
                    offset=((860 - hor_w * sc) / 2, (480 - hor_h * sc) / 2))
    )
    board.alpha_composite(tile, (680, y0))
    bd.text((684, y0 + 488), "lockup / horizontal", font=f_label, fill=(160, 160, 158, 255))

    # Row 4: icon previews (dark, light, monochrome, red bg)
    y1 = 1300
    icons = [
        ("app icon / primary", png_dir / "icon-1024.png"),
        ("app icon / light", png_dir / "icon-light-1024.png"),
    ]
    x = 60
    for label, path in icons:
        ic = Image.open(path).resize((300, 300), Image.LANCZOS)
        mask = Image.new("L", (300, 300), 0)
        ImageDraw.Draw(mask).rounded_rectangle((0, 0, 299, 299), radius=66, fill=255)
        board.paste(ic, (x, y1), mask)
        bd.text((x + 4, y1 + 310), label, font=f_label, fill=(160, 160, 158, 255))
        x += 340

    # monochrome tile on neutral
    mono_tile = Image.new("RGBA", (300, 300), (60, 60, 64, 255))
    mono_ic = Image.open(png_dir / "adaptive-monochrome-1024.png").resize((300, 300), Image.LANCZOS)
    mono_tile.alpha_composite(mono_ic)
    mask = Image.new("L", (300, 300), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, 299, 299), radius=66, fill=255)
    board.paste(mono_tile, (x, y1), mask)
    bd.text((x + 4, y1 + 310), "adaptive / monochrome", font=f_label, fill=(160, 160, 158, 255))
    x += 340

    # red accent chip
    red_tile = Image.new("RGBA", (300, 300), red)
    sc, _, _ = fit_scale(sym_w, sym_h, 300 * 0.56, 300 * 0.56)
    red_tile.alpha_composite(
        render_dots(sym_dots, sym_w, sym_h, 300, 300, INK, PAPER, scale=sc,
                    offset=((300 - sym_w * sc) / 2, (300 - sym_h * sc) / 2))
    )
    mask = Image.new("L", (300, 300), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, 299, 299), radius=66, fill=255)
    board.paste(red_tile, (x, y1), mask)
    bd.text((x + 4, y1 + 310), "accent / red", font=f_label, fill=(160, 160, 158, 255))

    # palette strip
    y2 = 1670
    palette = [
        ("TrK0 Ink", INK),
        ("TrK0 Paper", PAPER),
        ("TrK0 Red", RED),
        ("Neutral 700", "#3A3A3A"),
    ]
    x = 60
    for name, color in palette:
        bd.rounded_rectangle((x, y2, x + 300, y2 + 90), radius=16, fill=hex_rgba(color), outline=(70, 70, 70, 255), width=2)
        bd.text((x, y2 + 102), f"{name}  {color}", font=f_label, fill=(200, 200, 198, 255))
        x += 360

    bd.text((60, 20), "TrK0 — brand board", font=f_title, fill=paper)
    # move title text: title was drawn after content; ensure visible at top-left
    save_png(board, preview_dir / "brand-board.png")

    # standalone previews for README / social
    print("brand kit written to", BRAND)


if __name__ == "__main__":
    build()
