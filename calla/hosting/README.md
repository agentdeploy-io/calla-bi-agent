# Purchased Calla

Use a separate application Worker, workflow, Fly brain and volume per purchase. Keep the existing BI engine and crawler attached to that purchase. The application requires an AgentDeploy gate with private service bindings. A plain hybrid manifest alone does not provision this extra infrastructure.

From the calla workspace, build the existing console and Edge source into a clean directory outside the checkout.

```sh
npm ci
npm run build -w @calla/shared
out=$(mktemp -d)
npm run build -w @calla/ui -- --outDir "$out/ui" --sourcemap false
(cd apps/edge && ../../node_modules/.bin/wrangler deploy --dry-run --outdir "$out/edge")
node_modules/.bin/esbuild apps/ui/src/constants/agents.ts --format=esm --bundle --platform=browser --outfile="$out/metadata.mjs"
node hosting/build.mjs "$out/ui" "$out/edge/index.js" "$out/metadata.mjs" "$out/app"
cp hosting/wrangler.example.json "$out/app/wrangler.jsonc"
```

Set the Worker, workflow and engine names and the two HTTPS origins for this purchase. Keep public routes disabled. Use Worker secrets for APP_KEY, CALLA_EDGE_TOKEN and BRAIN_SERVICE_TOKEN. The first is shared with the trusted gate, the second with the gate and brain for restricted callbacks, and the last with the brain as CALLA_TOKEN. Use ENGINE_EVENTS=disabled only with engines older than 1.0.4.

The brain uses hosting/brain.fly.toml with a unique app name, a private network, one calla_data volume and one machine. Supply CALLA_PURCHASE_ONLY=1, CALLA_EDGE_URL pointing to the purchase gate's /__ad_callbacks path, the two brain secrets above, and the LLM settings from the brain configuration. Do not copy developer environment files or marketplace credentials. Verify uncredentialed calls to /config/modules return 401 and the service can wake from stop before enabling the application binding.
