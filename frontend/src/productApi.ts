export type ProductImage = { id: number; url: string; sort_order: number }
export type Product = {
  id: number; seller_id: number; title: string; description: string; price: number
  province?: string | null; district?: string | null; operating_status?: string | null; handover_method?: string | null
  condition: string; status: string; hide_reason?: string | null; images: ProductImage[]; created_at: string; updated_at: string; days_listed?: number | null
  negotiable: boolean; min_price: number | null
  category_id: number | null; category: { id: number; name: string; slug: string } | null
  seller?: { id: number; name: string } | null
  seller_completed_sales_count?: number
  seller_review_average?: number | null
  seller_review_count?: number
  rating_average?: number | null; review_count?: number
  is_favorite?: boolean
  publication?: { status: string; month_key: string; fee_amount: number; published_at: string | null } | null
  promotion?: { package_type: 'boost' | 'vip'; fee_amount: number; starts_at: string; expires_at: string } | null
  scheduled_promotion?: { package_type: 'boost' | 'vip'; starts_at: string; expires_at: string } | null
}
export type Category = { id: number; name: string; slug: string }
export type ProductPage = { content: Product[]; pageNo: number; pageSize: number; totalElements: number; totalPages: number; last: boolean }
export type ProductResult<T> = { status: string; message: string; data: T; errors?: Record<string, string[]> }

export const statusLabel: Record<string, string> = {
  draft: 'Bản nháp', pending_review: 'Chờ duyệt', pending_listing_payment: 'Chờ phí đăng tin', active: 'Đang bán',
  reserved: 'Đã giữ chỗ', sold: 'Đã bán', hidden: 'Đã ẩn',
}
export const conditionLabel: Record<string, string> = {
  new: 'Mới', like_new: 'Như mới', good: 'Còn tốt', fair: 'Đã qua sử dụng',
}

export async function productRequest<T>(path: string, token: string, options: RequestInit = {}): Promise<ProductResult<T>> {
  let response: Response
  try {
    response = await fetch(`/api/v1/${path}`, {
      ...options,
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}`, ...options.headers },
    })
  } catch { throw new Error('Không kết nối được với máy chủ. Thử lại sau nhé.') }
  const result = await response.json() as ProductResult<T>
  if (!response.ok) {
    const detail = result.errors && Object.values(result.errors)[0]?.[0]
    const error = new Error(detail || result.message || 'Yêu cầu không thành công.') as Error & { status?: number }
    error.status = response.status
    throw error
  }
  return result
}

export const operatingStatusLabel: Record<string, string> = {
  working: 'Hoạt động bình thường',
  partial: 'Hoạt động một phần',
  not_working: 'Không hoạt động',
  untested: 'Chưa kiểm tra',
  not_applicable: 'Không áp dụng',
}

export const handoverMethodLabel: Record<string, string> = {
  delivery: 'Giao hàng',
  pickup: 'Nhận trực tiếp',
  both: 'Giao hàng hoặc nhận trực tiếp',
}

export type HandoverMethod = 'delivery' | 'pickup'

export type CheckoutQuote = {
  handover_method: HandoverMethod
  allowed_handover_methods: HandoverMethod[]
  product_amount: number
  shipping_fee: number
  total_amount: number
  cod_deposit_percent: number
  cod_deposit_amount: number
  cod_remaining_amount: number
  wallet_available: number
}
