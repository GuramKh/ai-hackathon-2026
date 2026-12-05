# FinPilot — Autonomous AI CFO & Cross-Border Treasury Agent

**National AI Hackathon 2026 (TBC Tech & GAIA)** + **Superteam Georgia Solana Track**

FinPilot is a bilingual (**English / Georgian `KA`**) autonomous treasury agent that connects **TBC Bank Business Integration Services (BIS)**, **TBC Commercial & NBG Exchange Rates**, and **Solana Devnet Settlement** behind strict **Human-in-the-Loop (HITL)** approval gates and pre-flight safety guardrails.

- **Zero-dependency Node 24+ backend** — native `fetch`, Server-Sent Events (SSE) live reasoning trace, and Ed25519 Solana transaction signing via `node:crypto`.
- **16 Agentic Tools** — 10 TBC BIS tools, 3 TBC FX tools, and 3 Solana Devnet tools.
- **Strictly Safe by Design** — every mutating banking or blockchain action pauses for explicit CFO approval; Solana mainnet RPC URLs are hard-blocked (`assertDevnetRpcUrl`); invalid addresses or insufficient balances trigger a pre-flight `SOLANA_GUARDRAIL_BLOCKED` risk alert before signing.

---

## Architecture & Directory Structure

```text
.
├── .github/skills/tbc-api/SKILL.md            # TBC Bank API skill reference
├── backend/                                   # Zero-dependency Node 24+ API, agent & integrations
│   ├── src/
│   │   ├── index.mjs                          # Public barrel exports (TBC + Solana)
│   │   ├── api/
│   │   │   └── server.mjs                     # HTTP + SSE server (/api/accounts/*, /api/fx/*, /api/solana/*, /api/agent/*)
│   │   ├── agent/
│   │   │   ├── agent.mjs                      # HITL orchestrator, SSE trace emitter & pre-flight guardrails
│   │   │   ├── llm-provider.mjs               # Thin entry point re-exporting providers & helpers
│   │   │   ├── providers/
│   │   │   │   ├── external.mjs               # OpenAI, Anthropic & Gemini adapters
│   │   │   │   └── demo-agent.mjs             # Bilingual KA/EN FinPilot scenarios (incl. Solana payout & guardrail)
│   │   │   └── tools.mjs                      # 16 tool definitions & execution router
│   │   └── integrations/
│   │       ├── tbc/
│   │       │   ├── client.mjs                 # OAuth2 token cache & 401 retry
│   │       │   ├── bis.mjs                    # TBC BIS Accounts & Transfers
│   │       │   ├── fx.mjs                     # TBC Commercial & NBG FX rates + TTL cache
│   │       │   ├── validators.mjs             # Transfer schema & limit validators
│   │       │   ├── demo-fixtures.mjs          # Deterministic multi-currency treasury fixtures
│   │       │   └── index.mjs
│   │       └── solana/
│   │           ├── base58.mjs                 # Zero-dep Base58 encode/decode + 32-byte address check
│   │           ├── client.mjs                 # Devnet-only JSON-RPC client, Ed25519 signing & guardrails
│   │           └── index.mjs
│   └── test/
│       ├── agent.test.mjs                     # Agent orchestration, bilingual & HITL tests
│       ├── server.test.mjs                    # HTTP + SSE API tests
│       ├── solana.test.mjs                    # Base58, mainnet block, Ed25519 signing, HITL & guardrail tests
│       ├── tbc-bis.test.mjs                   # TBC BIS accounts & transfers tests
│       ├── tbc-client.test.mjs                # OAuth2 client tests
│       ├── tbc-fx.test.mjs                    # FX service & net worth tests
│       ├── tbc-tools.test.mjs                 # 16-tool registry tests
│       └── tbc-validators.test.mjs            # Transfer validator tests
├── frontend/                                  # React + Vite FinPilot CFO dashboard
│   └── src/
│       ├── App.jsx                            # Dashboard shell, EN/KA toggle, status pills & 1-click demo chips
│       ├── api/client.js                      # Backend HTTP + SSE client
│       ├── i18n/translations.js               # Full EN & KA localization
│       ├── styles/app.css                     # Dark-mode treasury & Solana styling
│       └── features/
│           ├── treasury/
│           │   ├── AccountCards.jsx           # GEL/USD/EUR balances, FX strip & risk alerts
│           │   └── SolanaTreasuryCard.jsx     # Solana Devnet balance, address copy, Explorer link & Airdrop
│           ├── agent/
│           │   ├── TraceTimeline.jsx          # Live SSE tool/risk/approval trace
│           │   └── MarkdownSummary.jsx        # Structured CFO briefing renderer
│           └── approvals/
│               └── ApprovalCard.jsx           # HITL Approve/Reject card + Solana Devnet Explorer CTA
└── docs/
    └── TBC_API_CHEATSHEET.md                  # TBC Sandbox URLs, scopes & caveats
```

---

## 16 Agentic Tools

| Domain | Count | Tools | HITL Approval |
| --- | :---: | --- | :---: |
| **TBC BIS (Read)** | 8 | `get_account_balance`, `get_account_statement`, `get_account_movements`, `get_movement_details`, `get_single_transfer_status`, `get_single_transfer_by_external_id`, `get_batch_transfer_status`, `get_batch_transfer_by_external_id` | No |
| **TBC BIS (Write)** | 2 | `create_single_transfers`, `create_batch_transfers` | **Yes (HITL)** |
| **TBC FX (Read)** | 3 | `get_commercial_fx_rates`, `get_nbg_fx_rates`, `convert_currency` | No |
| **Solana Devnet (Read)** | 2 | `get_solana_treasury_balance`, `verify_solana_transaction` | No |
| **Solana Devnet (Write)** | 1 | `execute_solana_devnet_payout` | **Yes (HITL)** |

