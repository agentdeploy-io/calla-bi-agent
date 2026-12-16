// Run AFTER the ordinary seller-side engine and hosted UI builds.
// Only the sealed Worker is uploaded. No marketplace credentials are needed.
import { readFile, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { join } from "node:path";
const root = fileURLToPath(new URL("../../../../", import.meta.url));
const dir = join(root, "calla/apps/ui/dist-hosted");
const assets = { "/": ["text/html", await readFile(join(dir, "hosted.html"), "utf8")] };
for (const name of (await readdir(join(dir, "assets"))).sort()) {
  if (!/^[\w-]+\.(css|js)$/.test(name)) throw new Error("Unexpected hosted asset: " + name);
  assets["/assets/" + name] = [name.endsWith(".js") ? "text/javascript" : "text/css",
    await readFile(join(dir, "assets", name), "utf8")];
}
for (const [, path] of assets["/"][1].matchAll(/(?:src|href)="([^"]+)"/g)) {
  if (!Object.hasOwn(assets, path)) throw new Error("Missing UI asset: " + path);
}
// Keep the prebuilt engine byte-for-byte, including its import bindings,
// DO class identities and scheduled handler. Require the exact esbuild
// export shape and fail on an incompatible engine build.
const input = await readFile(join(root, "bi-edge/dist/worker.mjs"), "utf8");
const marker = "\n/* Calla managed console */\n";
const engine = input.split(marker, 1)[0];
const source = ts.createSourceFile("worker.mjs", engine, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
const bindings = source.statements.flatMap(statement =>
  ts.isExportDeclaration(statement) && !statement.moduleSpecifier &&
  statement.exportClause && ts.isNamedExports(statement.exportClause)
    ? statement.exportClause.elements.filter(item => item.name.text === "default")
    : []);
const target = bindings[0]?.propertyName;
if (bindings.length !== 1 || !target || !ts.isIdentifier(target)) {
  throw new Error("Expected a bundled default Worker export");
}
const entry = `${marker};((engine) => {
  const assets = ${JSON.stringify(assets)};
  const forward = engine.fetch.bind(engine);
  engine.fetch = (request, env, ctx) => {
    const path = new URL(request.url).pathname;
    const asset = assets[["/inbox", "/data", "/operations"].includes(path) ? "/" : path];
    if (!asset || !["GET","HEAD"].includes(request.method)) return forward(request, env, ctx);
    return new Response(request.method === "HEAD" ? null : asset[1], { headers: {
      "Content-Type": asset[0] + "; charset=utf-8",
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'",
    } });
  };
})(${target.text});
`;
await writeFile(join(root, "bi-edge/dist/hosted.mjs"), engine + entry);
