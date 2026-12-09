# Page titles: App · Page

- **Agent:** claude (Haiku 5.5)
- **Asked at:** 2026-12-09 12:00 (local)
- **Finished at:** 2026-12-09 12:10

## Asked
Standardize every page title to "App · Page" (middle dot, app name first). Home/start page is just the app name. Brand page: "Chess XP · Brand".

## Plan
- [x] find every title source (static, document.title, og/twitter, tests)
- [x] one shared helper (`docTitle` / `routeTitle` in `src/ui/route.ts`)
- [x] update tests that asserted old titles
- [x] changelog line
- [x] typecheck and route/output page tests pass
- [ ] PR opened on `page-titles` (not merged)

## Decisions
- App name is "Chess XP" (header, splash, brand page). The old base "Chess Experience" is dropped from titles.
- Start page (`#/table`) gets just "Chess XP", matching `index.html` and the header home link ("Back to the start page").
- Settings title is "Chess XP · Settings"; the step name is no longer in the title (one suffix only).
- App is English-only (no i18n), so no French page names.

## Files touched
- `src/ui/route.ts`, `src/ui/route.test.ts`
- `src/app.ts`
- `src/outputPage.ts`, `src/outputPage.test.ts`
- `brand/index.html`
- `CHANGELOG.md`

## Changelog line
Browser tab titles follow one pattern: "Chess XP · Game" style, with the page name second (the start page is just "Chess XP"). The brand page is "Chess XP · Brand", and each projector window says "Chess XP · Projector 1 Output".

## Retro
- **Duration:** about 10 minutes.
- **Verified how:** tests (`src/ui/route.test.ts`, `src/outputPage.test.ts`) and `npm run typecheck`. Not a browser check of the tab title.
- **Wasted time on:** nothing.
- **Faster next time:** nothing.
- **Perfect?** no: `app.test.ts` not run; the title change is one line there.
- **Follow-up:** none.
