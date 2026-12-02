# National AI Hackathon 2026 (TBC Tech & GAIA)

Starter workspace for building an **Agentic AI** solution with optional **TBC Bank API** integrations.

## Structure
- `.github/skills/tbc-api/SKILL.md` — TBC Bank AI documentation skill for Copilot/agents
- `backend/` — Node 24+ (or Python 3.12+) agent & TBC API tool layer (`src/tbc-client.mjs` ready for BIS OAuth testing)
- `frontend/` — Demo web UI (Vite / React / Next.js)
- `docs/TBC_API_CHEATSHEET.md` — Quick reference for TBC Sandbox URLs, scopes, and caveats

## Quick Start
1. Create a developer account and App at https://myapps.tbcbank.ge and enable `BIS - Accounts - Test` and `BIS - Transfers - Test`.
2. Copy `.env.example` to `.env` and fill in `TBC_CLIENT_ID` and `TBC_CLIENT_SECRET`.
3. Verify your sandbox credentials:
   ```bash
   cd backend && npm run test:tbc-auth
   ```

## Push to GitHub (after creating your private repo)
```bash
git remote add origin https://github.com/<your-username>/ai-hackathon-2026.git
git push -u origin main
```
