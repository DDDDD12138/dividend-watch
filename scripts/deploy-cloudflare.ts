import { execFileSync } from 'node:child_process'

execFileSync('pnpm', ['waf:check'], { stdio: 'inherit' })
console.log(
  'WAF 检查仅覆盖本地文件。规则有变化时，请手动同步到 Cloudflare 控制台。',
)

const message = execFileSync('git', ['log', '-1', '--format=%h %s'], {
  encoding: 'utf8',
}).trim()

// A service binding requires the target Worker to exist on first deploy.
for (const worker of ['dividend_watch_summaries', 'dividend_watch']) {
  execFileSync(
    'wrangler',
    [
      'deploy',
      '--config',
      `dist/${worker}/wrangler.json`,
      '--message',
      message,
      ...process.argv.slice(2),
    ],
    { stdio: 'inherit' },
  )
}
