import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react'
import { handoverMethodLabel, operatingStatusLabel, productRequest, type Product, type ProductImage } from './productApi'

type FieldErrors = Record<string, string[]>
type VisionDetection = { label: string; translated_label: string; class_id: number; score: number; bbox: number[] }
type VisionResult = { label: string; translated_label: string; confidence: number; num_detections: number; detections: VisionDetection[] }
type ListingQuote = { month_key: string; free_quota: number; used: number; remaining: number; fee: number }
type PriceSuggestion = { suggested_price: number | null; price_range: { min: number | null; max: number | null }; comparable_count: number; note: string; comparables: Array<{ title: string; price: number; condition: string }> }
type CreateResponse = {
  status: 'success' | 'error'
  message: string
  data: { id: number; status: string } | null
  errors?: FieldErrors
}

type Props = {
  accessToken: string | null
  userId: number | null
  userEmail: string | null
  onBack: () => void
  editId?: number
  onSaved?: (id: number) => void
}

const initialListingDetails = { province: '', district: '', operating_status: '', handover_method: '' }

type SellDraft = {
  listingDetails?: typeof initialListingDetails
  key: string; title: string; description: string; price: string; categoryId: string
  condition: string; negotiable: boolean; minPrice: string; images: File[]; savedAt: number
}

function formatVnd(value: string): string {
  return value ? new Intl.NumberFormat('vi-VN').format(Number(value)) : ''
}

function updateVndInput(event: ChangeEvent<HTMLInputElement>, setValue: (value: string) => void) {
  const input = event.currentTarget
  const cursor = input.selectionStart ?? input.value.length
  const digitsBeforeCursor = input.value.slice(0, cursor).replace(/\D/g, '').length
  const digits = input.value.replace(/\D/g, '').slice(0, 12)
  setValue(digits)
  window.requestAnimationFrame(() => {
    const formatted = formatVnd(digits)
    let position = 0
    let digitCount = 0
    while (position < formatted.length && digitCount < digitsBeforeCursor) {
      if (/\d/.test(formatted[position])) digitCount += 1
      position += 1
    }
    input.setSelectionRange(position, position)
  })
}

function openDraftDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = window.indexedDB.open('hsmart-local-drafts', 1)
    request.onupgradeneeded = () => {
      if (!request.result.objectStoreNames.contains('sell-drafts')) request.result.createObjectStore('sell-drafts', { keyPath: 'key' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function readSellDraft(key: string): Promise<SellDraft | null> {
  const database = await openDraftDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('sell-drafts', 'readonly')
    const request = transaction.objectStore('sell-drafts').get(key)
    request.onsuccess = () => resolve((request.result as SellDraft | undefined) ?? null)
    request.onerror = () => reject(request.error)
    transaction.oncomplete = () => database.close()
    transaction.onerror = () => database.close()
  })
}

async function writeSellDraft(draft: SellDraft): Promise<void> {
  const database = await openDraftDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('sell-drafts', 'readwrite')
    transaction.objectStore('sell-drafts').put(draft)
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onerror = () => { database.close(); reject(transaction.error) }
  })
}

async function deleteSellDraft(key: string): Promise<void> {
  const database = await openDraftDatabase()
  return new Promise((resolve, reject) => {
    const transaction = database.transaction('sell-drafts', 'readwrite')
    transaction.objectStore('sell-drafts').delete(key)
    transaction.oncomplete = () => { database.close(); resolve() }
    transaction.onerror = () => { database.close(); reject(transaction.error) }
  })
}

