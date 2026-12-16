import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Heart, Search, SlidersHorizontal } from 'lucide-react'
import { Button } from './components/ui/button'
import { productRequest, type Product, type ProductPage, type Category } from './productApi'
import { statusLabel } from './productApi'
import ProductCard from './components/ProductCard'

type Props = { accessToken: string; navigate: (path: string) => void; mine?: boolean; favorites?: boolean }
type PromotionPackages = Record<'boost' | 'vip', { fee: number; days: number; scope: string }>
const conditions = [
  { id: '', label: 'Mọi tình trạng' },
  { id: 'new', label: 'Mới' },
  { id: 'like_new', label: 'Như mới' },
  { id: 'good', label: 'Còn tốt' },
  { id: 'fair', label: 'Đã qua sử dụng' },
]
const controlClass = 'h-11 w-full rounded-xl border border-black/10 bg-white px-3 text-sm outline-none focus-visible:border-[#e65332] focus-visible:ring-2 focus-visible:ring-[#e65332]/20'
const myListingStatusLabel: Record<string, string> = {
  draft: 'Bản nháp', hidden: 'Đã ẩn', pending_review: statusLabel.pending_review, pending_listing_payment: statusLabel.pending_listing_payment, active: statusLabel.active,
  reserved: statusLabel.reserved, sold: statusLabel.sold,
}

