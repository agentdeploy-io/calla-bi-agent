# Calla managed edition

Use **Open agent** on your purchase. The console opens in a new tab.
Inbox lets you review pending approvals. Leads shows the engine’s stored
records. Operations shows pipeline activity. An empty inbox is normal
before data arrives. The hosted app uses a private session at the runtime
host. Never copy a marketplace cookie or token into the app.

## Before live use

The included Worker serves the UI, API and persistent lead store. The Core
service handles longer jobs. The optional self-hosted brain, standalone
Pages deployment and voice service are separate products. This archive
includes the managed console source, shared types, Edge and Core source,
SDKs and the deployed Worker bundle.

Keep sending off during setup. In deployment settings, configure the
sender and mailbox, research accounts and brand details. Restart after
changing Core settings. Check the provider connections and review a sample
lead and a draft before enabling sends. Never commit credentials. Saved
values alone do not verify a provider connection.

## Rebuild the managed console

Use Node 22.14 or newer. From the archive root run

```bash
cd calla
npm ci
npm run build
```

This compiles the shared library and the React console, then attaches the
console to the engine in bi-edge/dist/worker.mjs. The result is written to
bi-edge/dist/hosted.mjs. The original bundle is left intact. The UI build
uses only the existing engine section of a previously packaged Worker.
When publishing an updated engine, provide its ordinary ESM bundle with
the same default Worker export and Durable Object classes first.

Host the generated Worker on the authenticated runtime origin. Serve the
console at / and use same-origin /cmd routes. Keep all required bindings,
the persistent object identities and the paired Core configuration from
the release. A static file server alone cannot run this application.
