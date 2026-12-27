// Copy the Basic Pitch model from node_modules into public/basic-pitch-model/
// (gitignored by design; regenerate after install with: npm run setup:model).
import { copyFileSync, existsSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const srcDir = join(root, 'node_modules', '@spotify', 'basic-pitch', 'model')
const dstDir = join(root, 'public', 'basic-pitch-model')

for (const f of ['model.json', 'group1-shard1of1.bin']) {
  const src = join(srcDir, f)
  if (!existsSync(src)) {
    console.error(`missing ${src} — run install first`)
    process.exit(1)
  }
  mkdirSync(dstDir, { recursive: true })
  copyFileSync(src, join(dstDir, f))
  console.log(`copied ${f}`)
}
