import type { MouseEvent } from 'react'

type FooterProps = { showPhotoCredits: boolean; navigate: (path: string) => void }

const photoCredits = [
  { title: 'Rice Cooker', creator: 'alex.shultz', source: '98288842@N00/40716143', license: 'by' },
  { title: 'Mixing Dining Tables & Chairs', creator: 'chairbazaar', source: '136222177@N02/22585729280', license: 'by-sa' },
  { title: 'Electric fan', creator: 'haru__q', source: '61338164@N02/15614999206', license: 'by-sa' },
  { title: 'Refrigerator', creator: 'Joanna Bourne', source: '66992990@N00/6040059574', license: 'by' },
  { title: 'Slide out storage built into the bed frame', creator: 'Jeremy Levine Design', source: '25186605@N04/24177129246', license: 'by' },
  { title: 'Alessi Cookware and Storage', creator: 'Didriks', source: '49889671@N03/10057125573', license: 'by' },
]

const policyLinks = [
  { href: '/policies/fees', label: 'Biểu phí' },
  { href: '/policies/payment', label: 'Chính sách thanh toán' },
]

export default function Footer({ showPhotoCredits, navigate }: FooterProps) {
  function followLink(event: MouseEvent<HTMLAnchorElement>, path: string) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    navigate(path)
  }

  return <footer className="border-t border-black/10 bg-[#f5f5f5] text-sm text-black/65">
    <div className="mx-auto max-w-frame px-4 pb-[calc(4.5rem+env(safe-area-inset-bottom))] pt-5 lg:pb-5 xl:px-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p>H-Smart © {new Date().getFullYear()}</p>
        <nav aria-label="Chính sách H-Smart" className="flex flex-wrap gap-x-5 gap-y-2">
          {policyLinks.map(({ href, label }) => <a key={href} href={href} onClick={(event) => followLink(event, href)} className="hover:underline">{label}</a>)}
        </nav>
      </div>
      {showPhotoCredits && <details className="mt-3 text-xs">
        <summary className="w-fit cursor-pointer">Nguồn ảnh trang chủ</summary>
        <p className="mt-2">Ảnh được đổi kích thước và hiển thị cắt khung tùy màn hình.</p>
        <ul className="mt-2 space-y-1">{photoCredits.map(({ title, creator, source, license }) => <li key={source}>
          <a className="underline" href={`https://www.flickr.com/photos/${source}`}>{title}</a> · {creator} · <a className="underline" href={`https://creativecommons.org/licenses/${license}/2.0/`}>CC {license.toUpperCase()} 2.0</a>
        </li>)}</ul>
      </details>}
    </div>
  </footer>
}
