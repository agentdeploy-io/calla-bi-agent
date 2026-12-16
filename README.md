# Bi-Agent — Autonomous Lead Generation Agent (AgentDeploy Template)

An autonomous lead-generation agent sold on the
[AgentDeploy marketplace](https://agentdeploy.io): it crawls company
registries, qualifies and enriches leads, writes and sends personalized
emails through **Brevo** (free tier works), captures replies through **your
inbox** (IMAP), classifies them, drafts responses, and books meetings with
Calendly `.ics` invites.

## What's in this repo

| Path | Component | Runs as |
|---|---|---|
| [`bi-edge/`](./bi-edge) | The engine: lead store (DO SQLite), pipeline, HITL approval inbox, `/cmd/*` console API, inbound webhooks | Cloudflare Worker |
| [`bi-core/`](./bi-core) | Crawler + research pipeline + reply poller (Mastra workflows). Speaks the platform **Supervisor Protocol v1** (`/tasks`, cancel/resume, checkpoints, heartbeats) | Node 22 VM (Fly) — image `ghcr.io/agentdeploy-io/calla-bi-agent` |
| [`calla/`](./calla) | Full product (brain + console UI + self-hosted deploy kit) — **buyer setup guide: [`calla/README.md`](./calla/README.md)** | self-hosted: Workers + Fly + Pages |
| [`bi-edge/skills/`](./bi-edge/skills) | The agent's voice, ICP, outreach style and compliance rules — customize these per vertical | markdown |
| [`bi-core/agentdeploy.yaml`](./bi-core/agentdeploy.yaml) | Hybrid template manifest (components, secrets, schedules, budgets, wiring) | platform-scanned |
| [`core-sdk/`](./core-sdk) | Shared TypeScript config (build dependency of `bi-core`) | — |

Buyers get this source in their own repo after purchase. Marketplace-path
configuration lives in your deployment's **Secrets** panel — no files to
edit.

## Buyer setup (marketplace path)

1. Purchase the template → fill the **Secrets checklist**:
   - **Brevo** (free, 300 sends/day): authenticate your sending domain
     (SPF/DKIM) and verify your sender address. Then create an API key.
   - **Relay mailbox** for replies: any IMAP — Gmail is simplest (app
     password).
   - **Brave Search** + **Companies House** API keys, your **brand** and
     **Calendly** link.
2. The deployment starts in **dry-run**: the full pipeline runs, no real
   email. Review leads in the console → flip dry-run off → approve sends
   from the Approval Inbox.

Full step-by-step (SPF/DKIM, IMAP relay, go-live, runbook):
**[`calla/README.md`](./calla/README.md)** → *Buyer setup*.

## Managed console from 1.0.3

Open the hosted agent from your purchase. Inbox, Leads and Operations
use the deployed engine on the same origin. AgentDeploy handles sign-in.
The separate self-hosted setup in `calla/` includes the additional brain
and its screens. These require their own services.

To release the managed edition, start with the regular bundled bi-edge
engine at `bi-edge/dist/worker.mjs` and stage the managed workspace from
the repository root. Choose a new directory outside the checkout.

```bash
python3 managed-console/package.py ../calla-release.zip
```

The packaging script stages the managed source and lockfiles, runs
`npm ci` and `npm run build`, and includes the hosted Worker at the release
entry point. See [the managed guide](./managed-console/README.md).

## Local development

```bash
# Engine + pipeline (bi-edge :8788, brain :3001, UI :5174)
cd calla && npm install && npm run dev

# Crawler core (:4111)
cd bi-core && npm install && npm run build && npm start
```

Per-component variable references:
[`bi-edge/.dev.vars.example`](./bi-edge/.dev.vars.example),
[`bi-core/.env.example`](./bi-core/.env.example),
[`calla/.env.example`](./calla/.env.example).

## Self-hosted production deploy

`calla/scripts/deploy-prod.mjs` deploys everything (Workers + Fly + Pages)
in one command. Prereqs: `npx wrangler login` + `flyctl auth login`.
See [`calla/README.md`](./calla/README.md) → *Production runbook*.

## Core image releases

`.github/workflows/release-bi-core-image.yml` builds `bi-core/` into
`ghcr.io/agentdeploy-io/calla-bi-agent:<tag>` on manual dispatch or a
`bi-core-v*` tag, **sets the package public**, verifies an anonymous pull,
and smoke-tests the Supervisor Protocol (C1/C2/C3) before the release
succeeds.
