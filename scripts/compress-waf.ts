import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'

export const fileProbesFile = 'cloudflare/waf/block-file-probes.txt'
export const pathProbesFile = 'cloudflare/waf/block-path-and-api-probes.txt'
const outputDir = 'cloudflare/waf/dist'
const operators = new Map([
  ['and', '&&'],
  ['or', '||'],
  ['not', '!'],
])

// Tokenize only the syntax used by our two rules. Never rewrite a quoted value.
export function compressWaf(source: string) {
  const tokens = /"(?:\\[^\r\n]|[^"\\\r\n])*"|[\w.]+|&&|\|\||[!(),{}]|(\S)/gu
  let result = ''
  let previous = ''
  for (const [raw, unsupported] of source.matchAll(tokens)) {
    if (raw === '"' || (raw.startsWith('"') && previous === 'r')) {
      throw new Error('WAF 字符串未闭合或使用了不支持的原始字符串')
    }
    if (unsupported) {
      throw new Error(`WAF 压缩暂不支持符号 ${raw}`)
    }
    const token = operators.get(raw) ?? raw
    if (
      previous &&
      !['(', '{', ',', '&&', '||', '!'].includes(previous) &&
      !['(', ')', '}', ',', '&&', '||'].includes(token)
    )
      result += ' '
    result += token
    previous = token
  }
  return result
}

if (import.meta.main) {
  const rules = [pathProbesFile, fileProbesFile].map((file) => {
    const source = readFileSync(file, 'utf8').trim()
    const compressed = compressWaf(source)
    if (!compressed || compressed.length > 4096) {
      throw new Error(
        `${file} 压缩后为 ${compressed.length} 字符，须在 1 到 4096 之间`,
      )
    }
    return { file, source, compressed }
  })

  mkdirSync(outputDir, { recursive: true })
  for (const { file, source, compressed } of rules) {
    const output = join(outputDir, basename(file))
    writeFileSync(output, compressed)
    console.log(
      `${output}  ${source.length} → ${compressed.length} / 4096 字符`,
    )
  }
  console.log('请复制生成的单行表达式，手动同步到 Cloudflare 控制台。')
}
