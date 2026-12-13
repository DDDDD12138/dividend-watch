import { readFileSync } from 'node:fs'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderIndex, renderSitemap } from '../build/public-pages'
import { WatchlistPage } from '../src/features/watchlist/WatchlistPage'
import { PageMetadata } from '../src/pages/PageMetadata'
import {
  brand,
  dividendPage,
  exampleCompanies,
  homePage,
  siteOrigin,
} from '../shared/public-pages'

const template = readFileSync(new URL('../index.html', import.meta.url), 'utf8')

function renderWatchlist(saved = false) {
  const preferences = JSON.stringify({
    version: 2,
    entries: [{ code: '601939', market: 'SH' }],
    expectedYield: '5.5',
    sort: 'added',
  })
  vi.stubGlobal('localStorage', {
    getItem: (key: string) =>
      saved && key === 'dividend-watch.preferences' ? preferences : null,
  })
  return renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(WatchlistPage)),
  )
}

afterEach(() => vi.unstubAllGlobals())

describe('public dividend pages', () => {
  it('keeps search copy out of the visible watchlist heading', () => {
    const html = renderIndex(template)
    expect(html).toContain(`<title>${homePage.title}</title>`)
    expect(html).toContain(
      `name="description" content="${homePage.description}"`,
    )
    expect(renderWatchlist()).toContain(
      'rel="canonical" href="https://divwatch.top/"',
    )
    const body = html.split('<body>')[1]
    expect(body).not.toContain(homePage.title)
    expect(body).not.toContain(homePage.description)
    for (const markup of [body, renderWatchlist(), renderWatchlist(true)]) {
      expect(markup).toContain('<h1>我关注的公司</h1>')
      expect(markup).toContain('看看分红是否稳定，再看看现在的价格。')
    }
  })

  it('keeps the static list preview and calculations inside noscript only', () => {
    const initial = renderIndex(template)
    const fallback = initial.match(/<noscript>[\s\S]*?<\/noscript>/)?.[0] ?? ''
    const visible = initial.replace(fallback, '')
    const empty = renderWatchlist()
    const saved = renderWatchlist(true)
    const columns = (markup: string) =>
      [...markup.matchAll(/<th scope="col"[^>]*>([^<]+)<\/th>/g)].map(
        (match) => match[1],
      )
    expect(columns(fallback)).toHaveLength(7)
    expect(columns(fallback)).toEqual(columns(saved))
    expect(fallback).toContain('上一财年每股分红 ÷ 当前价')
    expect(fallback).toContain('上一财年每股分红 ÷ 期望股息率')
    expect(fallback).toContain('行情来自腾讯，分红来自东方财富')
    expect(fallback).toContain('<tbody></tbody>')
    expect(fallback).not.toContain('<input')
    for (const html of [visible, empty, saved]) {
      expect(html).not.toContain('watchlist-preview')
      expect(html).not.toContain('数据来源与计算方法')
    }
    expect(columns(visible)).toEqual([])
    expect(columns(empty)).toEqual([])
    expect(saved).toContain('601939')
  })

  it('leaves example links out of the saved watchlist after startup', () => {
    const saved = renderWatchlist(true)
    expect(saved).toContain('href="/dividends/601939"')
    expect(saved).not.toContain('class="empty-state"')
    expect(saved).not.toContain('class="dividend-examples"')
  })

  it('lists the homepage and each public company link once in the sitemap', () => {
    const links = [
      ...renderWatchlist().matchAll(/href="(\/dividends\/\d{6})"/g),
    ]
    const urls = [...renderSitemap().matchAll(/<loc>(.*?)<\/loc>/g)].map(
      (match) => match[1],
    )
    expect(urls).toEqual([
      siteOrigin + '/',
      ...links.map((match) => siteOrigin + match[1]),
    ])
    expect(new Set(urls).size).toBe(urls.length)
  })

  it('points crawling guidance to the generated sitemap', () => {
    const readPublic = (name: string) =>
      readFileSync(new URL(`../public/${name}`, import.meta.url), 'utf8')
    expect(readPublic('robots.txt')).toContain(
      `Sitemap: ${siteOrigin}/sitemap.xml`,
    )
    const guidance = readPublic('llms.txt')
    expect(guidance).toContain(`${siteOrigin}/sitemap.xml`)
    expect(guidance).not.toContain('/dividends/')
  })

  it('only offers company links after JavaScript can open the detail view', () => {
    const initial = renderIndex(template)
    expect(initial).not.toContain('href="/dividends/')
    expect(initial).not.toContain('class="empty-state"')
    expect(initial).not.toContain('localStorage')
    const html = renderWatchlist()
    expect(html).toContain('class="empty-state"')
    expect(html).toContain('aria-label="招商银行 600036 历年分红"')
    const links = [...html.matchAll(/href="(\/dividends\/\d{6})"/g)].map(
      (match) => match[1],
    )
    expect(links).toEqual(
      exampleCompanies.map(({ code }) => `/dividends/${code}`),
    )
    expect(links).toContain('/dividends/000001')
  })

  it('publishes a single WebSite identity in the static head', () => {
    const head = renderIndex(template).split('</head>')[0]
    const scripts = [
      ...head.matchAll(
        /<script type="application\/ld\+json">(.*?)<\/script>/gs,
      ),
    ]
    expect(scripts).toHaveLength(1)
    expect(JSON.parse(scripts[0][1])).toEqual({
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: brand,
      alternateName: ['股息观察', 'DivWatch'],
      url: siteOrigin + '/',
      inLanguage: 'zh-CN',
    })
  })

  it('shares a site preview without assigning a page URL to the SPA fallback', () => {
    const html = renderIndex(template)
    expect(html).toContain(`property="og:site_name" content="${brand}"`)
    expect(html).toContain(`property="og:title" content="${homePage.title}"`)
    expect(html).toContain(
      `property="og:image" content="${siteOrigin}/icon-512.png"`,
    )
    expect(html).not.toContain('rel="canonical"')
    expect(html).not.toContain('property="og:url"')
  })

  it('keeps Open Graph metadata aligned with the current route', () => {
    for (const page of [homePage, dividendPage('600036')]) {
      const html = renderToStaticMarkup(createElement(PageMetadata, page))
      const url = siteOrigin + page.path
      expect(html).toContain(`rel="canonical" href="${url}"`)
      expect(html).toContain(`property="og:url" content="${url}"`)
      expect(html).toContain(`property="og:title" content="${page.title}"`)
      expect(html).toContain(
        `property="og:description" content="${page.description}"`,
      )
    }
  })

  it('preserves the URL while a non-example stock resolves its name', () => {
    const loading = dividendPage('601939')
    const resolved = dividendPage('601939', '建设银行')
    expect(loading.path).toBe('/dividends/601939')
    expect(loading.path).toBe(resolved.path)
    expect(resolved.title).toContain('建设银行（601939）')
  })
})
