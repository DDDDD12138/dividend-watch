import { readdirSync, readFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import {
  compressWaf,
  fileProbesFile,
  pathProbesFile,
} from '../scripts/compress-waf.ts'
import { pagePaths } from '../shared/page-routes'
import { createApp } from '../worker/app'

const fileRule = compressWaf(readFileSync(fileProbesFile, 'utf8'))
const pathRule = compressWaf(readFileSync(pathProbesFile, 'utf8'))
const companyPrefix = '/api/companies/'
const codeLength = 6

// Hono registers middleware and endpoints together. The WAF only checks paths.
const routes = createApp().routes.filter(
  ({ method, path }) =>
    (path === '/api' || path.startsWith('/api/')) &&
    !(method === 'ALL' && path === '/api/*'),
)
const paths = [...new Set(routes.map(({ path }) => path))].sort()

function group(rule: string) {
  if (!rule.startsWith('(') || !rule.endsWith(')'))
    throw new Error(`WAF 条件缺少分组括号 ${rule}`)
  return rule.slice(1, -1)
}

// Only the API clause starts with two nested groups.
const branches = group(pathRule).split(/\|\|(?=\(\()/)
if (branches.length !== 2)
  throw new Error(`请核对 ${pathProbesFile} 的路径探测和 API 分组`)
const [pathConditions, apiRule] = branches

function values(set: string) {
  return set
    .trim()
    .split(/\s+/)
    .map((item) => {
      if (!/^"\/[\w./@-]*"$/.test(item))
        throw new Error(`无法识别 WAF 路径 ${item}`)
      return item.slice(1, -1)
    })
}

// Parse every clause up front, even when an earlier one matches a sample.
function probeMatcher(conditions: string) {
  const matches = conditions.split('||').map((clause) => {
    const wildcard = clause.match(
      /^http\.request\.uri\.path wildcard "([\w./~%*@:-]+)"$/,
    )
    if (wildcard) {
      const pattern = wildcard[1].replaceAll('.', '\\.').replaceAll('*', '.*')
      const matcher = new RegExp(`^${pattern}$`, 'i')
      return (path: string) => matcher.test(path)
    }
    const exact = clause.match(
      /^lower\(http\.request\.uri\.path\) in \{([^}]+)\}$/,
    )
    if (exact) {
      const blocked = values(exact[1])
      return (path: string) => blocked.includes(path.toLowerCase())
    }
    throw new Error(`请为 WAF 的新条件补充检查 ${clause}`)
  })
  return (path: string) => matches.some((match) => match(path))
}

// Keep the variable sets separate from the API scope and digit checks.
function allowedPaths(rule: string) {
  const start = companyPrefix.length
  const end = start + codeLength
  const fixed = rule.match(/http\.request\.uri\.path in \{([^}]+)\}/)?.[1]
  const suffixes = rule.match(
    /substring\(http\.request\.uri\.path,\d+\) in \{([^}]+)\}/,
  )?.[1]
  if (!fixed || !suffixes)
    throw new Error(
      `无法读取 ${pathProbesFile} 中的 API 路径集合，请核对规则结构。`,
    )

  // The complete suffix must start at byte 21, so all six bytes must exist.
  const expected = `((http.request.uri.path eq "/api" or starts_with(http.request.uri.path, "/api/"))
    and not (
      http.request.uri.path in {${fixed}}
      or (
        starts_with(http.request.uri.path, "${companyPrefix}")
        and substring(http.request.uri.path, ${end}) in {${suffixes}}
        and trim(substring(http.request.uri.path, ${start}, ${end}), "0123456789") eq ""
      )
    ))`
  expect(rule, `请核对 ${pathProbesFile} 的路径范围和六位代码校验`).toBe(
    compressWaf(expected),
  )
  return [
    ...values(fixed),
    ...values(suffixes).map((suffix) => `${companyPrefix}:code${suffix}`),
  ].sort()
}

