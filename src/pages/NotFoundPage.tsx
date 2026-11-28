import { pagePaths } from '../../shared/page-routes.ts'

export function NotFoundPage() {
  return (
    <main className="not-found-page">
      <h1>页面不存在</h1>
      <p>你访问的页面不存在，请检查地址或返回首页。</p>
      <a href={pagePaths.home}>返回首页</a>
    </main>
  )
}
