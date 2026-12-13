import type { Plugin } from 'vite'
import { pagePaths } from '../shared/page-routes.ts'

export function cloudflareAssets(): Plugin {
  return {
    name: 'cloudflare-assets',
    apply: 'build',
    applyToEnvironment: (environment) => environment.name === 'client',
    generateBundle() {
      const rules = Object.values(pagePaths)
        .filter((path) => path !== '/')
        .flatMap((path) => [`${path} / 200`, `${path}/ / 200`])
      this.emitFile({
        type: 'asset',
        fileName: '_redirects',
        source: `${rules.join('\n')}\n`,
      })
      this.emitFile({
        type: 'asset',
        fileName: '_headers',
        source: '/*.txt\n  Content-Type: text/plain; charset=utf-8\n',
      })
    },
  }
}
