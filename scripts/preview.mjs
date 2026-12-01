// Build the render harness: fixture from the live data dir, then the bundle.
// Open harness/page.html in a browser (or headless Chrome) to inspect the panel.
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '..')

await import('./make-fixture.mjs')

const esbuild = join(root, 'node_modules', '.bin', process.platform === 'win32' ? 'esbuild.cmd' : 'esbuild')
execFileSync(esbuild, [
  join(root, 'harness', 'main.jsx'),
  '--bundle',
  `--outfile=${join(root, 'harness', 'app.js')}`,
  '--jsx=transform',
  '--platform=browser',
  '--format=iife',
  '--define:process.env.NODE_ENV="production"',
  '--log-level=warning',
], { stdio: 'inherit', shell: process.platform === 'win32' })

console.log(`harness ready: ${join(root, 'harness', 'page.html')}`)
