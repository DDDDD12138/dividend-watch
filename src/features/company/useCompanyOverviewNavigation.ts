import { useCallback } from 'react'
import { useLocation, useNavigate } from 'react-router'

export function useCompanyOverviewNavigation() {
  const location = useLocation()
  const navigate = useNavigate()
  const searchParams = new URLSearchParams(location.search)
  const requestedCompany = searchParams.get('company')
  const overviewCode =
    requestedCompany && /^\d{6}$/.test(requestedCompany)
      ? requestedCompany
      : null
  // Opening or closing the overview leaves the list's query unchanged.
  searchParams.delete('company')
  const listSearch = searchParams.toString()
  const openOverview = useCallback(
    (code: string) => {
      const next = new URLSearchParams(listSearch)
      next.set('company', code)
      navigate(
        { search: next.toString() },
        { state: { overviewFromList: true } },
      )
    },
    [listSearch, navigate],
  )
  function closeOverview() {
    if (location.state?.overviewFromList === true) {
      navigate(-1)
    } else {
      // A directly opened URL has no list entry to go back to.
      navigate({ search: listSearch }, { replace: true })
    }
  }
  return { overviewCode, openOverview, closeOverview }
}
