import { pagePaths } from './page-routes.ts'

export const siteOrigin = 'https://divwatch.top'
export const brand = '股息观察 DivWatch'

export function dividendPath(code: string) {
  return pagePaths.dividends.replace(':code', code)
}

export const exampleCompanies = [
  { code: '600036', name: '招商银行' },
  { code: '600900', name: '长江电力' },
  { code: '601088', name: '中国神华' },
  { code: '000333', name: '美的集团' },
  { code: '600519', name: '贵州茅台' },
  { code: '000001', name: '平安银行' },
]

export const homePage = {
  title: `${brand}｜A 股分红与股息率对比`,
  description:
    '关注你感兴趣的 A 股公司，对比近 5 年分红和参考股息率，根据期望股息率查看对应的目标价格。',
  path: pagePaths.home,
}

export function dividendPage(code: string, name?: string) {
  const company =
    name ?? exampleCompanies.find((item) => item.code === code)?.name
  const label = company ? `${company}（${code}）` : code
  return {
    title: `${label} 历史分红与股息率｜${brand}`,
    description: `查看${label}的历年每股现金分红、单次派息记录与分红比例，按当前股价或各年末股价比较股息率。`,
    path: dividendPath(code),
  }
}
