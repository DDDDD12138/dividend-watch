import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { apiFile, compressWaf, scannerFile } from '../scripts/compress-waf.ts'
import { createApp } from '../worker/app'

const apiRule = compressWaf(readFileSync(apiFile, 'utf8'))
const scannerRule = compressWaf(readFileSync(scannerFile, 'utf8'))
const companyPrefix = '/api/companies/'
const codeLength = 6

// Hono registers middleware and endpoints together. The WAF only checks paths.
const routes = createApp().routes.filter(
  ({ method, path }) =>
    (path === '/api' || path.startsWith('/api/')) &&
    !(method === 'ALL' && path === '/api/*'),
)
const paths = [...new Set(routes.map(({ path }) => path))].sort()

function values(set: string) {
  return set
    .trim()
    .split(/\s+/)
    .map((item) => {
      if (!/^"\/[\w./-]*"$/.test(item))
        throw new Error(`无法识别 WAF 路径 ${item}`)
      return item.slice(1, -1)
    })
}

// Keep the two variable sets separate from the fixed host, prefix and digit checks.
function allowedPaths(rule: string) {
  const start = companyPrefix.length
  const end = start + codeLength
  const fixed = rule.match(/http\.request\.uri\.path in \{([^}]+)\}/)?.[1]
  const suffixes = rule.match(
    /substring\(http\.request\.uri\.path,\d+\) in \{([^}]+)\}/,
  )?.[1]
  if (!fixed || !suffixes)
    throw new Error(`无法读取 ${apiFile} 中的路径集合，请核对规则结构。`)

  const digits = Array.from(
    { length: codeLength },
    (_, i) =>
      `and substring(http.request.uri.path, ${start + i}, ${start + i + 1}) in {"0" "1" "2" "3" "4" "5" "6" "7" "8" "9"}`,
  ).join('\n')
  const expected = `(http.host eq "divwatch.top"
    and (http.request.uri.path eq "/api" or starts_with(http.request.uri.path, "/api/"))
    and not (
      http.request.uri.path in {${fixed}}
      or (
        starts_with(http.request.uri.path, "${companyPrefix}")
        and substring(http.request.uri.path, ${end}) in {${suffixes}}
        ${digits}
      )
    ))`
  expect(rule, `请核对 ${apiFile} 的域名、路径范围和六位代码校验`).toBe(
    compressWaf(expected),
  )
  return [
    ...values(fixed),
    ...values(suffixes).map((suffix) => `${companyPrefix}:code${suffix}`),
  ].sort()
}

describe('Cloudflare WAF', () => {
  it.each([
    [apiFile, apiRule],
    [scannerFile, scannerRule],
  ])('%s fits the expression limit after compression', (_, rule) => {
    expect(rule.length).toBeGreaterThan(0)
    expect(rule.length).toBeLessThanOrEqual(4096)
  })

  it('allows exactly the registered API paths', () => {
    for (const path of paths) {
      expect(path, `新增路由 ${path} 需要同步调整 WAF 路径校验`).toMatch(
        /^\/api(?:\/companies\/:code)?(?:\/[\w.-]+)*$/,
      )
    }
    const allowed = allowedPaths(apiRule)
    const missing = paths.filter((path) => !allowed.includes(path))
    const stale = allowed.filter((path) => !paths.includes(path))
    expect(
      allowed,
      [
        missing.length && `WAF 尚未放行 ${missing.join('、')}`,
        stale.length && `WAF 仍在放行已移除的路径 ${stale.join('、')}`,
        `请同步 ${apiFile} 与 Cloudflare 控制台的 Block Invalid API Paths 规则。`,
      ]
        .filter(Boolean)
        .join('\n'),
    ).toEqual(paths)
  })

  it('keeps API paths clear of the scanner blocklist', () => {
    const samples = paths.map((path) => path.replace(':code', '000001'))
    expect(scannerRule).toMatch(/^\([\s\S]+\)$/)
    for (const clause of scannerRule.slice(1, -1).split('||')) {
      const wildcard = clause
        .trim()
        .match(/^http\.request\.uri\.path wildcard "([\w./~*-]+)"$/)
      const exact = clause
        .trim()
        .match(/^lower\(http\.request\.uri\.path\) in \{([^}]+)\}$/)
      if (wildcard) {
        const pattern = wildcard[1].replaceAll('.', '\\.').replaceAll('*', '.*')
        const matcher = new RegExp(`^${pattern}$`, 'i')
        expect(
          samples.filter((path) => matcher.test(path)),
          clause,
        ).toEqual([])
      } else if (exact) {
        const blocked = values(exact[1])
        expect(
          samples.filter((path) => blocked.includes(path.toLowerCase())),
          clause,
        ).toEqual([])
      } else {
        throw new Error(`请为 ${scannerFile} 的新条件补充检查 ${clause}`)
      }
    }
  })
})

describe('WAF compression', () => {
  it('preserves strings, escapes and set separators', () => {
    const quoted = String.raw`"a  and \"b\" || (x,  y) \\ or"`
    const source = `(
      http.host eq ${quoted}
      and not (
        substring(http.request.uri.path, 15, 16) in {
          "0"
          "1"
        }
        or http.request.uri.path wildcard "*/.env*"
      )
    )`
    expect(compressWaf(source)).toBe(
      `(http.host eq ${quoted}&&!(substring(http.request.uri.path,15,16) in {"0" "1"}||http.request.uri.path wildcard "*/.env*"))`,
    )
  })

  it.each([apiRule, scannerRule])('keeps single-line output stable', (rule) => {
    expect(rule).not.toMatch(/[\r\n]/)
    expect(compressWaf(rule)).toBe(rule)
  })

  it.each(['"unfinished', '"two\nlines"', 'r"raw"', '# comment'])(
    'rejects malformed or unsupported input %j',
    (source) => {
      expect(() => compressWaf(source)).toThrow()
    },
  )
})
