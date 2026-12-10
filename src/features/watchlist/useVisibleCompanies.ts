import { useState } from 'react'

// Follow preferences are saved immediately; the covered list applies them on return.
export function useVisibleCompanies(
  companies: { codes: string[]; symbolByCode: ReadonlyMap<string, string> },
  overviewOpen: boolean,
) {
  const [visible, setVisible] = useState(companies)
  if (!overviewOpen && visible !== companies) {
    setVisible(companies)
    return companies
  }
  return visible
}
