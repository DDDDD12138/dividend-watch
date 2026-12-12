import { Link } from 'react-router'
import {
  brand,
  dividendPath,
  exampleCompanies,
} from '../../../shared/public-pages.ts'

export function WatchlistHeading() {
  return (
    <>
      <p className="eyebrow">{brand}</p>
      <h1>我关注的公司</h1>
      <p className="secondary">看看分红是否稳定，再看看现在的价格。</p>
    </>
  )
}

export function DividendExamples() {
  return (
    <nav className="dividend-examples" aria-label="公司历年分红">
      <h2>随便看看</h2>
      <div>
        {exampleCompanies.map(({ code, name }) => (
          <Link
            key={code}
            to={dividendPath(code)}
            aria-label={`${name} ${code} 历年分红`}
          >
            {name}
            <span>{code}</span>
          </Link>
        ))}
      </div>
    </nav>
  )
}
