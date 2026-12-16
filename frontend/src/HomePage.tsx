import { useEffect, useState } from 'react'
import { ArrowRight, ChevronLeft, ChevronRight, ShoppingBag } from 'lucide-react'
import type { Category, Product, ProductPage } from './productApi'
import { productRequest } from './productApi'
import ProductCard from './components/ProductCard'

type HomePageProps = { isAuthenticated: boolean; accessToken: string; navigate: (path: string) => void }
const slides = [
  { title: 'Đồ dùng cho căn bếp', subtitle: 'Tìm nồi cơm điện, bếp và dụng cụ nấu ăn đã qua sử dụng.', image: 'kitchen', categories: ['do-nha-bep', 'do-cu-noi-com-dien'], action: 'Khám phá đồ nhà bếp' },
  { title: 'Nội thất cho phòng nhỏ', subtitle: 'Tìm bàn học, ghế và nội thất phù hợp với không gian của bạn.', image: 'interior', categories: ['noi-that', 'do-cu-ban-ghe-an'], action: 'Xem nội thất' },
  { title: 'Đồ điện gia dụng cũ', subtitle: 'Tìm quạt, đèn bàn và các thiết bị cho sinh hoạt hằng ngày.', image: 'appliances', categories: ['do-dien-gia-dung', 'do-cu-quat-dien'], action: 'Xem đồ điện gia dụng' },
]

const categoryPhotos: Partial<Record<string, string>> = {
  'do-nha-bep': 'kitchen',
  'do-dien-gia-dung': 'appliances',
  'noi-that': 'interior',
  'tu-lanh': 'fridge',
  'giuong-ngu': 'bedroom',
  'do-gia-dung': 'household',
  'do-cu-noi-com-dien': 'kitchen',
  'do-cu-ban-ghe-an': 'interior',
  'do-cu-quat-dien': 'appliances',
  'do-cu-tu-lanh': 'fridge',
  'do-cu-giuong-nem': 'bedroom',
  'do-cu-noi-chao': 'household',
}

