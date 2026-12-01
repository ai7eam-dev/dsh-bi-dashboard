// Tiny static server for the render harness: same-origin scripts give real
// stack traces, which file:// cannot.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const port = Number(process.env.HARNESS_PORT ?? 7788)
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json' }

createServer(async (request, response) => {
  const url = new URL(request.url, 'http://localhost')
  const path = normalize(join(root, decodeURIComponent(url.pathname)))
  if (!path.startsWith(root)) { response.writeHead(403).end(); return }
  try {
    const body = await readFile(path)
    response.writeHead(200, { 'content-type': types[extname(path)] ?? 'application/octet-stream', 'cache-control': 'no-store' })
    response.end(body)
  } catch {
    response.writeHead(404).end('not found')
  }
}).listen(port, '127.0.0.1', () => console.log(`harness: http://127.0.0.1:${port}/harness/page.html`))
