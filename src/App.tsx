import { BrowserRouter, Route, Routes } from 'react-router'
import { pagePaths } from '../shared/page-routes'
import { WatchlistPage } from './features/watchlist/WatchlistPage'
import { DividendsPage } from './features/dividends/DividendsPage'
import { NotFoundPage } from './pages/NotFoundPage'
import { PageMetadata } from './pages/PageMetadata'
import './pages/not-found.css'

function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path={pagePaths.home} element={<WatchlistPage />} />
        <Route path={pagePaths.dividends} element={<DividendsPage />} />
        <Route
          path="*"
          element={
            <>
              <PageMetadata
                noIndex
                title="页面不存在 · 股息观察"
                description="请检查地址或返回首页。"
              />
              <NotFoundPage />
            </>
          }
        />
      </Routes>
    </BrowserRouter>
  )
}
export default App
