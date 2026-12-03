import { useEffect, useState } from 'react'

export type DisputeEvidenceMediaItem = { name: string; mime_type: string; size: number; url: string }

type Props = { items: DisputeEvidenceMediaItem[]; accessToken: string }

export default function DisputeEvidenceMedia({ items, accessToken }: Props) {
  return <div className="mt-3 grid gap-3 sm:grid-cols-2">
    {items.map((item) => <EvidenceItem key={item.url} item={item} accessToken={accessToken} />)}
  </div>
}

function EvidenceItem({ item, accessToken }: { item: DisputeEvidenceMediaItem; accessToken: string }) {
  const [source, setSource] = useState('')
  const [error, setError] = useState('')

  useEffect(() => {
    let active = true
    let objectUrl = ''
    setSource('')
    setError('')
    fetch(item.url, { headers: { Authorization: `Bearer ${accessToken}` } })
      .then((response) => {
        if (!response.ok) throw new Error('Không tải được tệp bằng chứng.')
        return response.blob()
      })
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob)
        if (active) setSource(objectUrl)
        else URL.revokeObjectURL(objectUrl)
      })
      .catch((cause: Error) => { if (active) setError(cause.message) })

    return () => {
      active = false
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }, [accessToken, item.url])

  const isVideo = item.mime_type.startsWith('video/')
  return <figure className="min-w-0 rounded-xl border border-slate-200 bg-white p-2">
    {error ? <p className="p-3 text-xs text-red-700">{error}</p> : !source ? <p className="p-6 text-center text-xs text-slate-500">Đang tải bằng chứng…</p> : isVideo
      ? <video className="max-h-80 w-full rounded-lg bg-black" src={source} controls preload="metadata" />
      : <img className="max-h-80 w-full rounded-lg object-contain" src={source} alt={item.name} />}
    <figcaption className="mt-2 flex items-center justify-between gap-2 text-xs text-slate-600">
      <span className="truncate" title={item.name}>{item.name}</span>
      <span className="shrink-0">{(item.size / (1024 * 1024)).toFixed(1)} MB</span>
    </figcaption>
  </figure>
}