export function ProductListPage({ accessToken, navigate, mine = false, favorites = false }: Props) {
  const params = new URLSearchParams(window.location.search)
  const initialPageParam = Number(params.get('page'))
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [query, setQuery] = useState(params.get('q') ?? '')
  const [q, setQ] = useState(params.get('q') ?? '')
  const [category, setCategory] = useState(params.get('category') ?? '')
  const [sellerId, setSellerId] = useState(params.get('seller_id') ?? '')
  const [listingStatus, setListingStatus] = useState(params.get('status') ?? '')
  const [listingAge, setListingAge] = useState(params.get('age_days') ?? '')
  const [regions, setRegions] = useState<string[]>([])
  const [province, setProvince] = useState(params.get('province') ?? '')
  const [condition, setCondition] = useState(params.get('condition') ?? '')
  const [minPrice, setMinPrice] = useState(params.get('min_price') ?? '')
  const [maxPrice, setMaxPrice] = useState(params.get('max_price') ?? '')
  const [debouncedMinPrice, setDebouncedMinPrice] = useState(params.get('min_price') ?? '')
  const [debouncedMaxPrice, setDebouncedMaxPrice] = useState(params.get('max_price') ?? '')
  const [sort, setSort] = useState(params.get('sort') ?? 'newest')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [promotionPackages, setPromotionPackages] = useState<PromotionPackages | null>(null)
  const [listingQuote, setListingQuote] = useState<{ fee: number; remaining: number; month_key: string } | null>(null)
  const [page, setPage] = useState(Number.isInteger(initialPageParam) && initialPageParam > 1 ? initialPageParam - 1 : 0)
  const [totalElements, setTotalElements] = useState(0)
  const [totalPages, setTotalPages] = useState(0)
  const [favoriteBusyIds, setFavoriteBusyIds] = useState<Set<number>>(() => new Set())
  const [statusBusyIds, setStatusBusyIds] = useState<Set<number>>(() => new Set())
  const [filterOpen, setFilterOpen] = useState(false)
  const filterTriggerRef = useRef<HTMLButtonElement>(null)
  const filterDialogRef = useRef<HTMLElement>(null)
  const priceRangeInvalid = Boolean(minPrice && maxPrice && Number(minPrice) > Number(maxPrice))

  useEffect(() => {
    if (!filterOpen) return
    const previousOverflow = document.body.style.overflow
    const filterTrigger = filterTriggerRef.current
    document.body.style.overflow = 'hidden'
    const focusable = () => Array.from(filterDialogRef.current?.querySelectorAll<HTMLElement>('button, input, select, [tabindex]:not([tabindex="-1"])') ?? [])
    focusable()[0]?.focus()
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setFilterOpen(false); return }
      if (event.key !== 'Tab') return
      const items = focusable()
      if (!items.length) { event.preventDefault(); return }
      const first = items[0]
      const last = items[items.length - 1]
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus() }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
      filterTrigger?.focus()
    }
  }, [filterOpen])

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedMinPrice(minPrice)
      setDebouncedMaxPrice(maxPrice)
    }, 350)
    return () => window.clearTimeout(timer)
  }, [minPrice, maxPrice])

  useEffect(() => {
    if (favorites || mine) return
    const next = new URLSearchParams()
    if (q.trim()) next.set('q', q.trim())
    if (category) next.set('category', category)
    if (sellerId) next.set('seller_id', sellerId)
    if (province) next.set('province', province)
    if (condition) next.set('condition', condition)
    if (minPrice) next.set('min_price', minPrice)
    if (maxPrice) next.set('max_price', maxPrice)
    if (sort !== 'newest') next.set('sort', sort)
    if (page > 0) next.set('page', String(page + 1))
    const query = next.toString()
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`)
  }, [q, category, sellerId, province, condition, minPrice, maxPrice, sort, page, favorites, mine])

  useEffect(() => {
    if (favorites || mine) return
    let cancelled = false
    productRequest<string[]>('products/regions', accessToken)
      .then(({ data }) => { if (!cancelled) setRegions(data) })
      .catch(() => { /* Regions are optional for browsing. */ })
    productRequest<Category[]>('categories', accessToken)
      .then(({ data }) => setCategories(data))
      .catch(() => { /* Categories are optional for browsing. */ })
    return () => { cancelled = true }
  }, [accessToken, favorites, mine])

  useEffect(() => {
    if (!mine) return
    let cancelled = false
    productRequest<{ fee: number; remaining: number; month_key: string }>('me/listing-quota', accessToken)
      .then(({ data }) => { if (!cancelled) setListingQuote(data) })
      .catch(() => { if (!cancelled) setListingQuote(null) })
    return () => { cancelled = true }
  }, [accessToken, mine])

  useEffect(() => {
    if (!mine) return
    let cancelled = false
    productRequest<PromotionPackages>('me/promotion-packages', accessToken)
      .then(({ data }) => { if (!cancelled) setPromotionPackages(data) })
      .catch(() => { if (!cancelled) setPromotionPackages(null) })
    return () => { cancelled = true }
  }, [accessToken, mine])

  useEffect(() => {
    let cancelled = false
    const p = new URLSearchParams({ 'page[number]': String(page), 'page[size]': '12' })
    if (q.trim()) p.set('q', q.trim())
    if (category && !favorites) p.set('filter[category_id]', category)
    if (sellerId && !favorites) p.set('filter[seller_id]', sellerId)
    if (province && !favorites && !mine) p.set('filter[province]', province)
    if (condition && !favorites) p.set('filter[condition]', condition)
    if (debouncedMinPrice && !favorites) p.set('filter[min_price]', debouncedMinPrice)
    if (debouncedMaxPrice && !favorites) p.set('filter[max_price]', debouncedMaxPrice)
    if (sort && !favorites) p.set('sort', sort)
    if (mine && listingStatus) p.set('filter[status]', listingStatus)
    if (mine && listingAge) p.set('filter[age_days]', listingAge)
    if (mine && sort === 'oldest') p.set('sort', 'oldest')
    const endpoint = favorites ? `me/favorites?${p}` : `${mine ? 'me/products' : 'products'}?${p}`
    if (priceRangeInvalid && !favorites) {
      setError('')
      setLoading(false)
      return () => { cancelled = true }
    }
    if (!favorites && (minPrice !== debouncedMinPrice || maxPrice !== debouncedMaxPrice)) {
      setError('')
      setLoading(false)
      return () => { cancelled = true }
    }
    setLoading(true)
    setError('')
    productRequest<ProductPage>(endpoint, accessToken)
      .then(({ data }) => {
        if (!cancelled) { setProducts(data.content); setTotalPages(data.totalPages); setTotalElements(data.totalElements) }
      })
      .catch((cause: Error) => { if (!cancelled) setError(cause.message) })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [accessToken, q, category, sellerId, province, condition, minPrice, maxPrice, debouncedMinPrice, debouncedMaxPrice, sort, page, mine, favorites, listingStatus, listingAge, priceRangeInvalid])

  async function reconfirmListing(product: Product) {
    try { await productRequest(`me/products/${product.id}/reconfirm`, accessToken, { method: 'POST' }); setNotice(`Đã xác nhận “${product.title}” vẫn còn bán.`) }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Không thể xác nhận tin.') }
  }

  async function updateListingStatus(product: Product) {
    const status = product.status === 'active' ? 'draft' : 'pending_review'
    setStatusBusyIds((current) => new Set(current).add(product.id))
    setError(''); setNotice('')
    try {
      const result = await productRequest<Product>(`products/${product.id}/status`, accessToken, {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ status }),
      })
      setProducts((current) => current.map((item) => item.id === product.id ? result.data : item))
      setNotice(result.message)
    } catch (cause) { setError((cause as Error).message) }
    finally { setStatusBusyIds((current) => { const next = new Set(current); next.delete(product.id); return next }) }
  }

  async function deleteListing(product: Product) {
    if (!window.confirm(`Xóa tin “${product.title}”? Không thể hoàn tác.`)) return
    setStatusBusyIds((current) => new Set(current).add(product.id)); setError(''); setNotice('')
    try {
      const result = await productRequest<null>(`products/${product.id}`, accessToken, { method: 'DELETE' })
      setProducts((current) => current.filter((item) => item.id !== product.id))
      setTotalElements((current) => Math.max(0, current - 1))
      setNotice(result.message)
    } catch (cause) { setError((cause as Error).message) }
    finally { setStatusBusyIds((current) => { const next = new Set(current); next.delete(product.id); return next }) }
  }

  async function payListingFee(product: Product) {
    setStatusBusyIds((current) => new Set(current).add(product.id)); setError(''); setNotice('')
    try {
      const quote = (await productRequest<{ month_key: string; free_quota: number; used: number; remaining: number; fee: number }>(`me/products/${product.id}/publication-quote`, accessToken)).data
      const amount = new Intl.NumberFormat('vi-VN').format(quote.fee)
      const description = quote.fee === 0
        ? `Hạn mức ${quote.month_key}: còn ${quote.remaining} lượt miễn phí. Xuất bản tin này?`
        : `Hạn mức tháng ${quote.month_key} đã hết. Phí đăng tin là ${amount}đ, trừ từ ví H-Smart. Xác nhận thanh toán?`
      if (!window.confirm(description)) return
      const result = await productRequest<Product>(`me/products/${product.id}/publication-payment`, accessToken, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ expected_fee: quote.fee }) })
      setProducts((current) => current.map((item) => item.id === product.id ? result.data : item)); setNotice(result.message)
    } catch (cause) { setError((cause as Error).message) }
    finally { setStatusBusyIds((current) => { const next = new Set(current); next.delete(product.id); return next }) }
  }

  async function buyPromotion(product: Product, packageType: 'boost' | 'vip') {
    setStatusBusyIds((current) => new Set(current).add(product.id)); setError(''); setNotice('')
    try {
      const packages = (await productRequest<PromotionPackages>('me/promotion-packages', accessToken)).data
      const plan = packages[packageType]
      const price = new Intl.NumberFormat('vi-VN').format(plan.fee)
      const confirmed = window.confirm(`${packageType === 'vip' ? 'Gói VIP' : 'Gói đẩy tin'} · ${price}đ / ${plan.days} ngày. Ưu tiên hiển thị trong phạm vi ${plan.scope.toLowerCase()}, theo lượt luân phiên; không đảm bảo luôn đứng đầu. Trừ từ ví H-Smart?`)
      if (!confirmed) return
      const result = await productRequest<{ product: Product; purchase: { starts_at: string; expires_at: string } }>(`me/products/${product.id}/promotions`, accessToken, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ package_type: packageType, expected_fee: plan.fee, idempotency_key: crypto.randomUUID() }) })
      setProducts((current) => current.map((item) => item.id === product.id ? result.data.product : item))
      setNotice(`${result.message} Gói kết thúc lúc ${new Date(result.data.purchase.expires_at).toLocaleString('vi-VN')}.`)
    } catch (cause) { setError((cause as Error).message) }
    finally { setStatusBusyIds((current) => { const next = new Set(current); next.delete(product.id); return next }) }
  }

  async function toggleFavorite(product: Product) {
    if (!accessToken || favoriteBusyIds.has(product.id)) return
    setFavoriteBusyIds((current) => new Set(current).add(product.id))
    setError(''); setNotice('')
    try {
      const result = product.is_favorite
        ? await productRequest<null>(`me/favorites/${product.id}`, accessToken, { method: 'DELETE' })
        : await productRequest<null>('me/favorites', accessToken, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ product_id: product.id }) })
      if (favorites) {
        setProducts((current) => current.filter((item) => item.id !== product.id))
      } else {
        setProducts((current) => current.map((item) => item.id === product.id ? { ...item, is_favorite: !product.is_favorite } : item))
      }
      setNotice(result.message)
    } catch (cause) { setError((cause as Error).message) }
    finally { setFavoriteBusyIds((current) => { const next = new Set(current); next.delete(product.id); return next }) }
  }

  function applySearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault(); setPage(0); setQ(query); setNotice('')
  }

  function clearFilters() {
    setQuery(''); setQ(''); setCategory(''); setSellerId(''); setProvince(''); setCondition(''); setMinPrice(''); setMaxPrice(''); setSort('newest'); setPage(0)
  }

  const activeFilters = [
    ...(q.trim() ? [{ label: `Từ khóa: ${q.trim()}`, clear: () => { setQuery(''); setQ(''); setPage(0) } }] : []),
    ...(category ? [{ label: categories.find((item) => String(item.id) === category)?.name ?? 'Danh mục', clear: () => { setCategory(''); setPage(0) } }] : []),
    ...(province ? [{ label: province, clear: () => { setProvince(''); setPage(0) } }] : []),
    ...(condition ? [{ label: conditions.find((item) => item.id === condition)?.label ?? 'Tình trạng', clear: () => { setCondition(''); setPage(0) } }] : []),
    ...(minPrice ? [{ label: `Từ ${new Intl.NumberFormat('vi-VN').format(Number(minPrice))} ₫`, clear: () => { setMinPrice(''); setPage(0) } }] : []),
    ...(maxPrice ? [{ label: `Đến ${new Intl.NumberFormat('vi-VN').format(Number(maxPrice))} ₫`, clear: () => { setMaxPrice(''); setPage(0) } }] : []),
  ]

  const title = favorites ? 'Sản phẩm yêu thích' : mine ? 'Sản phẩm của tôi' : sellerId ? `Gian hàng${products[0]?.seller?.name ? ` · ${products[0].seller.name}` : ''}` : 'Khám phá sản phẩm'

  return <main className="mx-auto max-w-frame px-4 py-5 sm:py-10 xl:px-0">
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 sm:mb-6">
      <h1 className="text-2xl font-bold tracking-tight sm:text-4xl">{title}</h1>
      {mine && <Button onClick={() => navigate('/sell')}>Đăng bán</Button>}
    </div>

    {!favorites && !mine && <>
      <form onSubmit={applySearch} className="flex gap-2 rounded-2xl border border-black/10 bg-[#f6f7f8] p-2 focus-within:border-[#e65332]/60 focus-within:ring-4 focus-within:ring-[#e65332]/10">
        <Search className="ml-2 mt-2.5 shrink-0 text-black/40" size={19} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} maxLength={200} placeholder="Tìm sản phẩm…" aria-label="Tìm sản phẩm" className="min-w-0 flex-1 bg-transparent px-1 py-2 text-sm outline-none" />
        <button type="submit" className="rounded-xl bg-[#e65332] px-4 text-sm font-semibold text-white hover:bg-[#cc4528]">Tìm kiếm</button>
      </form>

      <div className="mt-2 flex gap-2 lg:hidden"><button ref={filterTriggerRef} type="button" onClick={() => setFilterOpen(true)} className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-black/10 bg-white text-sm font-semibold"><SlidersHorizontal size={16}/>Lọc{[category,province,condition,minPrice,maxPrice].filter(Boolean).length>0&&<span className="rounded-full bg-[#fff0eb] px-2 text-xs text-[#d94322]">{[category,province,condition,minPrice,maxPrice].filter(Boolean).length}</span>}</button><label className="flex h-11 flex-1 items-center gap-2 rounded-xl border border-black/10 bg-white px-3 text-xs">Sắp xếp<select aria-label="Sắp xếp sản phẩm" className="min-w-0 flex-1 bg-transparent text-sm" value={sort} onChange={(event) => { setSort(event.target.value); setPage(0) }}><option value="newest">Mới nhất</option><option value="price_asc">Giá thấp</option><option value="price_desc">Giá cao</option></select></label></div>
      {filterOpen && <div className="fixed inset-0 z-50 flex items-end bg-black/40 lg:hidden" onClick={() => setFilterOpen(false)}>
        <section ref={filterDialogRef} role="dialog" aria-modal="true" aria-labelledby="mobile-filters-title" className="max-h-[100dvh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] shadow-2xl" onClick={(event) => event.stopPropagation()}>
          <div className="mb-4 flex items-center justify-between"><h2 id="mobile-filters-title" className="text-lg font-bold">Lọc sản phẩm</h2><button type="button" onClick={() => setFilterOpen(false)} aria-label="Đóng bộ lọc" className="rounded-full px-3 py-2 text-sm">Đóng</button></div>
          <div className="grid gap-3">
            <label className="text-xs font-medium">Danh mục<select className={`${controlClass} mt-1`} value={category} onChange={(event) => { setCategory(event.target.value); setPage(0) }}><option value="">Tất cả danh mục</option>{categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
            {(regions.length > 0 || province) && <label className="mt-2 block text-xs font-medium">Tỉnh hoặc thành phố<select className={`${controlClass} mt-1`} value={province} onChange={(event) => { setProvince(event.target.value); setPage(0) }}><option value="">Tất cả khu vực</option>{province && !regions.includes(province) && <option value={province}>{province}</option>}{regions.map((region) => <option key={region} value={region}>{region}</option>)}</select></label>}
            <label className="text-xs font-medium">Tình trạng<select className={`${controlClass} mt-1`} value={condition} onChange={(event) => { setCondition(event.target.value); setPage(0) }}>{conditions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
            <div className="grid grid-cols-2 gap-3"><label className="text-xs font-medium">Giá từ (₫)<input className={`${controlClass} mt-1`} type="number" inputMode="numeric" min="1" placeholder="Ví dụ: 100000" value={minPrice} aria-invalid={priceRangeInvalid} onChange={(event) => { setMinPrice(event.target.value); setPage(0) }} /></label><label className="text-xs font-medium">Giá đến (₫)<input className={`${controlClass} mt-1`} type="number" inputMode="numeric" min="1" placeholder="Ví dụ: 5000000" value={maxPrice} aria-invalid={priceRangeInvalid} onChange={(event) => { setMaxPrice(event.target.value); setPage(0) }} /></label></div>
            <div className="grid grid-cols-2 gap-2"><button type="button" onClick={clearFilters} className="h-11 rounded-xl border text-sm">Xóa lọc</button><button type="button" onClick={() => setFilterOpen(false)} className="h-11 rounded-xl bg-[#e65332] text-sm font-semibold text-white">Xem {totalElements} sản phẩm</button></div>
          </div>
        </section>
      </div>}
    </>}

    {priceRangeInvalid && !favorites && <p role="alert" className="mt-3 text-sm text-red-700">Giá từ phải nhỏ hơn hoặc bằng giá đến.</p>}

    {mine && <div className="mb-5 flex flex-wrap gap-3"><label className="block max-w-xs text-xs font-medium text-black/60">Trạng thái tin<select className={`${controlClass} mt-1`} value={listingStatus} onChange={(event) => { setListingStatus(event.target.value); setPage(0) }}><option value="">Tất cả trạng thái</option>{Object.entries(myListingStatusLabel).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label className="block max-w-xs text-xs font-medium text-black/60">Đã đăng<select className={`${controlClass} mt-1`} value={listingAge} onChange={(event) => { setListingAge(event.target.value); setPage(0) }}><option value="">Mọi thời gian</option><option value="30">Trên 30 ngày</option><option value="60">Trên 60 ngày</option><option value="90">Trên 90 ngày</option></select></label><label className="block max-w-xs text-xs font-medium text-black/60">Sắp xếp<select className={`${controlClass} mt-1`} value={sort} onChange={(event) => { setSort(event.target.value); setPage(0) }}><option value="newest">Mới đăng trước</option><option value="oldest">Lâu nhất trước</option></select></label></div>}

    {notice && <p role="status" className="mt-4 text-sm text-emerald-700">{notice}</p>}
    {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
    <div className={`mt-4 sm:mt-6 ${!favorites && !mine ? 'lg:grid lg:grid-cols-[232px_minmax(0,1fr)] lg:items-start lg:gap-6' : ''}`}>
      {!favorites && !mine && <aside aria-label="Bộ lọc sản phẩm" className="mb-5 hidden rounded-2xl border border-black/10 bg-white p-4 shadow-sm lg:sticky lg:top-36 lg:block">
        <div className="mb-4 flex items-center justify-between"><h2 className="text-sm font-bold">Bộ lọc</h2><button type="button" onClick={clearFilters} className="text-xs font-medium text-[#d94322] hover:underline">Xóa tất cả</button></div>
        <fieldset><legend className="mb-2 text-xs font-semibold text-black/75">Danh mục</legend><div className="max-h-56 space-y-1 overflow-y-auto">{categories.map((item) => <label key={item.id} className="flex cursor-pointer items-center gap-2 rounded-lg px-1.5 py-1.5 text-xs text-black/70 hover:bg-[#fff6f2]"><input type="radio" name="desktop-category" checked={category === String(item.id)} onChange={() => { setCategory(String(item.id)); setPage(0) }} className="accent-[#e65332]" />{item.name}</label>)}</div></fieldset>
        {(regions.length > 0 || province) && <label className="mt-2 block text-xs font-medium">Tỉnh hoặc thành phố<select className={`${controlClass} mt-1`} value={province} onChange={(event) => { setProvince(event.target.value); setPage(0) }}><option value="">Tất cả khu vực</option>{province && !regions.includes(province) && <option value={province}>{province}</option>}{regions.map((region) => <option key={region} value={region}>{region}</option>)}</select></label>}
        <label className="mt-4 block text-xs font-semibold text-black/75">Tình trạng<select className={`${controlClass} mt-2 font-normal`} value={condition} onChange={(event) => { setCondition(event.target.value); setPage(0) }}>{conditions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</select></label>
        <fieldset className="mt-4"><legend className="mb-2 text-xs font-semibold text-black/75">Khoảng giá</legend><div className="grid grid-cols-2 gap-2"><label className="text-[11px] text-black/55">Từ<input className={`${controlClass} mt-1 px-2 text-xs`} type="number" inputMode="numeric" min="1" placeholder="100.000" value={minPrice} aria-invalid={priceRangeInvalid} onChange={(event) => { setMinPrice(event.target.value); setPage(0) }} /></label><label className="text-[11px] text-black/55">Đến<input className={`${controlClass} mt-1 px-2 text-xs`} type="number" inputMode="numeric" min="1" placeholder="5.000.000" value={maxPrice} aria-invalid={priceRangeInvalid} onChange={(event) => { setMaxPrice(event.target.value); setPage(0) }} /></label></div></fieldset>
      </aside>}
      <div className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><p className="text-sm text-black/55" aria-live="polite">{loading ? 'Đang tìm sản phẩm…' : !priceRangeInvalid ? `Tìm thấy ${totalElements} sản phẩm` : 'Kiểm tra khoảng giá'}</p><label className="hidden items-center gap-2 text-xs text-black/60 lg:flex">Sắp xếp<select className="h-10 rounded-xl border border-black/10 bg-white px-3 text-sm text-black" value={sort} onChange={(event) => { setSort(event.target.value); setPage(0) }}><option value="newest">Mới nhất</option><option value="price_asc">Giá thấp đến cao</option><option value="price_desc">Giá cao đến thấp</option></select></label></div>
      {activeFilters.length > 0 && <div className="mb-4 flex flex-wrap items-center gap-2" aria-label="Bộ lọc đang áp dụng">{activeFilters.map((filter) => <button key={filter.label} type="button" onClick={filter.clear} className="inline-flex items-center gap-1.5 rounded-full bg-[#fff0eb] px-3 py-1.5 text-xs font-medium text-[#b83b21] hover:bg-[#ffe2d7]">{filter.label}<span aria-hidden="true">×</span><span className="sr-only">Bỏ bộ lọc {filter.label}</span></button>)}<button type="button" onClick={clearFilters} className="px-2 py-1.5 text-xs font-medium text-black/55 underline">Xóa tất cả</button></div>}
      {loading ? <p className="text-sm text-black/60" role="status">Đang tải sản phẩm…</p> : priceRangeInvalid && !favorites ? null : products.length === 0 ? <div className="rounded-2xl border border-dashed border-black/20 p-10 text-center">{favorites ? <><Heart className="mx-auto mb-3 text-black/40" size={26} /><h2 className="font-semibold">Bạn chưa lưu sản phẩm nào</h2><p className="mt-2 text-sm text-black/55">Chọn biểu tượng trái tim trên sản phẩm để lưu lại và xem sau.</p><Button variant="outline" className="mt-5" onClick={() => navigate('/products')}>Tìm sản phẩm</Button></> : mine ? <><h2 className="font-semibold">Bạn chưa đăng sản phẩm nào</h2><p className="mt-2 text-sm text-black/55">Đăng món đồ bạn không còn dùng để bắt đầu bán.</p><Button className="mt-5" onClick={() => navigate('/sell')}>Đăng bán sản phẩm</Button></> : <p className="text-sm text-black/60">Không tìm thấy sản phẩm phù hợp.</p>}</div> : <div className={`grid grid-cols-2 gap-4 sm:grid-cols-3 ${!mine && !favorites ? 'lg:grid-cols-3 xl:grid-cols-4' : 'lg:grid-cols-4 xl:grid-cols-5'}`}>{products.map((product, index) => <div key={product.id}><ProductCard product={product} priority={index < 5} onClick={() => navigate(`/products/${product.id}`)} onToggleFavorite={!mine && accessToken ? () => toggleFavorite(product) : undefined} favoriteBusy={favoriteBusyIds.has(product.id)} />{mine && <div className="mt-2 space-y-2"><p className="text-xs text-black/55">Trạng thái: <strong className="text-black">{myListingStatusLabel[product.status] ?? 'Đang được kiểm tra'}</strong></p>{product.status === 'hidden' && product.hide_reason && <p className="text-xs text-amber-800">Lý do ẩn: {product.hide_reason}</p>}{product.status === 'active' && (product.days_listed ?? 0) >= 60 && <button type="button" onClick={() => void reconfirmListing(product)} className="w-full rounded-xl border border-amber-300 px-3 py-2 text-xs font-medium text-amber-900">Xác nhận vẫn còn bán</button>}{product.status === 'pending_listing_payment' && <><p className="text-xs text-black/55">{listingQuote ? `Phí đăng tin hiện tại tháng ${listingQuote.month_key}: ${new Intl.NumberFormat('vi-VN').format(listingQuote.fee)}đ · còn ${listingQuote.remaining} lượt miễn phí.` : 'Đang tải phí đăng tin hiện tại…'}</p><button type="button" onClick={() => void payListingFee(product)} disabled={statusBusyIds.has(product.id)} className="w-full rounded-xl bg-[#e65332] px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{statusBusyIds.has(product.id) ? 'Đang xác nhận…' : 'Xem phí và xuất bản'}</button></>}{product.status === 'active' && <><p className="text-xs text-black/55">{product.scheduled_promotion ? `${product.scheduled_promotion.package_type === 'vip' ? 'VIP' : 'Đẩy tin'} đã mua · hiệu lực đến ${new Date(product.scheduled_promotion.expires_at).toLocaleString('vi-VN')}` : product.promotion ? `${product.promotion.package_type === 'vip' ? 'VIP' : 'Đẩy tin'} đến ${new Date(product.promotion.expires_at).toLocaleString('vi-VN')}` : 'Chưa có gói ưu tiên'}</p><div className="grid grid-cols-2 gap-2"><button type="button" onClick={() => void buyPromotion(product, 'boost')} disabled={statusBusyIds.has(product.id)} className="rounded-xl border border-sky-200 px-2 py-2 text-[11px] font-medium text-sky-800 disabled:opacity-50">Đẩy · {promotionPackages ? `${new Intl.NumberFormat('vi-VN').format(promotionPackages.boost.fee)}đ / ${promotionPackages.boost.days} ngày` : '10.000đ / 3 ngày'}</button><button type="button" onClick={() => void buyPromotion(product, 'vip')} disabled={statusBusyIds.has(product.id)} className="rounded-xl border border-amber-200 px-2 py-2 text-[11px] font-medium text-amber-900 disabled:opacity-50">VIP · {promotionPackages ? `${new Intl.NumberFormat('vi-VN').format(promotionPackages.vip.fee)}đ / ${promotionPackages.vip.days} ngày` : '15.000đ / 7 ngày'}</button></div></>}{['active', 'draft', 'hidden'].includes(product.status) && <button type="button" onClick={() => void updateListingStatus(product)} disabled={statusBusyIds.has(product.id)} className="w-full rounded-xl border border-black/15 px-3 py-2 text-xs font-medium hover:border-[#e65332] hover:text-[#e65332] disabled:opacity-50">{statusBusyIds.has(product.id) ? 'Đang cập nhật…' : product.status === 'active' ? 'Tạm ẩn tin' : 'Gửi duyệt lại'}</button>}{!['reserved', 'sold'].includes(product.status) && <button type="button" onClick={() => void deleteListing(product)} disabled={statusBusyIds.has(product.id)} className="w-full rounded-xl border border-red-200 px-3 py-2 text-xs font-medium text-red-700 hover:border-red-500 disabled:opacity-50">Xóa tin đăng</button>}</div>}</div>)}</div>}
      {totalPages > 1 && <div className="mt-8 flex items-center justify-center gap-2"><button type="button" onClick={() => setPage((current) => Math.max(0, current - 1))} disabled={page === 0 || loading} className="rounded-full border border-black/20 px-4 py-2 text-sm disabled:opacity-40">Trước</button><span className="text-sm text-black/60">Trang {page + 1} / {totalPages}</span><button type="button" onClick={() => setPage((current) => Math.min(totalPages - 1, current + 1))} disabled={page >= totalPages - 1 || loading} className="rounded-full border border-black/20 px-4 py-2 text-sm disabled:opacity-40">Sau</button></div>}
      </div>
    </div>
  </main>
}

export { default as ProductDetailPage } from './ProductDetailPage'
