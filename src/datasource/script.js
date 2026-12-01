// Script adapter: run a local collector and take its stdout as rows.
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { dirname, isAbsolute } from 'node:path'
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
    child.on('error', (error) => finish(reject, new Error(`${error.message} (command: ${spec.command}, cwd: ${spec.cwd})`)))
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
 * @param {{ resolvedScript: string, cwd?: string, workspace?: string, timeoutMs: number, maxBytes: number, nodePath: string }} env
 */
export async function readScriptSource(source, env) {
  const config = source.config ?? {}

  // A missing script or a missing cwd both surface from spawn as a bare ENOENT on
  // the command, which sends the reader hunting in the wrong direction.
  if (!existsSync(env.resolvedScript)) {
    throw new Error(
      `collector script not found: ${env.resolvedScript}` +
      (isAbsolute(env.resolvedScript) ? '' : ` (relative paths resolve against ${env.workspace ?? 'the host working directory'}; pass an absolute scriptPath)`) +
      ` — set config.scriptPath to the file the agent wrote`,
    )
  }
  const command = config.command ?? env.nodePath
  if (config.command !== undefined && !existsSync(config.command)) {
    throw new Error(`collector command not found: ${config.command} — check config.command or omit it to run the script with DSH's own Node`)
  }

  const candidates = [config.cwd, dirname(env.resolvedScript), env.workspace, process.cwd()].filter((dir) => typeof dir === 'string' && dir !== '')
  const cwd = candidates.find((dir) => existsSync(dir))
  if (cwd === undefined) throw new Error(`no usable working directory for the collector (tried ${candidates.join(', ') || 'nothing'})`)

  const args = Array.isArray(config.args) ? config.args.map(String) : [env.resolvedScript]
  const result = await runCommand({
    command,
    args,
    cwd,
    env: { ...(config.env ?? {}), BI_DASHBOARD_SOURCE_ID: source.id },
    timeoutMs: env.timeoutMs,
    maxBytes: env.maxBytes,
  })
  const format = detectFormat({ format: config.format, path: env.resolvedScript, sample: result.stdout.slice(0, 64) })
  return { rows: rowsFromText(result.stdout, format), format, stderr: result.stderr }
}