export default function HomePage({ isAuthenticated, accessToken, navigate }: HomePageProps) {
  const [categories, setCategories] = useState<Category[]>([])
  const [products, setProducts] = useState<Product[]>([])
  const [slide, setSlide] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [favoriteBusyIds, setFavoriteBusyIds] = useState<Set<number>>(() => new Set())

  useEffect(() => {
    let cancelled = false
    Promise.all([
      productRequest<Category[]>('categories', ''),
      productRequest<ProductPage>('products?page[number]=0&page[size]=10&sort=newest', accessToken),
    ]).then(([categoryResult, productResult]) => {
      if (cancelled) return
      setCategories(categoryResult.data)
      setProducts(productResult.data.content)
    }).catch((cause: Error) => {
      if (!cancelled) setError(cause.message || 'Không tải được dữ liệu cửa hàng.')
    }).finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [accessToken])

  async function toggleFavorite(product: Product) {
    if (!accessToken || favoriteBusyIds.has(product.id)) return
    setFavoriteBusyIds((current) => new Set(current).add(product.id))
    setError('')
    try {
      if (product.is_favorite) await productRequest<null>(`me/favorites/${product.id}`, accessToken, { method: 'DELETE' })
      else await productRequest<null>('me/favorites', accessToken, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ product_id: product.id }) })
      setProducts((current) => current.map((item) => item.id === product.id ? { ...item, is_favorite: !product.is_favorite } : item))
    } catch (cause) { setError((cause as Error).message) }
    finally { setFavoriteBusyIds((current) => { const next = new Set(current); next.delete(product.id); return next }) }
  }

  function moveSlide(offset: number) {
    setSlide((current) => (current + offset + slides.length) % slides.length)
  }

  const featured = slides[slide]
  const featuredCategory = featured.categories.map((slug) => categories.find((category) => category.slug === slug)).find(Boolean)
  const featuredPath = featuredCategory ? `/products?category=${featuredCategory.id}` : '/products'

  const featuredCategories = [
    ...categories.filter(({ slug }) => categoryPhotos[slug]),
    ...categories.filter(({ slug }) => !categoryPhotos[slug]),
  ].slice(0, 8)

  return <main className="font-vietnamese min-h-screen bg-[#f5f5f5] pb-12 text-[#222]">
    <div className="mx-auto w-[min(calc(100%-24px),1200px)] pt-4 sm:w-[min(calc(100%-40px),1200px)] sm:pt-5">
      <section className="overflow-hidden rounded-2xl border border-black/10 bg-white sm:grid sm:grid-cols-2" aria-label="Gợi ý mua sắm">
        <div className="relative aspect-[2/1] overflow-hidden bg-[#f0eeeb] sm:col-start-2 sm:row-start-1 sm:aspect-auto">
          <img key={featured.image} src={`/storefront/${featured.image}.webp`} alt="" width={600} height={400} fetchPriority={slide === 0 ? 'high' : 'auto'} className="absolute inset-0 h-full w-full object-cover" />
        </div>
        <div className="flex min-w-0 flex-col items-start p-5 sm:col-start-1 sm:row-start-1 sm:p-8 lg:p-10">
          <div aria-live="polite" aria-atomic="true">
            <h1 className="text-2xl font-bold tracking-tight sm:text-4xl">{featured.title}</h1>
            <p className="mt-2 max-w-sm text-sm leading-6 text-black/65 sm:mt-3 sm:text-base">{featured.subtitle}</p>
          </div>
          <button type="button" onClick={() => navigate(featuredPath)} className="mt-4 inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#c9391f] px-4 text-sm font-semibold text-white hover:bg-[#a82f19] sm:mt-5">{featured.action}<ArrowRight size={16} /></button>
          <div className="mt-4 flex items-center gap-3 sm:mt-5">
            <button type="button" aria-label="Banner trước" onClick={() => moveSlide(-1)} className="grid h-11 w-11 place-items-center rounded-full border border-black/15 hover:bg-black/5"><ChevronLeft size={20} /></button>
            <span className="text-xs tabular-nums text-black/60" aria-label={`Banner ${slide + 1} trên ${slides.length}`}>{slide + 1} / {slides.length}</span>
            <button type="button" aria-label="Banner tiếp theo" onClick={() => moveSlide(1)} className="grid h-11 w-11 place-items-center rounded-full border border-black/15 hover:bg-black/5"><ChevronRight size={20} /></button>
          </div>
        </div>
      </section>

      <section id="categories" className="mt-4 scroll-mt-36 rounded-2xl bg-white p-4 shadow-sm sm:p-5" aria-labelledby="home-categories-title">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2"><h2 id="home-categories-title" className="text-base font-bold">Danh mục nổi bật</h2><button type="button" onClick={() => navigate('/products')} className="text-sm font-semibold text-[#b9341c] hover:underline">Toàn bộ danh mục</button></div>
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-6 lg:grid-cols-8">
          {featuredCategories.map((category) => {
            const photo = categoryPhotos[category.slug]
            return <button key={category.id} type="button" onClick={() => navigate(`/products?category=${category.id}`)} className="group min-w-0 text-left text-xs font-medium hover:text-[#b9341c] sm:text-sm">
              <span className="mb-2 grid aspect-[4/3] w-full place-items-center overflow-hidden rounded-xl bg-[#f4f2ef]">
                {photo ? <img src={`/storefront/${photo}.webp`} alt="" width={160} height={120} loading="lazy" className="h-full w-full object-cover transition group-hover:scale-105 motion-reduce:transition-none" /> : <ShoppingBag size={24} aria-hidden="true" />}
              </span>
              {category.name}
            </button>
          })}
          {categories.length === 0 && <p className="col-span-full py-3 text-sm text-black/60">{loading ? 'Đang tải danh mục…' : 'Chưa có danh mục sản phẩm.'}</p>}
        </div>
      </section>

      <section className="mt-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-2xl bg-white px-4 py-3"><div><h2 className="text-sm font-bold sm:text-base">Mới đăng</h2></div><button type="button" onClick={() => navigate('/products')} className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#d94322] hover:underline">Xem tất cả <ArrowRight size={16} /></button></div>

          {error && <div role="alert" className="mt-2 border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</div>}
          {loading ? <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{Array.from({ length: 10 }, (_, index) => <div key={index} className="aspect-[.78] animate-pulse bg-white" />)}</div>
            : products.length === 0 ? <div className="mt-2 grid min-h-[230px] place-content-center justify-items-center gap-3 bg-white px-5 text-center"><ShoppingBag size={34} className="text-[#ee4d2d]" /><p className="text-sm text-[#666]">Chưa có sản phẩm đang bán.</p><button type="button" onClick={() => navigate('/products')} className="text-sm font-semibold text-[#ee4d2d]">Khám phá sản phẩm</button></div>
              : <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">{products.map((product, index) => <ProductCard key={product.id} product={product} priority={index < 5} onClick={() => navigate(`/products/${product.id}`)} onToggleFavorite={isAuthenticated ? () => toggleFavorite(product) : undefined} favoriteBusy={favoriteBusyIds.has(product.id)} />)}</div>}
        </div>
      </section>
    </div>
  </main>
}
