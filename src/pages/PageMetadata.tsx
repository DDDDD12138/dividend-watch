import { brand, siteOrigin } from '../../shared/public-pages.ts'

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
  const url = path && siteOrigin + path
  return (
    <>
      <title>{title}</title>
      <meta name="description" content={description} />
      {url && <link rel="canonical" href={url} />}
      {noIndex ? (
        <meta name="robots" content="noindex" />
      ) : (
        <>
          <meta property="og:type" content="website" />
          <meta property="og:site_name" content={brand} />
          <meta property="og:locale" content="zh_CN" />
          <meta property="og:title" content={title} />
          <meta property="og:description" content={description} />
          <meta property="og:image" content={siteOrigin + '/icon-512.png'} />
          <meta property="og:image:alt" content={brand} />
          {url && <meta property="og:url" content={url} />}
        </>
      )}
    </>
  )
}
