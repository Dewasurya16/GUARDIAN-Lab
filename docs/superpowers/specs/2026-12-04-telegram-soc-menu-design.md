# GuardianLabBot: SOC menu in Telegram (short design)

## Intent
The Telegram bot should offer the same SOC workspace features as the web app, not only the security scans.
A linked analyst can check the SOC summary, incidents, HITL approvals and audit log from chat.

## Goals / non-goals
- Goals: four read-only SOC menus in the bot; same login, role and audit as the app.
- Non-goals: approving or rejecting HITL requests from chat (stays a human click in the app);
  malware file upload (phase 2); Network Anomaly (backend marks it `deprecated_use_os_hardening`, not in the sidebar).
- Anti-goal: a Telegram user seeing data their app role does not allow (audit log is admin-only).

## Approaches
1. **Reuse the GUARDIAN MCP tools (chosen).** Telegram already runs scans through `executeTool`; add a
   `soc_overview` tool and chat-friendly `text` output to the existing SOC tools. One policy, one audit trail.
2. Call the SOC repository directly from the bot. Less code, but skips the role check, rate limit and audit.
3. Link to web pages only. Cheapest, but the user asked for the features inside the chat.

## Design
- `catalog.ts`: new features `overview`, `incidents`, `approvals`, `audit`, grouped under a main-menu
  button "Pusat Komando SOC" (`menu:soc`), like the OSINT group.
- Pressing a SOC button runs it at once (no input needed). Incidents shows the latest 5, then waits for an
  optional incident code (e.g. `INC-2026-001`) to show its detail.
- `soc.ts`: `soc_overview` tool (risk 0) from `getOverviewMetrics()`; `text` output for chat on
  `incidents_list`, `incidents_get`, `approvals_list`, `audit_logs_search`.
- `bot.ts`: run tools as the linked app user with the role from `user_profiles.role` (fallback `soc_analyst`),
  so admin-only audit works and the audit log names the real user.
- `ai.ts`: AI router and keyword fallback know the new features.

## Left to the builder
Exact Indonesian wording of replies; text layout of the lists.