export default function SellPage({ accessToken, userId, userEmail, onBack, editId, onSaved }: Props) {
  const fileInput = useRef<HTMLInputElement>(null)
  const [title, setTitle] = useState('')
  const [description, setDescription] = useState('')
  const [price, setPrice] = useState('')
  const [categoryId, setCategoryId] = useState('')
  const [categories, setCategories] = useState<Array<{ id: number; name: string }>>([])
  const [editCategory, setEditCategory] = useState<{ id: number; name: string } | null>(null)
  const [listingDetails, setListingDetails] = useState(initialListingDetails)
  const [condition, setCondition] = useState('good')
  const [negotiable, setNegotiable] = useState(false)
  const [minPrice, setMinPrice] = useState('')
  const [images, setImages] = useState<File[]>([])
  const [imagePreviews, setImagePreviews] = useState<string[]>([])
  const [existingImages, setExistingImages] = useState<ProductImage[]>([])
  const [useNewCover, setUseNewCover] = useState(false)
  const [removedIds, setRemovedIds] = useState<number[]>([])
  const [errors, setErrors] = useState<FieldErrors>({})
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [loading, setLoading] = useState(false)
  const [visionLoading, setVisionLoading] = useState(false)
  const [visionError, setVisionError] = useState('')
  const [visionResult, setVisionResult] = useState<VisionResult | null>(null)
  const [descriptionLoading, setDescriptionLoading] = useState(false)
  const [descriptionError, setDescriptionError] = useState('')
  const [draftReady, setDraftReady] = useState(Boolean(editId || userId === null))
  const [draftCompleted, setDraftCompleted] = useState(false)
  const [draftSaveState, setDraftSaveState] = useState<'saving' | 'saved' | 'error'>('saving')
  const [listingQuote, setListingQuote] = useState<ListingQuote | null>(null)
  const [priceSuggestion, setPriceSuggestion] = useState<PriceSuggestion | null>(null)
  const [priceSuggestionLoading, setPriceSuggestionLoading] = useState(false)
  const [priceSuggestionError, setPriceSuggestionError] = useState('')
  const [editReady, setEditReady] = useState(!editId)
  const draftKey = userId === null ? '' : `sell:v2:${userId}:${encodeURIComponent(userEmail?.trim().toLowerCase() || `id:${userId}`)}`

  useEffect(() => {
    setPriceSuggestion(null)
    setPriceSuggestionError('')
  }, [title, categoryId, condition])

  useEffect(() => {
    const fieldByError: Array<[string, string]> = [
      ['images', 'sell-image-input'], ['title', 'sell-title'], ['description', 'sell-description'],
      ['category_id', 'sell-category'], ['condition', 'sell-condition'], ['price', 'sell-price-input'], ['min_price', 'sell-min-price'],
    ]
    const firstInvalidField = fieldByError.find(([key]) => errors[key])
    if (!firstInvalidField) return
    window.requestAnimationFrame(() => document.getElementById(firstInvalidField[1])?.focus())
  }, [errors])

  useEffect(() => {
    if (editId || userId === null) { setDraftReady(true); return }
    let cancelled = false
    readSellDraft(draftKey)
      .then((draft) => {
        if (cancelled || !draft) return
        setTitle(draft.title); setDescription(draft.description); setPrice(draft.price)
        setListingDetails(draft.listingDetails ?? initialListingDetails); setCategoryId(draft.categoryId); setCondition(draft.condition); setNegotiable(draft.negotiable)
        setMinPrice(draft.minPrice); setImages(draft.images ?? [])
        setDraftSaveState('saved')
      })
      .catch(() => { /* Draft persistence is an optional browser feature. */ })
      .finally(() => { if (!cancelled) setDraftReady(true) })
    return () => { cancelled = true }
  }, [draftKey, editId, userId])

  useEffect(() => {
    if (!draftReady || draftCompleted || editId || userId === null) return
    let cancelled = false
    const timer = window.setTimeout(() => {
      setDraftSaveState('saving')
      void writeSellDraft({ key: draftKey, title, description, price, categoryId, condition, negotiable, minPrice, images, listingDetails, savedAt: Date.now() })
        .then(() => { if (!cancelled) setDraftSaveState('saved') })
        .catch(() => { if (!cancelled) setDraftSaveState('error') })
    }, 700)
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [draftReady, draftCompleted, draftKey, editId, userId, title, description, price, categoryId, condition, negotiable, minPrice, images, listingDetails])

  useEffect(() => {
    const urls = images.map((image) => URL.createObjectURL(image))
    setImagePreviews(urls)
    return () => urls.forEach((url) => URL.revokeObjectURL(url))
  }, [images])

  useEffect(() => {
    if (!accessToken) return
    productRequest<Array<{ id: number; name: string }>>('categories', accessToken)
      .then(({ data }) => { setCategories(data); if (!editId && data[0]) setCategoryId((current) => current || String(data[0].id)) })
      .catch((cause: Error) => setError(cause.message))
  }, [accessToken, editId])

  useEffect(() => {
    if (!accessToken || editId) return
    let cancelled = false
    productRequest<ListingQuote>('me/listing-quota', accessToken)
      .then(({ data }) => { if (!cancelled) setListingQuote(data) })
      .catch(() => { if (!cancelled) setListingQuote(null) })
    return () => { cancelled = true }
  }, [accessToken, editId])

  useEffect(() => {
    if (!editId || !accessToken) return
    let cancelled = false
    productRequest<Product>(`products/${editId}`, accessToken)
      .then(({ data }) => {
        if (cancelled) return
        if (data.seller_id !== userId) { setError('Bạn không có quyền chỉnh sửa tin đăng này.'); setEditReady(true); return }
        setTitle(data.title); setDescription(data.description); setPrice(String(data.price))
        setCategoryId(String(data.category_id ?? data.category?.id ?? ''))
        setEditCategory(data.category ? { id: data.category.id, name: data.category.name } : null)
        setListingDetails({ province: data.province ?? '', district: data.district ?? '', operating_status: data.operating_status ?? '', handover_method: data.handover_method ?? '' })
        setCondition(data.condition); setExistingImages(data.images); setRemovedIds([])
        setNegotiable(data.negotiable); setMinPrice(data.min_price ? String(data.min_price) : '')
        setEditReady(true)
      })
      .catch((cause: Error) => { if (!cancelled) { setError(cause.message); setEditReady(true) } })
    return () => { cancelled = true }
  }, [accessToken, editId, userId])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!accessToken || loading) return
    setErrors({})
    setError('')
    setNotice('')
    if (negotiable && minPrice && Number(minPrice) > Number(price)) {
      setErrors({ min_price: ['Mức giá tối thiểu không được cao hơn giá bán.'] })
      return
    }
    const remainingImages = existingImages.filter((image) => !removedIds.includes(image.id)).length
    if (remainingImages + images.length > 5) {
      setErrors({ images: ['Tối đa 5 ảnh cho một sản phẩm.'] })
      return
    }
    if (remainingImages + images.length < 1) {
      setErrors({ images: ['Vui lòng thêm ít nhất một ảnh rõ nét cho sản phẩm.'] })
      return
    }
    if (images.some((image) => !['image/jpeg', 'image/png', 'image/webp'].includes(image.type) || image.size > 10 * 1024 * 1024)) {
      setErrors({ images: ['Chỉ nhận ảnh JPEG, PNG hoặc WebP, tối đa 10 MB mỗi ảnh.'] })
      return
    }
    setLoading(true)

    const body = new FormData()
    body.append('title', title.trim())
    body.append('description', description.trim())
    body.append('price', price)
    body.append('category_id', categoryId)
    body.append('condition', condition)
    for (const [field, value] of Object.entries(listingDetails)) body.append(field, value.trim())
    body.append('negotiable', negotiable ? '1' : '0')
    if (negotiable && minPrice) body.append('min_price', minPrice)
    images.forEach((file) => body.append('images[]', file))
    if (editId) {
      body.append('_method', 'PATCH')
      if (useNewCover && images.length) body.append('new_cover', '1')
      removedIds.forEach((id) => body.append('remove_image_ids[]', String(id)))
      existingImages.filter((image) => !removedIds.includes(image.id)).forEach((image) => body.append('image_order[]', String(image.id)))
    }

    try {
      const response = await fetch(editId ? `/api/v1/products/${editId}` : '/api/v1/products', {
        method: 'POST',
        headers: { Accept: 'application/json', Authorization: `Bearer ${accessToken}` },
        body,
      })
      const result = await response.json() as CreateResponse
      if (!response.ok) {
        setErrors(result.errors ?? {})
        setError(result.message || 'Không thể đăng sản phẩm.')
        return
      }
      if (editId) { onSaved?.(editId); return }
      setNotice(`${result.message} Mã sản phẩm: ${result.data?.id}.`)
      setDraftCompleted(true)
      if (draftKey) void deleteSellDraft(draftKey).catch(() => {})
      setTitle('')
      setDescription('')
      setPrice('')
      if (categories[0]) setCategoryId(String(categories[0].id))
      setListingDetails(initialListingDetails)
      setCondition('good')
      setNegotiable(false)
      setMinPrice('')
      setImages([])
      if (fileInput.current) fileInput.current.value = ''
    } catch {
      setError('Không kết nối được với máy chủ. Thử lại sau nhé.')
    } finally {
      setLoading(false)
    }
  }

  async function analyzeSelectedImage() {
    if (!accessToken || !images[0] || visionLoading) return
    setVisionLoading(true)
    setVisionError('')
    setVisionResult(null)
    const body = new FormData()
    body.append('image', images[0])
    try {
      const result = await productRequest<VisionResult>('assistant/analyze-image', accessToken, { method: 'POST', body })
      setVisionResult(result.data)
    } catch (cause) {
      setVisionError(cause instanceof Error ? cause.message : 'Không phân tích được ảnh lúc này.')
    } finally {
      setVisionLoading(false)
    }
  }

  async function generateDescription() {
    if (!accessToken || !title.trim() || !categoryId || descriptionLoading) return
    setDescriptionLoading(true)
    setDescriptionError('')
    const body = new FormData()
    const category = categories.find((item) => String(item.id) === categoryId)
    body.append('title', title.trim())
    body.append('category', category?.name ?? 'Sản phẩm')
    body.append('condition', condition)
    body.append('price', price)
    body.append('seller_notes', description.trim())
    if (images[0]) body.append('image', images[0])
    try {
      const result = await productRequest<{ description: string; vision: VisionResult | null }>(
        'assistant/generate-listing-description', accessToken, { method: 'POST', body },
      )
      setDescription(result.data.description)
      if (result.data.vision) setVisionResult(result.data.vision)
    } catch (cause) {
      setDescriptionError(cause instanceof Error ? cause.message : 'Không tạo được mô tả lúc này.')
    } finally {
      setDescriptionLoading(false)
    }
  }

  async function suggestPrice() {
    if (!accessToken || !title.trim() || !categoryId || priceSuggestionLoading) return
    setPriceSuggestionLoading(true)
    setPriceSuggestionError('')
    setPriceSuggestion(null)
    try {
      const result = await productRequest<PriceSuggestion>('assistant/suggest-listing-price', accessToken, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: title.trim(), category_id: Number(categoryId), condition }),
      })
      setPriceSuggestion(result.data)
    } catch (cause) {
      setPriceSuggestionError(cause instanceof Error ? cause.message : 'Chưa thể gợi ý giá lúc này.')
    } finally {
      setPriceSuggestionLoading(false)
    }
  }

  if (!accessToken) {
    return (
      <main className="max-w-frame mx-auto px-4 xl:px-0 py-16">
        <div className="max-w-lg mx-auto rounded-3xl border border-black/10 bg-white p-8 md:p-10 text-center shadow-sm">
          <span className="mx-auto grid h-14 w-14 place-items-center rounded-full bg-[#f1f0ed] text-2xl">＋</span>
          <h1 className="font-satoshi font-bold tracking-tight text-3xl md:text-4xl mt-2">Bắt đầu bán món đồ của bạn</h1>
          <button
            type="button"
            onClick={onBack}
            className="mt-6 inline-flex items-center justify-center rounded-full bg-black text-white px-7 py-3 text-sm font-medium hover:bg-black/80 transition-colors"
          >
            Đăng nhập để tiếp tục
          </button>
        </div>
      </main>
    )
  }

  if (editId && !editReady) return <main className="mx-auto max-w-frame px-4 py-16 text-center" role="status">Đang kiểm tra quyền chỉnh sửa…</main>
  if (editId && error === 'Bạn không có quyền chỉnh sửa tin đăng này.') return <main className="mx-auto max-w-frame px-4 py-16 text-center"><p role="alert">{error}</p><button type="button" onClick={onBack} className="mt-4 underline">Quay lại</button></main>

  const categoryName = categories.find((item) => String(item.id) === categoryId)?.name ?? 'Chưa chọn danh mục'
  const conditionName: Record<string, string> = { new: 'Mới', like_new: 'Như mới', good: 'Còn tốt', fair: 'Đã qua sử dụng' }
  const firstRetainedImage = existingImages.find((image) => !removedIds.includes(image.id))
  const hasNewCover = !firstRetainedImage || (useNewCover && images.length > 0)
  const previewUrl = hasNewCover ? imagePreviews[0] : firstRetainedImage?.url
  const totalImages = existingImages.filter((image) => !removedIds.includes(image.id)).length + images.length
  const previewCard = <div className="overflow-hidden rounded-2xl border border-black/10 bg-white shadow-sm">
    <div className="border-b border-black/10 p-4"><p className="text-xs font-semibold uppercase tracking-wider text-black/50">Xem trước tin đăng</p></div>
    {previewUrl ? <img src={previewUrl} alt="Ảnh xem trước sản phẩm" width={640} height={480} className="aspect-[4/3] w-full bg-[#f1f0ed] object-cover" /> : <div className="grid aspect-[4/3] place-items-center bg-[#f1f0ed] text-center text-sm text-black/45">Chưa có ảnh</div>}
    <div className="p-4">{title ? <p className="min-h-6 break-words text-lg font-semibold leading-snug">{title}</p> : <p className="min-h-6 text-sm text-black/40">Tên sản phẩm sẽ hiển thị tại đây</p>}{price ? <p className="mt-2 text-2xl font-bold">{new Intl.NumberFormat('vi-VN').format(Number(price))} ₫</p> : <p className="mt-2 text-sm text-black/40">Giá bán sẽ hiển thị tại đây</p>}<div className="mt-3 flex flex-wrap gap-2">{categoryId && <span className="rounded-full bg-[#f1f0ed] px-3 py-1 text-xs">{categoryName}</span>}{condition && <span className="rounded-full bg-[#f1f0ed] px-3 py-1 text-xs">{conditionName[condition]}</span>}{negotiable && <span className="rounded-full bg-[#f1f0ed] px-3 py-1 text-xs">Có thể thương lượng</span>}</div>{description && <p className="mt-4 line-clamp-4 whitespace-pre-line break-words text-sm leading-6 text-black/60">{description}</p>}</div>
  </div>

  return (
    <main className="max-w-frame mx-auto px-4 xl:px-0 py-8 md:py-12">
      <button onClick={onBack} className="text-sm text-black/60 hover:text-black mb-5">← Quay lại</button>

      <div className="mb-8 md:mb-10">
        <h1 className="font-satoshi font-bold tracking-tight text-3xl md:text-5xl mt-2">{editId ? 'Hoàn thiện tin đăng' : 'Đăng bán'}</h1>
        <nav aria-label="Các bước đăng bán" className="mt-7 grid grid-cols-3 max-w-2xl">
          {[['01', 'Ảnh sản phẩm', 'sell-photos'], ['02', 'Thông tin', 'sell-details'], ['03', 'Giá bán', 'sell-price']].map(([number, label, href]) => (
            <a key={href} href={`#${href}`} className="flex items-center gap-2 border-t-2 border-black/15 pt-3 text-xs md:text-sm text-black/65 hover:text-black"><span className="font-semibold text-black">{number}</span>{label}</a>
          ))}
        </nav>
        {!editId && accessToken && <p className={`mt-3 text-xs ${draftSaveState === 'error' ? 'text-amber-800' : 'text-black/50'}`} role="status">{!draftReady ? 'Đang khôi phục bản nháp…' : draftSaveState === 'error' ? 'Không thể lưu nháp trên thiết bị này.' : draftSaveState === 'saved' ? 'Đã tự lưu bản nháp trên thiết bị này, gồm cả ảnh đã chọn.' : 'Đang tự lưu bản nháp…'}</p>}
      </div>

      <details className="mb-5 rounded-2xl border border-black/10 bg-[#faf9f7] lg:hidden">
        <summary className="cursor-pointer px-4 py-3 text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-black/30">Xem trước tin đăng</summary>
        <div className="border-t border-black/10 p-3">{previewCard}</div>
      </details>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_340px] gap-8 lg:gap-12 items-start">
        <div className="min-w-0">

          {notice && (
            <div className="mt-4 rounded-lg border border-[#2f7049]/30 bg-[#2f7049]/10 text-[#2f7049] px-4 py-3 text-sm">{notice}</div>
          )}
          {error && (
            <div role="alert" className="mt-4 rounded-lg border border-[#FF3333]/30 bg-[#FF3333]/10 text-[#FF3333] px-4 py-3 text-sm">{error}</div>
          )}

          <form onSubmit={submit} encType="multipart/form-data" className="mt-6 flex flex-col gap-5">
            <section id="sell-photos" className="scroll-mt-40 rounded-3xl border border-black/10 bg-white p-5 md:p-7">
              <div className="flex items-start justify-between gap-4"><div><h2 className="mt-1 text-xl font-semibold">Ảnh sản phẩm</h2></div><span className="shrink-0 rounded-full bg-[#f1f0ed] px-3 py-1 text-xs">{totalImages}/5 ảnh</span></div>
              {editId && existingImages.length > 0 && (
                <div className="mt-5"><strong className="text-xs uppercase tracking-wider text-black/55">Ảnh hiện tại · sắp xếp bằng mũi tên</strong><div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {existingImages.map((image, index) => <div key={image.id} className={`rounded-2xl overflow-hidden border bg-white p-2 ${removedIds.includes(image.id) ? 'opacity-50 border-red-300' : 'border-black/10'}`}>
                    <div className="relative"><img src={image.url} alt={`Ảnh ${index + 1}`} width={320} height={320} loading="lazy" className="w-full aspect-square object-cover rounded-xl" /><button type="button" aria-label={removedIds.includes(image.id) ? `Hoàn tác xóa ảnh ${index + 1}` : `Xóa ảnh ${index + 1}`} onClick={() => setRemovedIds((current) => current.includes(image.id) ? current.filter((id) => id !== image.id) : [...current, image.id])} className={`absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full text-xl leading-none shadow-md ${removedIds.includes(image.id) ? 'bg-black/75 text-white' : 'bg-white/95 text-red-600 hover:bg-red-50'}`}>{removedIds.includes(image.id) ? '↶' : '×'}</button></div>
                    {!removedIds.includes(image.id) && <button type="button" aria-label={`Chọn ảnh hiện tại ${index + 1} làm ảnh bìa`} aria-pressed={!hasNewCover && image.id === firstRetainedImage?.id} onClick={() => { setUseNewCover(false); setExistingImages((current) => [image, ...current.filter(({ id }) => id !== image.id)]) }} className="mt-2 w-full rounded-md border border-black/15 px-2 py-2 text-xs font-semibold">{!hasNewCover && image.id === firstRetainedImage?.id ? 'Ảnh bìa' : 'Đặt làm ảnh bìa'}</button>}
                    <div className="flex gap-1 mt-2"><button type="button" aria-label="Đưa ảnh lên trước" disabled={index === 0} onClick={() => setExistingImages((current) => { const next = [...current]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; return next })} className="flex-1 text-xs py-1 rounded-md border border-black/20 disabled:opacity-40">↑</button><button type="button" aria-label="Đưa ảnh ra sau" disabled={index === existingImages.length - 1} onClick={() => setExistingImages((current) => { const next = [...current]; [next[index], next[index + 1]] = [next[index + 1], next[index]]; return next })} className="flex-1 text-xs py-1 rounded-md border border-black/20 disabled:opacity-40">↓</button></div>
                  </div>)}
                </div></div>
              )}
              <label htmlFor="sell-image-input" className="mt-5 flex min-h-36 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-black/20 bg-[#faf9f7] px-5 py-6 text-center hover:border-black/50 hover:bg-[#f6f5f2]">
                <span className="text-3xl leading-none" aria-hidden="true">＋</span><span className="mt-2 text-sm font-semibold">Chọn ảnh từ thiết bị</span><span className="mt-1 text-xs text-black/55">JPEG, PNG hoặc WebP · tối đa 10 MB mỗi ảnh</span><span className="mt-2 max-w-md text-xs leading-relaxed text-black/50">Chụp toàn bộ món đồ ở nơi đủ sáng. Thêm ảnh tem model, phụ kiện đi kèm, vết xước hoặc chỗ hỏng. Che thông tin cá nhân trước khi tải ảnh.</span>
                <input id="sell-image-input" ref={fileInput} type="file" accept="image/jpeg,image/png,image/webp" multiple onChange={(event) => {
                  const selected = Array.from(event.target.files ?? [])
                  const retainedCount = existingImages.filter((image) => !removedIds.includes(image.id)).length
                  if (retainedCount + images.length + selected.length > 5) { setErrors((current) => ({ ...current, images: ['Tối đa 5 ảnh cho một sản phẩm. Hãy bỏ bớt ảnh trước khi thêm.'] })); event.target.value = ''; return }
                  setErrors((current) => ({ ...current, images: [] })); setImages((current) => [...current, ...selected]); setVisionResult(null); setVisionError(''); event.target.value = ''
                }} className="sr-only" />
              </label>
              {imagePreviews.length > 0 && <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">{imagePreviews.map((src, index) => <div key={`${src}-${index}`} className="overflow-hidden rounded-xl border border-black/10 bg-white"><div className="relative"><img src={src} alt={`Ảnh chi tiết đã chọn ${index + 1}`} className="aspect-square w-full object-cover" /><button type="button" aria-label={`Xóa ảnh ${index + 1}`} onClick={() => { setImages((current) => current.filter((_, itemIndex) => itemIndex !== index)); if (images.length === 1) setUseNewCover(false); setVisionResult(null); setVisionError('') }} className="absolute right-2 top-2 grid h-8 w-8 place-items-center rounded-full bg-white/95 text-xl leading-none text-red-600 shadow-md hover:bg-red-50">×</button></div><button type="button" aria-label={`Chọn ảnh mới ${index + 1} làm ảnh bìa`} aria-pressed={hasNewCover && index === 0} onClick={() => { setUseNewCover(true); setImages((current) => [current[index], ...current.filter((_, fileIndex) => fileIndex !== index)]); setVisionResult(null); setVisionError('') }} className="w-full border-t border-black/10 px-2 py-2 text-xs font-semibold">{hasNewCover && index === 0 ? 'Ảnh bìa' : 'Đặt làm ảnh bìa'}</button></div>)}</div>}
              {images.length > 0 && <div className="mt-4 rounded-2xl border border-black/10 p-4"><div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm font-medium">Nhận diện ảnh</p><button type="button" onClick={() => void analyzeSelectedImage()} disabled={visionLoading} className="rounded-full border border-black/15 bg-white px-4 py-2 text-xs font-medium hover:bg-black/[0.03] disabled:opacity-50">{visionLoading ? 'Đang phân tích…' : 'Phân tích ảnh'}</button></div>
                {visionError && <p className="mt-3 text-xs text-red-700" role="alert">{visionError}</p>}{visionResult && <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-black/10 pt-3" role="status"><p className="text-sm">Nhận diện: <strong>{visionResult.translated_label}</strong> <span className="text-xs text-black/55">({Math.round(visionResult.confidence * 100)}%)</span></p>{visionResult.confidence > 0 && <button type="button" onClick={() => setTitle(visionResult.translated_label)} className="rounded-full bg-black px-3 py-1.5 text-xs font-medium text-white">Dùng tên này</button>}{visionResult.detections.length > 1 && <ul className="w-full space-y-1 text-xs text-black/55">{visionResult.detections.slice(0, 5).map((item, index) => <li key={`${item.class_id}-${index}`}>{item.translated_label} · {Math.round(item.score * 100)}%</li>)}</ul>}{visionResult.num_detections === 0 && <p className="w-full text-xs text-black/55">Không nhận diện được vật thể.</p>}</div>}</div>}
              {errors.images && <p className="mt-2 text-xs text-[#FF3333]">{errors.images[0]}</p>}
            </section>

            <section id="sell-details" className="scroll-mt-40 rounded-3xl border border-black/10 bg-white p-5 md:p-7">
              <h2 className="mt-1 mb-5 text-xl font-semibold">Thông tin sản phẩm</h2>
              <div>
              <label htmlFor="sell-title" className="block text-sm font-medium mb-1.5">Tên sản phẩm <span className="text-black/40">· bắt buộc</span></label>
              <input
                id="sell-title"
                name="title"
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                required minLength={3} maxLength={200}
                aria-invalid={Boolean(errors.title)} aria-describedby={errors.title ? 'sell-title-error' : undefined}
                className="w-full rounded-full border border-black/20 px-5 py-3 text-sm outline-none focus-visible:border-black focus-visible:ring-2 focus-visible:ring-black/20"
              />
              {errors.title && <p id="sell-title-error" className="mt-1 text-xs text-[#b42318]">{errors.title[0]}</p>}
            </div>

            <div className="mt-5">
              <label htmlFor="sell-description" className="block text-sm font-medium mb-1.5">Mô tả / thông tin thêm · bắt buộc</label>
              <textarea
                id="sell-description"
                name="description"
                autoComplete="off"
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                required minLength={10} maxLength={5000} rows={5}
                placeholder="Mô tả sản phẩm, tình trạng, phụ kiện đi kèm…"
                aria-invalid={Boolean(errors.description)} aria-describedby={errors.description ? 'sell-description-error' : undefined}
                className="w-full rounded-2xl border border-black/20 px-5 py-3 text-sm outline-none focus-visible:border-black focus-visible:ring-2 focus-visible:ring-black/20 resize-y"
              />
              {errors.description && <p id="sell-description-error" className="mt-1 text-xs text-[#b42318]">{errors.description[0]}</p>}
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <button type="button" onClick={() => void generateDescription()} disabled={descriptionLoading || !title.trim() || !categoryId} className="rounded-full border border-black/15 bg-[#faf9f7] px-4 py-2 text-xs font-medium hover:bg-black/[0.05] disabled:opacity-50">
                  {descriptionLoading ? 'Đang tạo mô tả…' : 'Tạo mô tả bằng AI'}
                </button>
              </div>
              {descriptionError && <p className="mt-2 text-xs text-red-700" role="alert">{descriptionError}</p>}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 mt-5">
              <div>
                <label htmlFor="sell-category" className="block text-sm font-medium mb-1.5">Danh mục</label>
                <select
                  id="sell-category"
                  name="category_id"
                  autoComplete="off"
                  value={categoryId} onChange={(event) => setCategoryId(event.target.value)} required
                  aria-invalid={Boolean(errors.category_id)} aria-describedby={errors.category_id ? 'sell-category-error' : undefined}
                  className="w-full rounded-full border border-black/20 px-5 py-3 text-sm outline-none focus-visible:border-black focus-visible:ring-2 focus-visible:ring-black/20 bg-white"
                >
                  <option value="" disabled>Chọn danh mục</option>
                  {editCategory && !categories.some((category) => category.id === editCategory.id) && <option value={editCategory.id}>{editCategory.name} (danh mục cũ)</option>}
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                {errors.category_id && <p id="sell-category-error" className="mt-1 text-xs text-[#b42318]">{errors.category_id[0]}</p>}
              </div>
            </div>

            <div className="mt-5">
              <label htmlFor="sell-condition" className="block text-sm font-medium mb-1.5">Tình trạng</label>
              <select
                id="sell-condition"
                  name="condition"
                  autoComplete="off"
                value={condition} onChange={(event) => setCondition(event.target.value)} required
                  aria-invalid={Boolean(errors.condition)} aria-describedby={errors.condition ? 'sell-condition-error' : undefined}
                  className="w-full rounded-full border border-black/20 px-5 py-3 text-sm outline-none focus-visible:border-black focus-visible:ring-2 focus-visible:ring-black/20 bg-white"
              >
                <option value="new">Mới</option>
                <option value="like_new">Như mới</option>
                <option value="good">Còn tốt</option>
                <option value="fair">Đã qua sử dụng</option>
              </select>
              {errors.condition && <p id="sell-condition-error" className="mt-1 text-xs text-[#b42318]">{errors.condition[0]}</p>}
            </div>

            </section>

            <section className="rounded-3xl border border-black/10 bg-white p-5 md:p-7" aria-labelledby="sell-handover-title">
              <h2 id="sell-handover-title" className="mb-4 text-xl font-semibold">Hoạt động và giao nhận</h2>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid gap-1 text-sm font-medium">Tỉnh hoặc thành phố
                  <input className="rounded-xl border border-black/20 px-3 py-2" maxLength={100} required={Boolean(listingDetails.district.trim())} value={listingDetails.province} onChange={(event) => setListingDetails({ ...listingDetails, province: event.target.value })} />
                </label>
                <label className="grid gap-1 text-sm font-medium">Quận, huyện hoặc khu vực
                  <input className="rounded-xl border border-black/20 px-3 py-2" maxLength={100} value={listingDetails.district} onChange={(event) => setListingDetails({ ...listingDetails, district: event.target.value })} />
                </label>
                <label className="grid gap-1 text-sm font-medium">Tình trạng hoạt động
                  <select className="rounded-xl border border-black/20 px-3 py-2" value={listingDetails.operating_status} onChange={(event) => setListingDetails({ ...listingDetails, operating_status: event.target.value })}>
                    <option value="">Chưa cung cấp</option>
                    {Object.entries(operatingStatusLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label className="grid gap-1 text-sm font-medium">Hình thức giao nhận
                  <select className="rounded-xl border border-black/20 px-3 py-2" value={listingDetails.handover_method} onChange={(event) => setListingDetails({ ...listingDetails, handover_method: event.target.value })}>
                    <option value="">Chưa cung cấp</option>
                    {Object.entries(handoverMethodLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
              </div>
              <p className="mt-3 text-xs text-black/60">Chỉ ghi khu vực. Không nhập địa chỉ nhà cụ thể.</p>
              {Object.keys(listingDetails).map((field) => errors[field]?.[0] && <p key={field} role="alert" className="mt-2 text-sm text-red-700">{errors[field][0]}</p>)}
            </section>

            <section id="sell-price" className="scroll-mt-40 rounded-3xl border border-black/10 bg-white p-5 md:p-7">
              <h2 className="mt-1 mb-5 text-xl font-semibold">Đặt giá bán</h2>
              <label htmlFor="sell-price-input" className="block text-sm font-medium mb-1.5">Giá bán (VND)</label>
              <input id="sell-price-input" name="price" type="text" inputMode="numeric" autoComplete="off" value={formatVnd(price)} onChange={(event) => updateVndInput(event, setPrice)} required aria-invalid={Boolean(errors.price)} aria-describedby={errors.price ? 'sell-price-error' : 'sell-price-hint'} className="w-full rounded-2xl border border-black/20 px-5 py-3 text-sm outline-none focus-visible:border-black focus-visible:ring-2 focus-visible:ring-black/20" />
              <div className="mt-2 flex flex-wrap items-center gap-3"><button type="button" onClick={() => void suggestPrice()} disabled={priceSuggestionLoading || !title.trim() || !categoryId} className="rounded-full border border-black/15 bg-[#faf9f7] px-4 py-2 text-xs font-medium hover:bg-black/[0.05] disabled:opacity-50">{priceSuggestionLoading ? 'Đang tham khảo giá…' : 'Gợi ý giá bằng AI'}</button><p id="sell-price-hint" className="text-xs text-black/55">Tham khảo tin tương tự đang bán trên H-Smart.</p></div>
              {priceSuggestionError && <p role="alert" className="mt-2 text-xs text-[#b42318]">{priceSuggestionError}</p>}
              {priceSuggestion && <div className="mt-3 rounded-2xl border border-orange-200 bg-orange-50 p-4 text-sm"><p className="font-semibold">{priceSuggestion.suggested_price ? <>Giá tham khảo: {formatVnd(String(priceSuggestion.suggested_price))} ₫</> : 'Chưa có đủ dữ liệu tham khảo'}</p>{priceSuggestion.price_range.min !== null && priceSuggestion.price_range.max !== null && <p className="mt-1 text-xs">Khoảng giá phổ biến: {formatVnd(String(priceSuggestion.price_range.min))}–{formatVnd(String(priceSuggestion.price_range.max))} ₫</p>}<p className="mt-1 text-xs text-black/65">{priceSuggestion.note} ({priceSuggestion.comparable_count} tin).</p>{priceSuggestion.suggested_price && <button type="button" onClick={() => setPrice(String(priceSuggestion.suggested_price))} className="mt-2 font-semibold underline">Dùng mức giá này</button>}{priceSuggestion.comparables.length > 0 && <ul className="mt-2 space-y-1 border-t border-orange-200 pt-2 text-xs text-black/65">{priceSuggestion.comparables.map((item, index) => <li key={`${item.title}-${index}`}>{item.title} · {formatVnd(String(item.price))} ₫</li>)}</ul>}</div>}
              {errors.price && <p id="sell-price-error" className="mt-1 text-xs text-[#b42318]">{errors.price[0]}</p>}
              <div className="mt-5 rounded-2xl bg-[#faf9f7] p-4">
                <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={negotiable} onChange={(event) => setNegotiable(event.target.checked)} className="accent-black w-4 h-4" />Cho phép người mua trả giá</label>
                {negotiable && <div className="mt-4"><label htmlFor="sell-min-price" className="block text-sm font-medium mb-1.5">Mức giá thấp nhất bạn có thể nhận (VND)</label><input id="sell-min-price" name="min_price" type="text" inputMode="numeric" autoComplete="off" value={formatVnd(minPrice)} onChange={(event) => updateVndInput(event, setMinPrice)} required aria-invalid={Boolean(errors.min_price)} aria-describedby={errors.min_price ? 'sell-min-price-error' : undefined} className="w-full rounded-2xl border border-black/20 px-5 py-3 text-sm outline-none focus-visible:border-black focus-visible:ring-2 focus-visible:ring-black/20 bg-white" />{price && <p className="text-xs text-black/60 mt-1">Không vượt quá giá bán ({formatVnd(price)} VND).</p>}{errors.min_price && <p id="sell-min-price-error" className="mt-1 text-xs text-[#b42318]">{errors.min_price[0]}</p>}</div>}
              </div>
              {!editId && <div className="mt-5 rounded-2xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-950"><p className="font-semibold">Phí và hạn mức tin đăng</p>{listingQuote ? <p className="mt-1">Tháng {listingQuote.month_key}: đã dùng {listingQuote.used}/{listingQuote.free_quota} lượt miễn phí, còn {listingQuote.remaining}. Phí dự kiến của tin này sau khi được duyệt: <strong>{new Intl.NumberFormat('vi-VN').format(listingQuote.fee)}đ</strong>.</p> : <p className="mt-1">Hạn mức mặc định là 5 tin miễn phí mỗi tháng; từ tin thứ 6 là 5.000đ/tin. Mức phí được xác nhận lại trước khi thu sau khi tin được duyệt.</p>}<a href="/policies/fees" className="mt-1 inline-block font-medium underline">Xem biểu phí</a></div>}
              <button type="submit" disabled={loading} className="mt-6 w-full rounded-full bg-black text-white px-7 py-3.5 text-sm font-medium hover:bg-black/80 transition-colors disabled:opacity-50">{loading ? 'Đang gửi…' : editId ? 'Lưu và gửi duyệt lại' : 'Gửi sản phẩm để duyệt'}</button>
            </section>

          </form>
        </div>

        <aside className="hidden space-y-4 lg:sticky lg:top-6 lg:block">{previewCard}</aside>
      </div>
    </main>
  )
}
