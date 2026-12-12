import { siteOrigin } from '../../shared/public-pages.ts'

export function PageMetadata({
  title,
  description,
  path,
  noIndex,
}: {
  title: string
  description: string
  path?: string
  noIndex?: boolean
}) {
  return (
    <>
      <title>{title}</title>
      <meta name="description" content={description} />
      {path && <link rel="canonical" href={siteOrigin + path} />}
      {noIndex && <meta name="robots" content="noindex" />}
    </>
  )
}
