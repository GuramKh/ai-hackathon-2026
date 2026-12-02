# TBC API Cheatsheet (National AI Hackathon 2026)

- **Portal:** https://developers.tbcbank.ge
- **Developer Console (Keys & Apps):** https://myapps.tbcbank.ge
- **AI Docs Index:** https://developers.tbcbank.ge/llms.txt (append `.md` to any doc URL for clean Markdown)

## Business Integration Services (BIS) — REST
- **Sandbox Base URL:** `https://test-api.tbcbank.ge`
- **OAuth Token Endpoint:** `POST /oauth/token`
  - Header: `Authorization: Basic base64(client_id:client_secret)`
  - Content-Type: `application/x-www-form-urlencoded`
  - Body: `grant_type=client_credentials&scope=bab_accounts bab_transfers`
- **Products to enable on your App:**
  - `BIS - Accounts - Test` (`bab_accounts`) — balances, statements, movements
  - `BIS - Transfers - Test` (`bab_transfers`) — single (up to 10) & batch transfer imports, status
- **Sandbox Caveat:** Test endpoints respond only to predefined test scenario parameters with mock data. Check:
  - https://developers.tbcbank.ge/docs/bis-test-scenarios-accounts.md
  - https://developers.tbcbank.ge/docs/bis-test-scenarios-transfers.md

## TBC ID (OpenID Connect & CIBA)
- **Sandbox Base URLs:** `https://test-api.tbcbank.ge` / `https://test-openbanking.tbcbank.ge`
- **Flows:** Authorization Code (browser redirect) & **CIBA** (backend-initiated, ideal for chat/voice/autonomous agents)
- **Docs:** https://developers.tbcbank.ge/docs/tbc-id-overview.md

## Other APIs
- **TBC E-Commerce (Checkout):** Web payments, split payments, pre-auth, recurring
- **Online Installments:** QR installment application & status
- **Open Banking (PSD2):** AIS + Payments V1/V2 (requires certificates — higher hackathon friction)
