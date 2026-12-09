# Add a /brand page
- **Agent:** claude (Haiku 5.5)
- **Asked at:** 2026-12-09 11:35 (local)
- **Finished at:** (open)

## Asked
Add a /brand page to Chess showing the real logo on dark and light, the mark alone, the brand colours with hex and rgb, the typeface the app uses, and download links. Do not merge or deploy; open a PR.

## Plan
- [x] brand/index.html (absolute `/knight.svg` for img/link so Vite adds `/chess/`; `../` for download anchors)
- [x] src/brandPage.ts loads the app's fonts (@fontsource Chakra Petch, IBM Plex Mono)
- [x] vite.config.ts adds brand/index.html as a second build input (emits dist/chess/brand/)
- [x] src/brand.test.ts: linked logo files exist; swatch hex values appear in logo/stylesheet, rgb correct
- [x] changelog line (user-visible)
- [x] tsc clean, unit suite passes (158 files), vite build passes; dev /brand/ looked at in browser pane
- [ ] PR opened, not merged

## Decisions
- Logo: public/knight.svg plus the app's "Chess XP" wordmark lockup (same as the header in src/app.ts). No logo file was invented.
- English only: the app has no i18n.
- Not verified: production served from alderoberge.com/chess/brand/ (needs deploy; not done here).

## Files touched
- `brand/index.html`, `src/brandPage.ts`, `src/brand.test.ts`, `vite.config.ts`, `CHANGELOG.md`

## Changelog line
The site has a /brand page with the Chess XP logo on dark and light, the knight alone, the brand colours with hex and rgb values, the typeface, and download links for the logo files.
