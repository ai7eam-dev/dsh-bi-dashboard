// Build the render harness: fixture from the live data dir, then the bundle.
// Open harness/page.html in a browser (or headless Chrome) to inspect the panel.
// Uses the esbuild JS API so no shell quoting can corrupt the defines.
import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

await import('./make-fixture.mjs')

await build({
  entryPoints: [join(root, 'harness', 'main.jsx')],
  bundle: true,
  outfile: join(root, 'harness', 'app.js'),
  jsx: 'transform',
  platform: 'browser',
  format: 'iife',
  define: { 'process.env.NODE_ENV': '"production"' },
  logLevel: 'warning',
})

console.log(`harness ready: ${join(root, 'harness', 'page.html')}`)
