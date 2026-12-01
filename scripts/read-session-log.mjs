// Read a DSH session log (append-only, one zstd frame per write) and print the
// dashboard-related events. Multi-frame: Node's decompressors stop after the
// first frame, so the buffer is split on the zstd magic and each frame decoded.
import { readFileSync } from 'node:fs'
import { zstdDecompressSync } from 'node:zlib'

const MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])

export function decodeFrames(buffer) {
  const starts = []
  let at = buffer.indexOf(MAGIC, 0)
  while (at !== -1) {
    starts.push(at)
    at = buffer.indexOf(MAGIC, at + 4)
  }
  if (starts.length === 0) return buffer.toString('utf8')
  const chunks = []
  for (let index = 0; index < starts.length; index += 1) {
    const begin = starts[index]
    const end = index + 1 < starts.length ? starts[index + 1] : buffer.length
    try {
      chunks.push(zstdDecompressSync(buffer.subarray(begin, end)).toString('utf8'))
    } catch {
      // A frame boundary that was really compressed data: fold it into the next one.
      if (index + 1 < starts.length) {
        starts[index + 1] = begin
      }
    }
  }
  return chunks.join('')
}

if (process.argv[1]?.endsWith('read-session-log.mjs')) {
  const file = process.argv[2]
  const needle = process.argv[3] ?? 'dashboard_'
  const text = decodeFrames(readFileSync(file))
  const records = text.split('\n').filter((line) => line.trim().startsWith('{'))

  let shown = 0
  for (const line of records) {
    let event
    try {
      event = JSON.parse(line)
    } catch {
      continue
    }
    const blob = JSON.stringify(event)
    if (!blob.includes(needle)) continue
    shown += 1
    const data = event.data ?? {}
    console.log(`\n[seq ${event.seq ?? '?'}] ${event.type ?? '?'}`)
    if (data.name) console.log(`  tool: ${data.name}`)
    for (const key of ['args', 'input', 'result', 'value', 'content', 'text']) {
      if (data[key] !== undefined) console.log(`  ${key}: ${JSON.stringify(data[key]).slice(0, 900)}`)
    }
    if (!['args', 'input', 'result', 'value', 'content', 'text'].some((k) => data[k] !== undefined)) {
      console.log(`  data: ${JSON.stringify(data).slice(0, 500)}`)
    }
  }
  console.log(`\n--- ${shown} matching records of ${records.length}`)
}
