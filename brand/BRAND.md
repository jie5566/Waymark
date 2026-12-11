# Waymark · Brand kit

Logo direction L2, "out of the fog": a soft path forms a w. It starts faint and becomes clearer towards "today" at the top right, like the fog clearing on the app's map. The wordmark is lowercase waymark in Nunito Sans Regular.

## Files

| Folder | Contents |
|---|---|
| `svg/` | Vector originals, text converted to paths (no font needed) |
| `png/` | PNGs on transparent backgrounds (except the app icon, which has its own background) |
| `fonts/` | Nunito Sans variable font + the OFL licence |
| `favicon.ico` | 16 / 32 / 48 px in one file |

**Versions**
- `waymark-mark`: the symbol only; `waymark-lockup`: symbol + waymark wordmark
- No suffix: for light backgrounds (ink + blue)
- `-white`: for dark backgrounds (white + light blue)
- `-mono` / `-mono-white`: one colour, for stamps, print and single-colour use
- `waymark-app-icon`: rounded corners, for the web and presentations
- `waymark-app-icon-square`: square, full bleed, for iOS / Android / PWA (the system rounds the corners)
- `favicon`: a simplified version for 32 px and below, with a thicker line, a less faint start and no ring around the blue dot, so it stays clear at small sizes

**PNG names**: `-512w` is 512 px wide, `-160h` is 160 px high.

## Colours

| Name | HEX | Use |
|---|---|---|
| Ink | `#1E2329` | Text, main colour of the symbol |
| Route Blue | `#2F5D8C` | Accent, the "today" dot, applications |
| Route Blue (dark) | `#8FB3DA` | Accent on dark backgrounds |
| Mist | `#F2F4F7` | Background |
| Muted | `#5E6670` | Secondary text |
| Line | `#D5DAE1` | Dividers |
| Connect Orange | `#B4561A` | Connections |
| Make Violet | `#6B4FA8` | Things made |

## Typefaces

- English / Swedish: **Nunito Sans** (wordmark Regular 400 lowercase, body 400, headings 600)
- Chinese text typed by users: **Noto Sans SC**
- Both use the SIL Open Font License: free for commercial use, and can be embedded in websites and apps.

CSS:
```css
font-family: "Nunito Sans", "Noto Sans SC", "PingFang SC", system-ui, sans-serif;
```

## Use

- Clear space: around the symbol, leave at least the diameter of the ring around the "today" dot.
- Minimum size: the full symbol at least 24 px high; use the favicon version anywhere smaller.
- Don't stretch, rotate or add shadows. Don't change the direction of the path's fade (always faint to strong, leading to "today"), and don't move the "today" dot.
- The wordmark is always lowercase waymark; in running text the product name can be written Waymark.
- Waymark is a Jvision product. When a credit is needed, write "a Jvision product" next to the J logo, not side by side with the Waymark logo.
