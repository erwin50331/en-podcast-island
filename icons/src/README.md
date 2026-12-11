# App icon sources

- `icon-c2-black.svg` — current icon (black background, cream dog, gold headphones). 1024×1024, square, no rounded corners.
- `icon-a-gold.svg` — alternative kept on purpose (same dog on the metallic gold background). Erwin may switch to it later.

The files in `icons/` are rendered from the current source: `icon.svg`, `icon-192/512.png` and `favicon-32.png` have rounded transparent corners; `maskable-192/512.png` are full-bleed with the dog scaled to 0.95 so it stays inside the Android safe zone; `apple-touch-icon.png` is full-bleed 180×180. Bump `VERSION` in `sw.js` after changing them.

2026-12-11: added `icon-384/1024.png` and `maskable-384/1024.png` so Android picks a sharp image for the launch screen; the SVG is no longer listed in the manifest (it had no width/height, so Android could rasterize it small and blur it). `icon.svg` still serves as the browser-tab favicon.
