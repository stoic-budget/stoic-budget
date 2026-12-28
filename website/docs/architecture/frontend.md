---
title: Frontend Architecture
description: Routes, components, and state
---

The frontend is a React 19 and MUI 9 app with route groups and modular UI components. It builds with
[vinext](https://vinext.dev/), which runs the Next.js App Router API on Vite: `vite dev` and `vite build`, with output
in `frontend/dist/standalone`.

## Route structure

- `(auth)` — login, registration, forgot password, reset password, and email verification.
- `(main)` — the signed-in product UI: dashboard, statements, reports, budgets, goals, net worth, crypto,
  subscriptions, ROI, advice, custom tables, workspaces and supported banks.
- `(onboarding)` — guided setup.
- Standalone routes: `admin`, `audit`, `categories`, `integrations`, `settings`, `storage/[id]`,
  `transactions/duplicates`, `invite/[token]`, `shared/[token]`, and `plugins`.

Key entry points live in `frontend/app`.

## Component system

- `frontend/app/components/ui` provides reusable UI primitives.
- `frontend/app/extensions/` is where a paid build plugs in: `nav-items.ts` adds menu entries, and
  `slots.tsx` fills the named slots in core pages (`<ExtensionSlot name="…" />`, typed in
  `slot-types.ts`), adds dashboard tax rows and names the features it brings. The open-source build
  renders nothing there.
- Feature components live in folders such as `components/dashboard`, `components/transactions`
  and `components/receipts`.

## State and data

- `frontend/app/lib/api.ts` is the shared Axios client. It sends cookies (`withCredentials`) and adds the CSRF
  header from `frontend/app/lib/csrf.ts`; the auth tokens themselves are HttpOnly and never readable by
  JavaScript.
- Server state is fetched and cached with TanStack Query.
- `AuthContext`, `WorkspaceContext`, `NotificationContext`, and `CurrencyDisplayContext` in
  `frontend/app/contexts` hold app-wide state; `useAuth` wraps the auth context.
- Real-time updates arrive through the Socket.IO client.
- Receipt maps render with Leaflet.

## Internationalization

Stoic Budget uses Intlayer with 35 locales (default `en`). Content files (`*.content.ts`) sit next to the features they
describe; `intlayer build` runs on `postinstall` and `prebuild`.

## Styling and tooling

- MUI 9 with Emotion, plus SCSS under `app/styles` (checked by stylelint via `npm run lint:css`)
- Charts use Recharts and ECharts
- `npm run lint:check` runs Biome; `npm test` runs Vitest

Next: [Database Architecture](database)
