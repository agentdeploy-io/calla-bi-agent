// Stage only tracked managed edition sources in a new directory.
// A separate lock keeps the hosted build independent of the standalone
// brain, local orchestrator, voice server and Pages deployment toolchain.
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
if (!process.argv[2]) throw new Error('Provide a fresh output directory')
const out = resolve(process.argv[2])
mkdirSync(out)
const files = execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0')
function copy(file, target = file) {
  mkdirSync(dirname(join(out, target)), { recursive: true })
  copyFileSync(join(root, file), join(out, target))
}
for (const file of files) {
  if (/^(bi-core|bi-edge|core-sdk|edge-sdk)\//.test(file) ||
      /^calla\/(shared|apps\/ui\/src)\//.test(file)) copy(file)
}
copy('managed-console/README.md', 'README.md')
for (const name of ['package.json', 'package-lock.json']) copy('managed-console/' + name, 'calla/' + name)
copy('calla/tsconfig.base.json')
for (const file of ['tsconfig.json', 'hosted.html', 'vite.hosted.mjs', 'tailwind.config.cjs',
  'postcss.config.cjs', 'scripts/bundle-hosted.mjs']) copy('calla/apps/ui/' + file)
copy('bi-edge/dist/worker.mjs')
