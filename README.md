# StockSync Frontend

![CI](https://github.com/gopichand-retail-apps/stocksync-frontend/actions/workflows/ci.yml/badge.svg)
**Live demo:** https://stocksync-frontend-sand.vercel.app/

[Architecture guide](docs/architecture.md) — source map, workflows, contracts, data, security, and checks.

## Repository layout and Windows workflow

This is the StockSync React/Vite frontend repository. It keeps its own Git history, origin, package manifest, and lockfile; the API is the independent [stocksync-backend](https://github.com/gopichand-retail-apps/stocksync-backend) repository. Place the pair under one StockSync folder to use the supplied single-folder VS Code workspace.

Use Node **24.15.0** and npm with the committed lockfile. From this repository in PowerShell:

```powershell
npm.cmd ci
npm.cmd run dev
```

The client is at http://127.0.0.1:5401; start the API separately. For both services in the complete Retail Apps workspace, use `./scripts/Start-Apps.ps1 -App StockSync` from the workspace root. Use `-EnvironmentName IT` only for the independent IT copies.

See the [app overview](docs/architecture.md#1-scope-users-and-repository-boundary) and [canonical architecture](docs/architecture.md). The architecture guide is included in this repository. No cross-app backend integration is added by this organization change.

React, TypeScript, and Vite operations UI for the StockSync inventory demo. This is a separate Git repository from the API.

## Run locally

Start the API from the sibling `stocksync-backend` repository first. Then run:

```sh
npm ci
npm run dev
```

Open `http://127.0.0.1:5401`. Vite proxies `/api/v1` and `/socket.io` to `http://127.0.0.1:5402`; the browser does not need a private API key.

## Demo accounts

All accounts use synthetic data and the local demo password `stock-demo-only`:

- `manager@stocksync.test`: all locations and inventory management actions
- `associate@stocksync.test`: home-location stock operations
- `auditor@stocksync.test`: read-only access
- `manager.north@stocksync.test` and `auditor.north@stocksync.test`: Northline Store only on a fresh synthetic database

These seeded credentials are for local portfolio demonstration only.

## API data mode

[`src/config/mock-mode.ts`](src/config/mock-mode.ts) defaults `isMock` to `true`.
Set `VITE_IS_MOCK=true|false` at Vite startup/build time to override it.

- **Mock (`true`)** uses `VITE_MOCK_API_BASE_URL`, or the existing local API proxy
  during development. Production mock deployments must configure a dedicated
  test API base URL.
- **Live (`false`)** requires `VITE_REAL_API_BASE_URL`; it never falls back to
  the mock URL. API base URLs include `/api/v1`, for example
  `https://inventory.example.com/api/v1`.
- The role list and all inventory data come from the selected API. The API
  authenticates seeded accounts and owns session, role, stock, and ledger
  authorization. Email labels in the content model are not credentials.
- Both modes select an API base URL at build time. Role options and inventory
  data remain API-backed and are never generated in the browser.

Vite endpoint variables are public build-time settings, never secrets. Rebuild
after changing a deployed mode or endpoint. The current backend is a local
synthetic prototype; it has no production identity provider or real inventory
database. See the [data-mode and architecture guide](docs/architecture.md#10-build-checks-and-deployment).

## E2E mode verification

```sh
npm run test:e2e
VITE_IS_MOCK=false npm run test:e2e
```

The browser suite covers API selection, sign-in, receiving, keyboard and responsive
recovery, delayed replies, adjustment/reservation/transfer retries, older ledger
movements, stale cycle counts, and location isolation in lists, forms, and live updates.
Both modes use the same isolated loopback API
with in-memory PGlite. The suite makes the unselected endpoint unreachable.

The frontend lockfile uses Socket.IO Client 4.8.4 and Engine.IO Client 6.6.8.
The npm override keeps Engine.IO Client on the patched `ws` 8.23.1 release.

On Windows, build the sibling backend first and run the workspace
`scripts/stocksync.e2e.config.mjs` and `scripts/stocksync.acceptance.config.mjs`
adapters using the local Playwright CLI. The Windows adapter launches the compiled
backend. Frontend-only CI skips the browser suite because it does not have the
sibling API checkout.

## Receipt recovery

If a receipt is **Awaiting confirmation**, keep the form open and choose **Retry receipt**.
The same receipt can be confirmed even if its first reply was lost. If the retry is
rejected, use **Inspect recent receipts** to check the ledger while keeping the
original receipt open. **Recorded** shows the confirmed quantity and location
and links to the exact stock movement, including older entries.

Before editing an unconfirmed receipt, cancelling, signing out, or reloading, check the
location's stock ledger. The open form holds the recovery key in memory. Adjustment,
reservation creation, and transfer creation forms use the same retry lifecycle.

## Assigned locations and revoked access

The API shows each person only the locations they are granted. The workspace needs no location
setting of its own: it renders what the API returns, and a location outside the grants answers
**That location is not available to you.** If an administrator changes or revokes the account while a
page is open, the next request answers `401 SESSION_REVOKED`. The app then drops its cached stock data,
returns to **Sign in** and shows **Your access changed. Sign in again.** Two isolation accounts exist on a
fresh backend database: `manager.north@stocksync.test` and `auditor.north@stocksync.test`, both granted
only North. The messages come from the content model keys `errors.SESSION_REVOKED` and `errors.LOCATION_NOT_FOUND`.

## If the content model cannot load

UI copy comes from `public/stocksync-model.json`. If that request fails or the file is invalid, the app no longer
shows an empty screen: it renders the copy compiled in at build time (`src/content-bundled.ts`) under a notice
with a **Retry** button. Retry fetches a fresh copy with `cache: 'no-store'`, swaps it in and removes the notice;
a second failure keeps the notice and the button. Only an app id with no bundled copy still shows the alert state.

## Checks

```sh
npm test
npm run build
npm run lint
npm run format:check
npm run test:cov
```

The API contract is maintained in the sibling backend at [openapi.yaml](https://github.com/gopichand-retail-apps/stocksync-backend/blob/main/docs/openapi.yaml). Coverage enforces 90% aggregate minimums for statements, branches, functions, and lines. The mode parser, role options, login, and inventory operation mapping also have 95% per-file gates. `src/main.tsx` is bootstrap-only wiring exercised through the browser workflows. See [dated verification](docs/architecture.md#13-dated-verification-and-limitations) for the revision and measured results.

On 24 November 2026, the Stage B review corrections based on `7e94a6b82a62`
passed 120 frontend tests and the configured coverage gates.

## Vercel frontend configuration

Import this frontend's GitHub repository as its own Vercel project. Set **Root Directory** to the repository root (`./`), **Node.js Version** to **24.x**, and keep the checked-in [vercel.json](vercel.json). It selects Vite, dist output, and browser-route fallback with `npm ci` and `npm run build`. The SPA fallback excludes /api and /socket.io so missing backend routes do not return HTML.

Set `VITE_IS_MOCK=true` and `VITE_MOCK_API_BASE_URL` to an approved isolated HTTPS API **base including /api/v1**. For the other selector, set `VITE_IS_MOCK=false` and `VITE_REAL_API_BASE_URL`. The [environment template](.env.vercel.example) lists exact names; it is documentation, not an automatically loaded production configuration. Replace its reserved .invalid host. Changing mode or endpoints requires a new build/deployment. Both selectors still call an API; neither creates a browser-only backend or real provider integration.

Production Vite assets do not contain the development proxy; requests use the configured absolute API URL. Socket.IO connects directly to that API origin; an external host must support authenticated WebSockets. A hosted API needs independently verified identity, persistence, exact origin/CORS and session/CSRF settings. Existing APIs remain local-only; localhost in a deployed bundle would point at the visitor or build machine.

The configuration adds noindex, frame/content-type/referrer/permission protections and no-store for the active UI model. Headers and noindex do not provide access control. Keep preview deployment protection enabled and use synthetic data. Hosted routing, cookies, headers, and user workflows have **not** been verified; no deployment is performed.

Known release gaps: The OpenAPI duplicate mapping is corrected. Archived npm start scripts still use Unix syntax. Production sessions, persistence, retry safety, and WebSocket hosting require separate validation.
