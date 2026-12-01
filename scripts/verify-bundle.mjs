// Verify the artifact the host actually serves: start a static server, load
// lib/client.js through the module-loader contract in headless Chrome, and fail
// unless the panel mounts.
//
// This is the closest a machine can get to "does the plugin work in the app"
// without driving the user's window.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.HARNESS_PORT ?? 7799)
const chrome = [
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((path) => existsSync(path))

if (chrome === undefined) {
  console.error('verify:bundle needs Chrome or Edge; none of the usual paths exist')
  process.exit(2)
}

const server = spawn(process.execPath, [join(root, 'scripts', 'serve-harness.mjs')], {
  env: { ...process.env, HARNESS_PORT: String(port) },
  stdio: 'ignore',
})
const stop = () => { try { server.kill() } catch { /* already gone */ } }
process.on('exit', stop)

await new Promise((resolve) => setTimeout(resolve, 800))

const url = `http://127.0.0.1:${port}/harness/bundle.html`
const html = await new Promise((resolve, reject) => {
  const child = spawn(chrome, [
    '--headless=new', '--disable-gpu', '--virtual-time-budget=6000',
    '--dump-dom', url,
  ])
  let out = ''
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (chunk) => { out += chunk })
  child.on('error', reject)
  child.on('close', () => resolve(out))
})

const report = /<div id="report"[^>]*>([\s\S]*?)<\/div>/.exec(html)?.[1]?.trim() ?? '(no report)'
const cards = (html.match(/class="bid-card"/g) ?? []).length
const tabs = (html.match(/role="tab"/g) ?? []).length
console.log(report)
console.log(`\ncards: ${cards}  tabs: ${tabs}`)

const ok = report.includes('ok  panel mounted') && !report.startsWith('FAIL') && cards > 0
stop()
process.exit(ok ? 0 : 1)
