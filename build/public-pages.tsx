import { renderToStaticMarkup } from 'react-dom/server'
import type { Plugin } from 'vite'
import {
  brand,
  dividendPath,
  exampleCompanies,
  homePage,
  siteOrigin,
} from '../shared/public-pages.ts'
import { PageMetadata } from '../src/pages/PageMetadata.tsx'
import { WatchlistHeading } from '../src/features/watchlist/WatchlistIntro.tsx'
import { WatchlistTable } from '../src/features/watchlist/WatchlistTable.tsx'

export function renderSitemap() {
  const paths = [
    homePage.path,
    ...exampleCompanies.map(({ code }) => dividendPath(code)),
  ]
  const urls = paths.map(
    (path) => `  <url><loc>${siteOrigin}${path}</loc></url>`,
  )
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.join('\n')}
</urlset>
`
}

function WatchlistPreview() {
  return (
    <section
      className="watchlist-surface watchlist-preview"
      aria-label="自选公司"
    >
      <div className="watchlist-toolbar">
        <h2 className="list-heading">关注列表</h2>
        <p className="secondary">
          对比近 5 年分红，根据期望股息率查看对应的目标价格。
        </p>
      </div>
      <WatchlistTable />
      <div className="table-footer">
        <p>
          参考股息率和目标价格按上一财年已实施的税前每股现金分红计算，未作送转调整。
        </p>
        <details className="data-info">
          <summary>数据来源与计算方法</summary>
          <p>
            关注列表展示沪深北 A
            股公司最近五个完整财年的每股现金分红。同一财年多次派息，按已实施的金额合计。
          </p>
          <p>参考股息率 = 上一财年每股分红 ÷ 当前价。</p>
          <p>目标价格 = 上一财年每股分红 ÷ 期望股息率，向下取到分。</p>
          <p>
            距目标价格表示当前价还需下跌的百分比。当前价不高于未取整的目标价格时显示“已达到”。
          </p>
          <p>行情来自腾讯，分红来自东方财富。自选与设置保存在本浏览器。</p>
        </details>
      </div>
    </section>
  )
}

export function renderIndex(template: string) {
  // All SPA routes share this HTML. Only the site identity has a fixed URL.
  const website = {
    '@context': 'https://schema.org',
    '@type': 'WebSite',
    name: brand,
    alternateName: ['股息观察', 'DivWatch'],
    url: siteOrigin + homePage.path,
    inLanguage: 'zh-CN',
  }
  const head = renderToStaticMarkup(
    <>
      <PageMetadata title={homePage.title} description={homePage.description} />
      <script type="application/ld+json">{JSON.stringify(website)}</script>
    </>,
  )
  const content = renderToStaticMarkup(
    <main className="data-page watchlist-page">
      <header className="page-heading">
        <WatchlistHeading />
      </header>
      <noscript>
        <WatchlistPreview />
        请启用 JavaScript 加载分红数据和使用自选功能。
      </noscript>
    </main>,
  )
  return template
    .replace('<!--page-head-->', head)
    .replace('<!--page-content-->', content)
}

export function publicPages(): Plugin {
  return {
    name: 'public-pages',
    applyToEnvironment: (environment) => environment.name === 'client',
    generateBundle() {
      this.emitFile({
        type: 'asset',
        fileName: 'sitemap.xml',
        source: renderSitemap(),
      })
    },
    transformIndexHtml(html, context) {
      if (context.path === '/index.html') return renderIndex(html)
    },
  }
}
