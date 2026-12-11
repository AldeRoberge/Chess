# Contributing

Thanks for looking at Chess. It is a small project, so the process is light.

## Before you start

- Open an issue first for anything larger than a small fix, so we can agree on the approach.
- Check existing issues and pull requests to avoid duplicates.

## Development setup

Requirements: Node.js LTS and npm.

```bash
git clone https://github.com/AldeRoberge/Chess
cd Chess
npm ci
npm run setup:stockfish   # copies the Stockfish engine into public/
npm run dev               # http://localhost:5187
```

Before opening a pull request, run the same checks CI runs:

```bash
npm run check:ci          # type check, unit tests with coverage, production build
```

The slow camera simulation suite is run separately:

```bash
npm run test:simulation
```

## Pull requests

- Keep each pull request focused on one change.
- Describe what changed and why, and how you tested it. Mention any hardware you used (camera, projector) if the change depends on it.
- Add or update tests for behaviour you change.
- Make sure `npm run check:ci` passes.
- Do not commit generated files, secrets, `.dev.vars`, camera captures, or personal data.

## Code style

- TypeScript throughout; keep `tsc --noEmit` clean.
- Match the style of the surrounding code. Prefer small, direct changes over new abstractions.

## Licensing

By contributing, you agree that your contribution is licensed under the MIT License in [LICENSE](LICENSE).
Third-party assets keep their own licenses; see [public/pieces/CREDITS.md](public/pieces/CREDITS.md) and [ml/assets/ATTRIBUTION.md](ml/assets/ATTRIBUTION.md). If you add an asset, record its source, author, and license in the same pull request.

## Conduct

Participation is governed by the [Code of Conduct](CODE_OF_CONDUCT.md).

## Security

Please do not report security issues in public issues. See [SECURITY.md](SECURITY.md).
