#!/usr/bin/env python3
"""Apply the TrK0 brand kit to every app branding surface.

This replaces MissingCore's record/note artwork with the TrK0 dot-matrix
symbol in:

- Expo app assets (icons, adaptive icons, splash, bootsplash)
- Committed Android launcher/webp mipmaps + bootsplash drawables
- Android widget preview mockups (the placeholder artwork in each preview)
- Android media notification small icon (vector)

Run from the repo root:
    python3 brand/tools/apply_brand.py

It is idempotent and safe to re-run after editing the brand geometry.
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_brand as bb  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
BRAND = ROOT / "brand"
MOBILE = ROOT / "apps/mobile"
ASSETS = MOBILE / "assets"
ANDROID_RES = MOBILE / "android/app/src/main/res"
ANDROID_ASSETS = MOBILE / "android/app/src/main/assets"

INK = bb.INK
PAPER = bb.PAPER
RED = bb.RED


def hex_rgba(value: str) -> tuple[int, int, int, int]:
    return bb.hex_rgba(value)


def symbol_layer(
    size: int, dot_color: str, accent: str | None, box_frac: float = 1.0
) -> Image.Image:
    """Render the TrK0 symbol (ring + core dot) centered in a square layer."""
    dots, w, h = bb.symbol_dots()
    scale = min(size * box_frac / w, size * box_frac / h)
    ox = (size - w * scale) / 2
    oy = (size - h * scale) / 2
    return bb.render_dots(
        dots,
        w,
        h,
        size,
        size,
        dot_color,
        accent,
        scale=scale,
        offset=(ox, oy),
    )


def render_symbol_on(
    width: int,
    height: int,
    dot_color: str,
    accent: str | None,
    box_frac: float = 1.0,
    bg: str | None = None,
) -> Image.Image:
    """Render the symbol centered inside an arbitrary width x height canvas."""
    dots, w, h = bb.symbol_dots()
    scale = min(width * box_frac / w, height * box_frac / h)
    ox = (width - w * scale) / 2
    oy = (height - h * scale) / 2
    img = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    layer = bb.render_dots(
        dots,
        w,
        h,
        width,
        height,
        dot_color,
        accent,
        bg=None,
        scale=scale,
        offset=(ox, oy),
    )
    if bg:
        base = Image.new("RGBA", (width, height), hex_rgba(bg))
        base.alpha_composite(layer)
        return base
    return layer


def save_webp(img: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "WEBP", lossless=True, method=6)


def save_png(img: Image.Image, path: Path) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    img.save(path, "PNG", optimize=True)


def rounded_icon(size: int, radius_frac: float, bg: str, dot: str) -> Image.Image:
    """Square icon with rounded corners (used for the round legacy icon)."""
    ss = 4
    mask = Image.new("L", (size * ss, size * ss), 0)
    d = ImageDraw.Draw(mask)
    r = int(size * radius_frac * ss)
    d.rounded_rectangle((0, 0, size * ss - 1, size * ss - 1), radius=r, fill=255)
    mask = mask.resize((size, size), Image.LANCZOS)
    icon = render_symbol_on(size, size, dot, RED, box_frac=0.58, bg=bg)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    out.paste(icon, (0, 0), mask)
    return out


def build_app_assets() -> None:
    # --- Expo app icons ------------------------------------------------
    # The primary icon (ink field, paper mark, red core) is used for both
    # themes so the installed app icon is the brand's primary mark.
    for theme in ("light", "dark"):
        shutil.copyfile(BRAND / "png/icon-1024.png", ASSETS / theme / "icon.png")
        shutil.copyfile(
            BRAND / "png/adaptive-foreground-1024.png",
            ASSETS / theme / "adaptive-icon.png",
        )
        shutil.copyfile(
            BRAND / "png/adaptive-monochrome-1024.png",
            ASSETS / theme / "adaptive-icon-monochrome.png",
        )

    # --- Splash icon (light = ink mark, dark = paper mark) --------------
    splash_colors = {"light": INK, "dark": PAPER}
    for theme, color in splash_colors.items():
        splash = symbol_layer(256, color, RED, box_frac=0.86)
        save_png(splash, ASSETS / theme / "splash-icon.png")

        # Bootsplash generated variants (all square, same composition).
        boot_dir = ASSETS / theme / "bootsplash"
        for size in (100, 150, 200, 300, 400):
            name = "logo.png" if size == 100 else None
            if name is None:
                if size == 150:
                    name = "logo@1,5x.png"
                else:
                    name = f"logo@{size // 100}x.png"
            save_png(symbol_layer(size, color, RED, box_frac=0.86), boot_dir / name)
        manifest = {
            "background": PAPER,
            "darkBackground": INK,
            "logo": {"width": 100, "height": 100},
        }
        (boot_dir / "manifest.json").write_text(
            json.dumps(manifest, indent=2) + "\n", encoding="utf-8"
        )

    # --- Android launcher mipmaps -------------------------------------
    densities = {
        "mdpi": 1,
        "hdpi": 1.5,
        "xhdpi": 2,
        "xxhdpi": 3,
        "xxxhdpi": 4,
    }
    for density, factor in densities.items():
        legacy = int(round(48 * factor))
        foreground = int(round(108 * factor))
        res_dir = ANDROID_RES

        # Square + round legacy launcher icons.
        square = render_symbol_on(
            legacy, legacy, PAPER, RED, box_frac=0.58, bg=INK
        )
        round_icon = rounded_icon(legacy, 0.5, INK, PAPER)
        save_webp(square, res_dir / f"mipmap-{density}/ic_launcher.webp")
        save_webp(round_icon, res_dir / f"mipmap-{density}/ic_launcher_round.webp")

        # Adaptive foreground + monochrome (also duplicated for night).
        fg = symbol_layer(foreground, PAPER, RED, box_frac=0.42)
        mono = symbol_layer(foreground, "#FFFFFF", None, box_frac=0.42)
        save_webp(fg, res_dir / f"mipmap-{density}/ic_launcher_foreground.webp")
        save_webp(mono, res_dir / f"mipmap-{density}/ic_launcher_monochrome.webp")
        save_webp(
            fg, res_dir / f"mipmap-night-{density}/ic_launcher_foreground.webp"
        )
        save_webp(
            mono, res_dir / f"mipmap-night-{density}/ic_launcher_monochrome.webp"
        )

    # --- In-app placeholder glyph PNGs ---------------------------------
    # White, theme-tinted placeholder art (450x450) used by artwork
    # placeholders and the audio-browser notification placeholder.
    glyph = symbol_layer(450, "#FFFFFF", None, box_frac=0.62)
    for rel in (
        "src/resources/images/music-glyph.png",
        "src/_next/shared/resources/music-glyph.png",
        "src/_next/shared/resources/face-glyph.png",
    ):
        save_png(glyph, MOBILE / rel)

    # --- Android bootsplash + legacy splash logos ----------------------
    # bootsplash drawables use a 288dp canvas with a 100dp logo box.
    for density, factor in densities.items():
        canvas = int(round(288 * factor))
        content = 100 * factor  # logo box in px
        for suffix, color in (("", INK), ("-night", PAPER)):
            logo = Image.new("RGBA", (canvas, canvas), (0, 0, 0, 0))
            layer = symbol_layer(canvas, color, RED, box_frac=content / canvas * 0.86)
            logo.alpha_composite(layer)
            save_png(logo, ANDROID_RES / f"drawable{suffix}-{density}/bootsplash_logo.png")

        # Legacy splash / launcher background drawable (full-bleed field).
        for suffix, bg_color, dot_color in (
            ("", PAPER, INK),
            ("-night", INK, PAPER),
        ):
            splash_bg = Image.new("RGBA", (canvas, canvas), hex_rgba(bg_color))
            splash_bg.alpha_composite(
                symbol_layer(canvas, dot_color, RED, box_frac=content / canvas * 0.86)
            )
            save_png(
                splash_bg,
                ANDROID_RES / f"drawable{suffix}-{density}/splashscreen_logo.png",
            )


def _paste_symbol(
    img: Image.Image,
    cx: float,
    cy: float,
    max_dim: float,
    dot_color: str,
    frac: float,
    accent: str = RED,
) -> None:
    box = max(1, int(round(max_dim * frac)))
    layer = symbol_layer(box, dot_color, accent, box_frac=1.0)
    img.alpha_composite(layer, (int(round(cx - box / 2)), int(round(cy - box / 2))))


def _dominant_opaque_color(
    arr: np.ndarray, mask: np.ndarray
) -> tuple[int, int, int]:
    pixels = arr[mask][:, :3]
    if len(pixels) == 0:
        raise ValueError("no opaque pixels in mask")
    values, counts = np.unique(pixels, axis=0, return_counts=True)
    return tuple(int(v) for v in values[counts.argmax()])


def _fill_mask(
    img: Image.Image, mask: np.ndarray, color: tuple[int, int, int]
) -> None:
    arr = np.array(img)
    arr[mask, 0] = color[0]
    arr[mask, 1] = color[1]
    arr[mask, 2] = color[2]
    arr[mask, 3] = 255
    img.paste(Image.fromarray(arr, "RGBA"))


def rebrand_widget_previews() -> None:
    """Replace the upstream dot-matrix note placeholder in widget previews."""
    widget_dir = ASSETS / "widget"
    copies = []

    for theme in ("light", "dark"):
        for kind in (
            "artwork-player",
            "now-playing",
            "resizable-now-playing",
            "skinny-now-playing",
        ):
            src = widget_dir / theme / f"{kind}.png"
            img = Image.open(src).convert("RGBA")
            arr = np.array(img)
            alpha = arr[:, :, 3] > 0

            if kind == "artwork-player":
                bg = _dominant_opaque_color(arr, alpha)
                _fill_mask(img, alpha, bg)
                dot = INK if theme == "light" else PAPER
                _paste_symbol(img, img.width / 2, img.height / 2, img.height, dot, 0.58)

            elif kind == "now-playing":
                h, w = alpha.shape
                tile_mask = alpha.copy()
                tile_mask[:, int(w * 0.5) :] = False
                tile_mask[int(h * 0.5) :, :] = False
                bg = _dominant_opaque_color(arr, tile_mask)
                _fill_mask(img, tile_mask, bg)
                ys, xs = np.where(tile_mask)
                cx = (xs.min() + xs.max() + 1) / 2
                cy = (ys.min() + ys.max() + 1) / 2
                dot = INK if theme == "light" else PAPER
                _paste_symbol(img, cx, cy, max(xs.max() - xs.min() + 1, ys.max() - ys.min() + 1), dot, 0.58)

            elif kind == "resizable-now-playing":
                panel_x = img.width // 2  # artwork panel occupies the left half
                panel_mask = alpha.copy()
                panel_mask[:, panel_x:] = False
                bg = _dominant_opaque_color(arr, panel_mask)
                _fill_mask(img, panel_mask, bg)
                _paste_symbol(img, panel_x / 2, img.height / 2, img.height, PAPER, 0.58)

            else:  # skinny-now-playing
                circle_mask = alpha.copy()
                circle_mask[:, 189:] = False
                bg = _dominant_opaque_color(arr, circle_mask)
                _fill_mask(img, circle_mask, bg)
                _paste_symbol(img, 94.5, img.height / 2, img.height, PAPER, 0.54)

            save_png(img, src)
            copies.append((theme, kind, img))

    mapping = {
        "artwork-player": "artworkplayer_preview.png",
        "now-playing": "nowplaying_preview.png",
        "resizable-now-playing": "resizablenowplaying_preview.png",
        "skinny-now-playing": "skinnynowplaying_preview.png",
    }
    for theme, kind, img in copies:
        suffix = "" if theme == "light" else "-night"
        save_png(img, ANDROID_RES / f"drawable{suffix}/{mapping[kind]}")


def build_notification_icon() -> None:
    """Write the Android notification small icon as a white dot-matrix vector."""
    # Server-safe 24x24 canvas: 5x7 unit symbol -> 12.5 x 17.5 dp.
    r = 1.25
    px = 2.5
    py = 3.75
    cx, cy = 12.0, 12.0
    ring = [
        (1, 0), (2, 0), (3, 0),
        (0, 1), (4, 1),
        (0, 2), (4, 2),
        (0, 3), (4, 3),
        (1, 4), (2, 4), (3, 4),
        (2, 2),  # core dot
    ]

    def fmt(v: float) -> str:
        s = f"{v:.2f}".rstrip("0").rstrip(".")
        return s if s not in ("-0", "") else "0"

    paths = []
    for col, row in ring:
        x = cx + (col - 2) * px
        y = cy + (row - 2) * py
        paths.append(
            f'  <path\n'
            f'      android:pathData="M{fmt(x)},{fmt(y)}m-{fmt(r)},0'
            f'a{fmt(r)},{fmt(r)} 0,1 1,{fmt(2 * r)},0'
            f'a{fmt(r)},{fmt(r)} 0,1 1,-{fmt(2 * r)},0"\n'
            f'      android:fillColor="#ffffff"/>'
        )
    xml = (
        '<vector xmlns:android="http://schemas.android.com/apk/res/android"\n'
        '    android:width="24dp"\n'
        '    android:height="24dp"\n'
        '    android:viewportWidth="24"\n'
        '    android:viewportHeight="24">\n'
        + "\n".join(paths)
        + "\n</vector>\n"
    )
    out = ANDROID_RES / "drawable/media3_notification_small_icon.xml"
    out.write_text(xml, encoding="utf-8")


def main() -> None:
    build_app_assets()
    rebrand_widget_previews()
    build_notification_icon()
    print("Applied TrK0 brand assets to apps/mobile")


if __name__ == "__main__":
    main()
