// The plugin market reads screenshots.json from the repository root: 1–8
// relative image paths (png/jpg/webp). Declaring more than 8, or a path that
// does not exist, drops the whole declaration and the market card falls back to
// "no screenshots" — which is exactly what happened before this guard existed.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, isAbsolute, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

function looksLikeImage(buffer) {
  const png = buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
  const jpeg = buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff
  const webp = buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP'
  return png || jpeg || webp
}

test('screenshots.json is a valid 1-8 image storefront declaration', async () => {
  const list = JSON.parse(await readFile(join(root, 'screenshots.json'), 'utf8'))
  assert.ok(Array.isArray(list), 'screenshots.json is a JSON array of relative paths')
  assert.ok(list.length >= 1, 'at least one screenshot')
  assert.ok(list.length <= 8, `at most 8 screenshots (got ${list.length}); the market drops the whole declaration above 8`)
  for (const entry of list) {
    assert.equal(typeof entry, 'string', 'every entry is a path string')
    assert.ok(!isAbsolute(entry) && !entry.startsWith('/') && !entry.includes('..'), `${entry} stays inside the repository`)
    assert.match(entry, /\.(png|jpe?g|webp)$/i, `${entry} has a raster image extension`)
    const buffer = await readFile(join(root, entry))
    assert.ok(buffer.length > 0, `${entry} is not empty`)
    assert.ok(looksLikeImage(buffer), `${entry} is a real png/jpeg/webp file`)
  }
})

test('screenshots.json only points at files shipped or reachable from the repo', async () => {
  const list = JSON.parse(await readFile(join(root, 'screenshots.json'), 'utf8'))
  const duplicates = list.filter((entry, index) => list.indexOf(entry) !== index)
  assert.deepEqual(duplicates, [], 'no duplicate screenshots')
})
