// Script adapter: run a local collector and take its stdout as rows.
import { spawn } from 'node:child_process'
import { rowsFromText, detectFormat } from './file.js'

/**
 * Run `command` with `args` and return its stdout.
 * @param {{ command: string, args: string[], cwd: string, env: object, timeoutMs: number, maxBytes: number }} spec
 */
export function runCommand(spec) {
  return new Promise((resolve, reject) => {
    const child = spawn(spec.command, spec.args, {
      cwd: spec.cwd,
      env: { ...process.env, ...spec.env },
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    let stdout = ''
    let stderr = ''
    let bytes = 0
    let truncated = false
    let settled = false

    const finish = (fn, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      try { child.kill('SIGKILL') } catch { /* already gone */ }
      fn(value)
    }

    const timer = setTimeout(() => {
      finish(reject, new Error(`collector timed out after ${spec.timeoutMs} ms`))
    }, spec.timeoutMs)
    timer.unref?.()

    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      bytes += chunk.length
      if (bytes > spec.maxBytes) {
        truncated = true
        finish(reject, new Error(`collector output exceeded ${spec.maxBytes} bytes; write fewer rows or aggregate first`))
        return
      }
      stdout += chunk
    })
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => { stderr += chunk.slice(0, 4000) })
    child.on('error', (error) => finish(reject, error))
    child.on('close', (code) => {
      if (settled) return
      if (code !== 0) {
        const detail = stderr.trim() === '' ? '' : `: ${stderr.trim().split('\n').slice(-5).join(' | ')}`
        finish(reject, new Error(`collector exited with code ${code}${detail}`))
        return
      }
      finish(resolve, { stdout, stderr, truncated })
    })
  })
}

/**
 * @param {object} source
 * @param {{ resolvedScript: string, cwd: string, timeoutMs: number, maxBytes: number, nodePath: string }} env
 */
export async function readScriptSource(source, env) {
  const config = source.config ?? {}
  const command = config.command ?? env.nodePath
  const args = Array.isArray(config.args) ? config.args.map(String) : [env.resolvedScript]
  const result = await runCommand({
    command,
    args,
    cwd: env.cwd,
    env: { ...(config.env ?? {}), BI_DASHBOARD_SOURCE_ID: source.id },
    timeoutMs: env.timeoutMs,
    maxBytes: env.maxBytes,
  })
  const format = detectFormat({ format: config.format, path: env.resolvedScript, sample: result.stdout.slice(0, 64) })
  return { rows: rowsFromText(result.stdout, format), format, stderr: result.stderr }
}
