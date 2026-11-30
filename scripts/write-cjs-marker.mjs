/**
 * 给 CommonJS 构建产物打上模块类型标记。
 *
 * 共享包以 ESM 为源码格式（`"type": "module"`），因此 `dist/cjs` 下需要
 * 一个 `package.json` 声明 `"type": "commonjs"`，Node 才会把 `.js` 当作 CJS 加载。
 * 这一步只在构建时执行，不产生需提交的文件。
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const target = process.argv[2]

if (!target) {
  console.error('用法：node scripts/write-cjs-marker.mjs <输出目录>')
  process.exit(1)
}

const outputDir = resolve(process.cwd(), target)

mkdirSync(outputDir, { recursive: true })
writeFileSync(
  resolve(outputDir, 'package.json'),
  `${JSON.stringify({ type: 'commonjs' }, null, 2)}\n`,
  'utf8'
)
