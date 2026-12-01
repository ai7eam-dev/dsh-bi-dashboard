// Build the browser half: one CommonJS bundle wrapped in the DSH module-loader contract.
import { build } from 'esbuild'
import { mkdir, writeFile } from 'node:fs/promises'

const OUT = 'lib/client.js'

const result = await build({
  entryPoints: ['src/client/index.jsx'],
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'browser',
  jsx: 'transform',
  target: ['chrome110', 'safari16'],
  // React comes from the browser module table; the loader hands it to the factory.
  external: ['react', 'react-dom'],
  minify: true,
  legalComments: 'none',
  logLevel: 'warning',
})

const code = result.outputFiles[0].text
const banner = '/* dsh-bi-dashboard client bundle */'
const wrapped = `${banner}
window.__ModuleLoader__.load({ id: 'dsh-bi-dashboard', factory: function (require) {
var module = { exports: {} }; var exports = module.exports;
${code}
;return module.exports;
}});
`

await mkdir('lib', { recursive: true })
await writeFile(OUT, wrapped)
console.log(`built ${OUT} (${(wrapped.length / 1024).toFixed(0)} KiB)`)
