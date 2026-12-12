import type { ReactNode } from 'react'

export function WatchlistTable({ children }: { children?: ReactNode }) {
  return (
    <table className="stock-table" aria-label="A 股自选公司分红与股息率对比">
      <colgroup>
        <col className="col-company" />
        <col className="col-trend" />
        <col className="col-dividend" />
        <col />
        <col />
        <col className="col-target" />
        <col className="col-gap" />
      </colgroup>
      <thead>
        <tr>
          <th scope="col">公司</th>
          <th scope="col">近 5 年分红 · 已实施合计</th>
          <th scope="col">上一财年分红</th>
          <th scope="col">当前价</th>
          <th scope="col">参考股息率</th>
          <th scope="col" className="target-cell">
            目标价格
          </th>
          <th scope="col">距目标价格</th>
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  )
}
