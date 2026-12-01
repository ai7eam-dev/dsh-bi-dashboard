// Filesystem layout for dashboards, snapshots and collector scripts.
import { homedir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'

/**
 * Resolve the plugin data directory.
 * @param {object} ctx Cordis context.
 * @returns {string} Absolute data directory.
 */
export function dataDir(ctx) {
  const joinHome = ctx.get('dshHomePath')
  if (typeof joinHome === 'function') {
    try {
      return joinHome('bi-dashboard')
    } catch {
      // fall through to the environment
    }
  }
  const home = process.env.DSH_HOME || join(homedir(), '.dsh')
  return join(home, 'bi-dashboard')
}

/**
 * Is `target` inside `root`?
 * @param {string} root Absolute root directory.
 * @param {string} target Absolute path.
 * @returns {boolean}
 */
export function isInside(root, target) {
  const rel = relative(resolve(root), resolve(target))
  return rel === '' || (!rel.startsWith('..') && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))
}

/**
 * Resolve a user-supplied path and check it against the allowlist.
 * Relative paths resolve against the workspace root; the workspace and every
 * configured root are allowed, everything else is refused.
 * @param {string} input Path as written by the agent.
 * @param {{ workspace: string, allowRoots: string[] }} roots Allowlist.
 * @returns {{ ok: true, path: string } | { ok: false, reason: string }}
 */
export function resolveAllowedPath(input, roots) {
  if (typeof input !== 'string' || input.trim() === '') return { ok: false, reason: 'path is required' }
  const candidates = []
  if (isAbsolute(input)) candidates.push(resolve(input))
  else {
    if (roots.workspace) candidates.push(resolve(roots.workspace, input))
    for (const root of roots.allowRoots) candidates.push(resolve(root, input))
  }
  const allowed = [roots.workspace, ...roots.allowRoots].filter(Boolean).map((r) => resolve(r))
  for (const candidate of candidates) {
    if (allowed.some((root) => isInside(root, candidate))) return { ok: true, path: candidate }
  }
  return {
    ok: false,
    reason: `path escapes the allowed roots (${allowed.join(', ') || 'none configured'}); add its directory to allowRoots or point at a file inside the workspace`,
  }
}
