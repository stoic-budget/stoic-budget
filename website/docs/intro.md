---
title: Introduction
description: What Stoic Budget is and who it helps
---

Stoic Budget is self-hosted budgeting from your bank statements: it reads statements from 120+ banks, needs no bank
login, and the server never sends your data to an AI model. It combines a NestJS API, a React web app, and a
structured parsing pipeline that turns messy exports into reliable, queryable financial data.

![Stoic Budget dashboard overview](/img/screenshots/dashboard-overview.png)

## What you can do with Stoic Budget

- Import statements from PDF, CSV, XLSX, DOCX, and image files, with OCR for scans and native parsers for
  [120+ banks](reference/supported-banks).
- Normalize, deduplicate, and classify transactions with rules and payee history.
- Collect receipts by upload or from an IMAP inbox and see where each was bought on a self-hosted map
  ([Receipt Maps](guides/receipt-maps)).
- Manage multi-tenant workspaces with RBAC and full audit history.
- Build dashboards, reports, budgets, and goals; draft VAT returns.

## Who Stoic Budget is for

- People who want to budget from the statements their bank already gives them, without a bank login
- Households, freelancers and small businesses who want the same control over shared or business money
- Contributors building new parsers and integrations

## Quick facts

- Backend: NestJS 11 with TypeORM and PostgreSQL
- Frontend: vinext (the Next.js App Router API on Vite) with React 19, UI in 35 languages
- Data services: PostgreSQL 14 + Redis 7 (Docker Compose)
- Integrations: SMTP, IMAP, S3-compatible and WebDAV storage, SimpleFIN bank sync, Telegram,
  webhooks, and API keys
- Optional: self-hosted map tiles (tileserver-gl) and geocoding (Nominatim)
- Observability: Prometheus-format metrics at `/api/v1/metrics` and structured JSON logs
- AI agents: an MCP endpoint (`/api/v1/mcp`) behind scoped API keys

## Where to start

1. Follow the Quick Start guide for a Docker-based setup.
2. Log in with the demo account to explore the UI.
3. Review the parsing pipeline to understand how statements are processed.

Next: [Quick Start](getting-started/quick-start)
