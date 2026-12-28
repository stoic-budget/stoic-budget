---
title: MCP and API keys
description: Let Claude Code, Claude Desktop or your own scripts work on a workspace, within scopes, with every write audited and undoable
---

Stoic Budget has an MCP endpoint built into the backend: `/api/v1/mcp` (Streamable HTTP, stateless).
An MCP client connects to it with an **API key**, or signs in over **OAuth** and asks you in the
browser. Either way what an agent can do is exactly what its **scopes** allow, inside one workspace.

## Switch MCP on

MCP is a plugin: open **Plugins** in the sidebar and switch **MCP Server** on. Only owners and
admins of the workspace can. While it is off the endpoint answers `403 PLUGIN_DISABLED`; the same
keys keep working against the REST API for scripts.

## Create a key

In **Plugins → MCP Server** create a key. Pick what it may do:

- **Read only** — every `*.view` and `*.export` permission. Enough for analysis, reports, questions.
- **Read and write** — everything a key may hold: upload statements, edit transactions and
  categories, manage budgets, payables, invoices.
- **Choose by hand** — tick individual permissions (`transaction.view`, `statement.upload`, …).

Creating keys takes the instance admin role. A key is never wider than the role of the person who
made it (a workspace viewer's key reads, whatever its scopes say), and some permissions are never
granted to keys at all: managing keys, people, workspace settings or integrations. The full key is
shown once, and it works only in the workspace it was made in.

API: `POST /api-keys { name, scopes[], expiresAt? }` (at least one scope), `GET /api-keys/scopes` for
the list and presets, `GET /api-keys`, `DELETE /api-keys/:id`. Over REST a scoped key reaches only routes
that ask for a permission; account, workspace and member management (`/auth/*`, `/users/*`,
`/workspaces/*`) answer it `403`. Keys created before scopes existed carry `scopes: null` and keep their
owner's full reach; recreate them with scopes to narrow them.

## Connect a client

The endpoint needs only its URL and the key in the `X-Api-Key` header. The MCP Server panel shows
both, ready to copy.

Claude Code:

```bash
claude mcp add --transport http stoic-budget https://your-stoic-budget/api/v1/mcp --header "X-Api-Key: lum_…"
```

A client that reads a JSON config (`.mcp.json` in a project, Cursor, …):

```json
{
  "mcpServers": {
    "stoic-budget": {
      "type": "http",
      "url": "https://your-stoic-budget/api/v1/mcp",
      "headers": { "X-Api-Key": "lum_…" }
    }
  }
}
```

A client that only starts local (stdio) servers, such as Claude Desktop, reaches it through
[`mcp-remote`](https://www.npmjs.com/package/mcp-remote):

```json
{
  "mcpServers": {
    "stoic-budget": {
      "command": "npx",
      "args": ["mcp-remote", "https://your-stoic-budget/api/v1/mcp", "--header", "X-Api-Key:${STOIC_BUDGET_KEY}"],
      "env": { "STOIC_BUDGET_KEY": "lum_…" }
    }
  }
}
```

## Connect over OAuth

A client that supports MCP authorization (OAuth 2.1) needs only the endpoint URL; no key to paste.
On the first call it gets `401` with a `WWW-Authenticate: Bearer resource_metadata="…"` header and
finds the rest on its own:

- `/.well-known/oauth-protected-resource/api/v1/mcp` (RFC 9728) and
  `/.well-known/oauth-authorization-server` (RFC 8414), served at the origin root;
- `POST /api/v1/oauth/register`: dynamic client registration (RFC 7591), public clients only, redirect
  URIs on `https` or a loopback `http` address, matched exactly afterwards except for the port of a
  loopback address (`127.0.0.1`, `[::1]`, `localhost`), which a native app may change from run to
  run (RFC 8252 §7.3);
- `/oauth/authorize`: the consent screen. You see the app's name and **where your answer goes**, pick
  one workspace that has MCP on, and Read only, Read and change, or single permissions, never more
  than your role there allows;
- `POST /api/v1/oauth/token` and `POST /api/v1/oauth/revoke` (RFC 7009).

The discovery documents, registration, token and revocation endpoints answer browser-based clients
on any origin (MCP Inspector, for one) with CORS but without credentials; the rest of the API keeps
its allowlist.

Only the authorization code flow with PKCE `S256` is accepted (`plain` is refused); codes live one
minute and work once. Tokens are bound to this endpoint (RFC 8707): an access token lasts an hour,
a refresh token is replaced on every use, and presenting a used one again revokes the whole
connection. Tokens are stored only as hashes and work nowhere but `/api/v1/mcp`.

A connection stops working when you disconnect it (**Plugins → MCP Server → Connected apps**), when
you leave the workspace or your role there changes, when the workspace is deleted, the account is
deactivated, its password is reset (every app in every workspace), or MCP is switched off (until it
is on again). A password reset or **log out everywhere** also voids any code approved before it
that has not been exchanged yet. Workspace owners and admins, and whoever manages API keys, see every member's
connected apps in that list and can disconnect any of them; the audit log records who did. Instance administrators can stop new
apps from registering under **Admin → Users**; `MCP_OAUTH_REGISTRATION_ENABLED=false` sets that
default. OAuth needs `APP_URL` (or `FRONTEND_URL`) set to the address people open, since every URL
above is built from it.

## Tools

`tools/list` shows a key only the tools its scopes and its owner's role allow; each asks for the
same permission as the REST route it stands in for.

| Area | Tools |
|---|---|
| Transactions | `list_transactions`, `get_transaction`, `update_transaction`, `set_transactions_category` |
| Categories | `list_categories`, `create_category`, `update_category` |
| Documents | `list_statements`, `get_statement`, `upload_statement`, `upload_receipt`, `search` |
| Review | `get_review_counts`, `list_review_inbox`, `approve_transactions` |
| Receipts | `list_receipts`, `get_receipt`, `approve_receipt` |
| Planning | `list_budgets`, `get_stoic_balance`, `create_budget`, `list_goals`, `get_forecast` |
| Wealth | `get_net_worth`, `list_wallets` |
| Pay/Receive | `list_invoices`, `get_invoice_ageing`, `list_payables`, `get_payables_summary` |
| Recurring | `list_subscriptions`, `get_subscriptions_summary`, `get_upcoming_charges`, `list_payees` |
| Tax | `get_tax_year_report`; `get_tax_deadlines` in the paid edition |
| Overview | `get_dashboard`, `get_trends`, `list_insights` |

Agents only change what can be taken back: nothing deletes, pays, or confirms a detected
subscription. Arguments a tool does not take are refused rather than ignored. Answers leave out file
paths, hashes and account details, as REST answers do, and a long answer is cut with a hint to narrow
the filters. Uploads travel as base64 inside the JSON request, so a file can be about 700 KB at most.

## Bulk changes: preview, then confirm

A tool that takes a list of rows (`set_transactions_category`, `approve_transactions`) works in two
steps, even for a single id:

1. **Preview.** Call it without `confirmToken`. Nothing changes. The answer says how many rows would
   change (`rows`), shows up to five of them before and after, lists the ids it leaves alone by reason
   (`not_found`, `unchanged`, `private` for another member's private row it would move to a category,
   `tax_locked` for a row a filed return froze), and hands out a `confirmToken`.
2. **Confirm.** Call it again with **the same arguments** plus that `confirmToken`. Only the previewed
   rows change.

The token works once and for ten minutes, only with the key and workspace that asked for the preview,
and only while those rows still look as they did: if someone edited or approved one of them in
between, the confirm is refused (`409 MCP_CONFIRM_ROWS_CHANGED`) and the agent previews again. Other
refusals name the problem the same way (`MCP_CONFIRM_TOKEN_EXPIRED`, `MCP_CONFIRM_TOKEN_USED`,
`MCP_CONFIRM_TOKEN_MISMATCH` for other arguments, `MCP_CONFIRM_TOKEN_INVALID`), each telling the agent
to call the tool again without the token. When every row is skipped the preview carries no token.

Tools that change one record at a time (`update_transaction`, `approve_receipt`, `create_category`,
`update_category`, `create_budget`) and the uploads apply at once; every write is still undoable.

The bulk tools list an `outputSchema`, and their answers carry `structuredContent` in that shape
(`status`, `tool`, `rows`, `skipped`, `examples`, `confirmToken`, `expiresAt`, `next`) next to the
same JSON as text. Another member's private row shows its date and amount but never its merchant.

Tokens are signed with a key derived from `MCP_CONFIRM_SECRET`, or from `JWT_SECRET` when that is
not set; spent tokens are remembered in Redis until they would have expired.

## What an agent does is on the record

Every write made through an API key or an OAuth connection is an audit event with the actor
**Integration** and the key's name and prefix in the label (`API key "Claude Code" (ab12cd34)`), or
the app's name (`Connected app "…"`), the user it acted for in
`meta.onBehalfOfUserId`, and **Undo** available wherever rollback knows the entity (transactions,
statements, categories, custom tables, workspace settings). Filter the activity log by actor
**Integration** to review it. Approving, revoking and a detected token replay are logged too.

See also [Security posture](security-posture).