describe('Cloudflare WAF', () => {
  const files = probeMatcher(group(fileRule))
  const probes = probeMatcher(pathConditions)

  it.each([
    [fileProbesFile, fileRule],
    [pathProbesFile, pathRule],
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
        `请同步 ${pathProbesFile} 与 Cloudflare 控制台的应用路径与 API 探测规则。`,
      ]
        .filter(Boolean)
        .join('\n'),
    ).toEqual(paths)
  })

  it('blocks file probes', () => {
    const examples = [
      '/app/.ENV.local',
      '/.git/config',
      '/.config/app',
      '/index.php',
      '/.credentials',
      '/.secrets',
      '/.dockerenv',
      '/.flaskenv',
      '/.ftpconfig',
      '/%2F.env.production',
      '/%2f.aws%2Fcredentials',
      '/%252eenv',
      '/%252Egit-credentials',
      '/%252egit/config',
      '/certificates/divwatch.top.PFX',
      '/GoogleService-Info.plist',
      '/static/config.js',
      '/js/env.js',
      '/runtime-env.js',
      '/runtime-config.js',
      '/assets/env.js.map',
      '/assets/index-example.css.map',
      '/assets/site.map',
      '/app.MAP',
      '/aws-exports.js',
    ]
    for (const path of examples) expect(files(path), path).toBe(true)
  })

  it('blocks application path probes', () => {
    const examples = [
      '/ADMIN',
      '/admin/users',
      '/blog/wp-content/test',
      '/prod.env',
      '/.kube/config',
      '/DEBUG/vars',
      '/old/',
      '/var/run/secrets/kubernetes.io/serviceaccount/token',
      '/s3/bucket',
      '/graphql',
      '/api-docs/',
      '/v2/api-docs',
      '/v3/api-docs',
      '/@vite/client',
      '/@id/__vite-browser-external:NxTest',
      '/cgi-bin',
      '/cgi-bin/',
      '/backup',
      '/backup/',
      '/install',
      '/components/com_newsfeeds/models/',
      '/theme/test/js/vendor.js',
    ]
    for (const path of examples) expect(probes(path), path).toBe(true)
  })

  it('keeps APIs, pages and public assets clear of all probe conditions', () => {
    const samples = [
      ...paths.map((path) => path.replace(':code', '000001')),
      ...Object.values(pagePaths).map((path) =>
        path.replace(':code', '000001'),
      ),
      ...readdirSync('public', { recursive: true, withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map(
          ({ parentPath, name }) =>
            '/' +
            relative('public', join(parentPath, name)).split(sep).join('/'),
        ),
      '/sitemap.xml',
      '/dividends/000001/',
      '/dividends/abc',
      '/cdn-cgi/rum',
      '/cdn-cgi/trace',
      '/.well-known/security.txt',
      '/assets/index-example.js',
      '/assets/index-example.css',
      '/assets/config-example.js',
      '/assets/environment.js',
      '/assets/env.js.svg',
      '/assets/index-example.js.map.svg',
      '/assets/logo%2Fsmall.svg',
      '/assets/secretariat.js',
      '/graphql-guide',
      '/account',
      '/docs/',
      '/.well-known/acme-challenge/example',
      '/old/news',
      '/assets/secrets.js.svg',
      '/@id/example',
      '/v3/api-docs-guide',
    ]
    for (const path of samples) {
      expect(files(path) || probes(path), path).toBe(false)
    }
  })
})

describe('WAF compression', () => {
  it('preserves strings, escapes and set separators', () => {
    const quoted = String.raw`"a  and \"b\" || (x,  y) \\ or"`
    const source = `(
      http.request.uri.path eq ${quoted}
      and not (
        substring(http.request.uri.path, 15, 16) in {
          "0"
          "1"
        }
        or http.request.uri.path wildcard "*/.env*"
      )
    )`
    expect(compressWaf(source)).toBe(
      `(http.request.uri.path eq ${quoted}&&!(substring(http.request.uri.path,15,16) in {"0" "1"}||http.request.uri.path wildcard "*/.env*"))`,
    )
  })

  it.each([fileRule, pathRule])('keeps single-line output stable', (rule) => {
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
