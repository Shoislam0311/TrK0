# Brand guidelines

<p align="center">
  <img src="../brand/png/readme-banner-1280x320.png" width="720" alt="TrK0 dot-matrix wordmark" />
</p>

TrK0's identity is a five-row dot-matrix wordmark and a 5×5 dot-matrix **0** ring with a red core. The visual language is monochrome plus one signal accent, built around a dot grid that stays legible from app icon to splash screen.

![TrK0 brand board](../brand/preview/brand-board.png)

## Mark

| Element | Definition |
| --- | --- |
| **Symbol** | The digit `0` drawn as a 5×5 dot ring: rows 0 and 4 use columns 1–3; rows 1–3 use columns 0 and 4. The center dot (column 2, row 2) is the **core** and carries the red accent. |
| **Wordmark** | `TrK0` on the same 5-row grid: `T`, `r`, `K`, `0`. |
| **Lockups** | Stacked (symbol above wordmark) and horizontal (symbol left of wordmark). Both keep the red core accent. |
| **Monochrome variant** | A single-colour mark with the red core dropped, for themed icons and tinted surfaces. |

### Dot geometry

Horizontal pitch `1.0`, vertical pitch `1.5`, dot radius `0.5` (1 : 1.5 : 0.5). Dots touch horizontally and are separated vertically.

### Clear space & minimum size

- Keep at least one empty grid column/row of clear space around any lockup.
- Minimum symbol size: `24 px` digital (dots stay legible from 32 px up).
- Minimum wordmark height: `20 px` digital.

## Colour

| Token | Hex | Use |
| --- | --- | --- |
| TrK0 Ink | `#080808` | Primary field, dark-on-light wordmark, icon background |
| TrK0 Paper | `#F2F2F0` | Light field, light-on-dark wordmark, splash background |
| TrK0 Red | `#D71921` | Core dot accent only (matches app accent `nRed50`) |
| Neutral 700 | `#3A3A3A` | Secondary surfaces / board previews |

The palette is monochrome plus one red accent. Do not introduce gradients, shadows, outlines, or additional accent colours on the mark. The monochrome variant uses a single colour and drops the red core.

## Typography

- **Wordmark / symbol:** constructed from dot matrices; glyph geometry is taken from the bundled **NDot JP Extended** font (`Ndot-77_JP_Extended.ttf`, SIL Open Font License 1.1, credited in `apps/mobile/src/resources/licenses.json`). The wordmark is drawn as circles, not live text.
- **UI:** the forked app keeps its bundled Geist, Geist Mono, NType 82, and NDot fonts for parity with the MissingCore/Music player.

## Asset inventory

Source of truth: [`brand/tools/build_brand.py`](../brand/tools/build_brand.py) (SVG + PNG masters and review board) and [`brand/tools/apply_brand.py`](../brand/tools/apply_brand.py) (app wiring).

| Asset | SVG master | PNG export |
| --- | --- | --- |
| Wordmark, ink + red core | `brand/svg/wordmark.svg` | — |
| Wordmark, paper + red core | `brand/svg/wordmark-light.svg` | — |
| Wordmark, monochrome | `brand/svg/wordmark-mono.svg` | — |
| Symbol, ink + red core | `brand/svg/symbol.svg` | — |
| Symbol, paper + red core | `brand/svg/symbol-light.svg` | — |
| Symbol, monochrome | `brand/svg/symbol-mono.svg` | — |
| Stacked lockup | `brand/svg/lockup-stacked.svg` | — |
| Stacked lockup, light | `brand/svg/lockup-stacked-light.svg` | — |
| Horizontal lockup | `brand/svg/lockup-horizontal.svg` | — |
| Horizontal lockup, light | `brand/svg/lockup-horizontal-light.svg` | — |
| App icon (primary, 1024) | — | `brand/png/icon-1024.png` |
| App icon (light alternate, 1024) | — | `brand/png/icon-light-1024.png` |
| Android adaptive foreground (1024) | — | `brand/png/adaptive-foreground-1024.png` |
| Android adaptive monochrome (1024) | — | `brand/png/adaptive-monochrome-1024.png` |
| Splash symbol (512) | — | `brand/png/splash-512.png` |
| Favicon (64) | — | `brand/png/favicon-64.png` |
| README banner (1280×320) | — | `brand/png/readme-banner-1280x320.png` |
| GitHub social preview (1280×640) | — | `brand/png/social-preview-1280x640.png` |
| Review board | — | `brand/preview/brand-board.png` |

Regenerate everything from the repo root:

```bash
python3 brand/tools/build_brand.py
python3 brand/tools/apply_brand.py
```

## App surfaces

`apply_brand.py` updates every branded asset from the same geometry:

- **Expo icons:** `apps/mobile/assets/{light,dark}/icon.png`.
- **Adaptive icons:** `adaptive-icon.png` (paper mark on Ink background) and `adaptive-icon-monochrome.png`.
- **Splash:** `assets/{light,dark}/splash-icon.png` and `bootsplash/logo*.png` (Paper background in light, Ink in dark).
- **Android launcher mipmaps:** `mipmap-*/ic_launcher*.webp` (day + night).
- **Android bootsplash drawables:** `drawable{,-night}-*/bootsplash_logo.png`.
- **Android widget previews:** `assets/widget/{light,dark}/*.png` and `res/drawable{,-night}/*_preview.png` (placeholder artwork replaced).
- **Android notification small icon:** `res/drawable/media3_notification_small_icon.xml` (white dot-matrix symbol).
- **In-app missing-artwork icon:** `assets/icons/app-icons/glyph-music.svg` (icon font regenerated into `src/resources/icons/`).
- **In-app placeholder PNGs:** `src/resources/images/music-glyph.png` and `src/_next/shared/resources/{music,face}-glyph.png` (white, theme-tinted).

## Do / don't

- **Do** use the red core as the single accent on the symbol and wordmark.
- **Do** keep the dot grid intact; never re-space or outline the dots.
- **Do** use the monochrome mark on coloured or tinted surfaces (themed icons).
- **Don't** use MissingCore, Nothing, Echo, Glyph, or other upstream marks as TrK0 branding.
- **Don't** place the mark on busy photography without a solid field.
- **Don't** stretch, skew, or rotate the mark.

---

`See also`

[README](../README.md) · [Build](./BUILD.md) · [ADR 0006](./agency/adr/0006-branding.md) · [License](../LICENSE)
