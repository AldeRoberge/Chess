# Deploy to alderoberge.com/chess
- Agent: DeepSeek (opencode)
- Time: 2026-12-03 23:08 (local)
- Ask: Deploy the current build to alderoberge.com/chess.

## Tasks
- [x] Check the deploy workflow / Wrangler setup and whether CI deploy already ran or can run locally.
- [x] Build for production and deploy to alderoberge.com/chess (completed automatically by GitHub Actions `Deploy /chess` run `47264255365` on `191e452`).
- [x] Verify the live URL responds with the deployed build (HTTP 200 on `https://alderoberge.com/chess/`).
- [x] Run a fresh manual build and `npx wrangler deploy` to `alderoberge.com/chess` as requested (Worker version `f182e192-f384-419f-b98a-d5850d24cff4`).
