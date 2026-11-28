import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import type { Plugin } from 'vite'
import { NotFoundPage } from '../src/pages/NotFoundPage.tsx'

export function prerenderNotFound(): Plugin {
  return {
    name: 'prerender-not-found',
    applyToEnvironment: (environment) => environment.name === 'client',
    transformIndexHtml(html, context) {
      if (context.path !== '/404.html') return
      return html.replace(
        '<!--not-found-page-->',
        renderToStaticMarkup(createElement(NotFoundPage)),
      )
    },
  }
}
