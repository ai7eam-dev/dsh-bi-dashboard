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
 *
 * Relative paths always resolve against the workspace. An **empty** `allowRoots`
 * means no restriction beyond the user's own access — the harness already lets
 * the agent read these files, so refusing them here would only break the
 * feature. A non-empty list turns the check into a hard boundary: everything
 * outside the workspace and those roots is refused.
 *
 * @param {string} input Path as written by the agent.
 * @param {{ workspace: string, allowRoots: string[] }} roots Allowlist.
 * @returns {{ ok: true, path: string } | { ok: false, reason: string }}
 */
export function resolveAllowedPath(input, roots) {
  if (typeof input !== 'string' || input.trim() === '') return { ok: false, reason: 'path is required' }
  const allowRoots = Array.isArray(roots.allowRoots) ? roots.allowRoots.filter(Boolean) : []
  const paths = []
  if (isAbsolute(input)) paths.push(resolve(input))
  else {
    if (roots.workspace) paths.push(resolve(roots.workspace, input))
    for (const root of allowRoots) paths.push(resolve(root, input))
  }
  if (paths.length === 0) return { ok: false, reason: 'a relative path needs a workspace to resolve against' }
  const target = paths[0]

  if (allowRoots.length === 0) return { ok: true, path: target }

  const allowed = [roots.workspace, ...allowRoots].filter(Boolean).map((root) => resolve(root))
  if (allowed.some((root) => isInside(root, target))) return { ok: true, path: target }
  return {
    ok: false,
    reason: `path escapes the allowed roots (${allowed.join(', ')}); add its directory to allowRoots, or clear the list to allow any local path`,
  }
}