---

## Safety Guardrails, HITL Flow & Error Scenario

1. **Strict Devnet-Only Guard (`assertDevnetRpcUrl`)**: Defaults to `https://api.devnet.solana.com` and throws immediately if `SOLANA_RPC_URL` references `mainnet`. Real funds and mainnet are strictly forbidden.
2. **Ephemeral Devnet Keypair Isolation**: Loaded from `SOLANA_DEVNET_SECRET_KEY` or auto-generated into `.solana-devnet-keypair.json` (git-ignored). Private keys are never exposed in API responses or logs.
3. **Human-in-the-Loop (HITL) Approval**: Any call to `create_single_transfers`, `create_batch_transfers`, or `execute_solana_devnet_payout` pauses execution (`approval_required` SSE event) and renders an interactive `ApprovalCard` where the CFO must explicitly **Approve** or **Reject**.
4. **Built-In Error / Guardrail Scenario**: Triggered via the 1-click demo chip (*"Test Solana guardrail (invalid payout error)"* / *"შეამოწმე Solana დაცვა (შეცდომის სცენარი)"*) or prompts like `Send 9999 SOL to invalid-address`. Pre-flight validation checks Base58 32-byte recipient decoding, positive amount, and live Devnet balance + fee buffer, emitting a `SOLANA_GUARDRAIL_BLOCKED` risk alert and refusing to sign or broadcast.

---

## API Endpoints

- `GET /api/health` — Backend status (`tbcMode`, `fxMode`, `solanaMode`, `solanaCluster: "devnet"`, `llmProvider`)
- `GET /api/tools` — Lists all 16 registered tools and `requiresApproval` flags
- `GET /api/accounts/overview` — TBC GEL/USD/EUR balances, consolidated GEL net worth, and risk alerts
- `GET /api/fx/rates` — TBC commercial & NBG official FX rates and spreads
- `GET /api/solana/overview` — Solana Devnet treasury address, SOL/lamports balance, Explorer URL, and recent txs
- `POST /api/solana/airdrop` — Requests a Solana Devnet faucet airdrop to fund the test treasury
- `POST /api/agent/run` — Runs FinPilot (supports JSON or `stream: true` SSE)
- `GET /api/agent/runs/:runId` — Fetches run state and trace
- `POST /api/agent/approvals/:approvalId` — Approves or rejects a paused HITL payment

---

## Quickstart & Setup

### Prerequisites
- **Node.js 24+** (`node -v`)

### 1. Configure Environment (optional — works out of the box in Demo + Devnet mode)
Copy `.env.example` to `.env` and fill in any credentials you want to test live:

```bash
cp .env.example .env
```

| Variable | Description | Default |
| --- | --- | --- |
| `TBC_MODE` | `auto` \| `live` \| `demo` | `auto` (falls back to `demo` if keys missing) |
| `TBC_CLIENT_ID` / `TBC_CLIENT_SECRET` | TBC Sandbox OAuth credentials from `myapps.tbcbank.ge` | — |
| `TBC_FX_API_KEY` | TBC Exchange Rates API key (falls back to `TBC_CLIENT_ID`) | — |
| `SOLANA_RPC_URL` | Solana Devnet JSON-RPC endpoint (**mainnet blocked**) | `https://api.devnet.solana.com` |
| `SOLANA_MODE` | `devnet` \| `demo` | `devnet` |
| `SOLANA_DEVNET_SECRET_KEY` | Optional Devnet keypair (Base58 or JSON byte array) | Auto-generated `.solana-devnet-keypair.json` |
| `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GEMINI_API_KEY` | Optional LLM provider key | Built-in bilingual `demo` agent |

### 2. Start Backend & Frontend
```bash
# Terminal 1 — Zero-dependency backend (http://localhost:8787)
cd backend && npm start

# Terminal 2 — React + Vite dashboard (http://localhost:5173)
cd frontend && npm install && npm run dev
```

### 3. Run Tests & Production Build
```bash
cd backend && npm test          # 45/45 unit & integration tests (node --test)
cd frontend && npm run build    # Vite production bundle
```

---

## Verified Solana Devnet Transaction

> **Live Devnet Proof (Superteam Georgia Track):**
> - **Cluster:** Solana Devnet (`https://api.devnet.solana.com`)
> - **Devnet Treasury Wallet:** `576JXBagY3kRufRFnaNY6UAEvCKBZfkKbT9sZ3711nt` — [View Wallet on Solana Explorer ↗](https://explorer.solana.com/address/576JXBagY3kRufRFnaNY6UAEvCKBZfkKbT9sZ3711nt?cluster=devnet)
> - **Verified Payout TX (`0.01 SOL`, slot `529696995`, status `finalized`):** `4UpA2jo9DkR7hUWCcoAeTtRPDvJKKgXEPnp3nUHi7DtCsnHeKLYF16y67MuEcGXtCrj3y3v5mX2e9KLpEe7uxY2V` — [View Transaction on Solana Explorer ↗](https://explorer.solana.com/tx/4UpA2jo9DkR7hUWCcoAeTtRPDvJKKgXEPnp3nUHi7DtCsnHeKLYF16y67MuEcGXtCrj3y3v5mX2e9KLpEe7uxY2V?cluster=devnet)

