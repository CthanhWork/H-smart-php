import { useEffect, useState } from 'react'
import { ArrowLeft } from 'lucide-react'
import { Button } from './components/ui/button'

type Props = { path: string; navigate: (path: string) => void }
const money = (value: number) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value)
type PublicPolicySettings = { commission_rate: number; shipping_fee: number; listing_free_monthly: number; listing_fee: number; boost_price: number; boost_days: number; vip_price: number; vip_days: number; promotion_slots: number; cod_deposit_percent: number }
const defaults: PublicPolicySettings = { commission_rate: 2, shipping_fee: 25000, listing_free_monthly: 5, listing_fee: 5000, boost_price: 10000, boost_days: 3, vip_price: 15000, vip_days: 7, promotion_slots: 3, cod_deposit_percent: 25 }

export default function PolicyPage({ path, navigate }: Props) {
  const feePage = path === '/policies/fees'
  const [settings, setSettings] = useState(defaults)
  useEffect(() => { void fetch('/api/v1/marketplace-settings').then((response) => response.json()).then((result: { data?: PublicPolicySettings }) => { if (result.data) setSettings(result.data) }).catch(() => {}) }, [])
  return <main className="mx-auto max-w-3xl px-4 py-10 sm:py-14">
    <button onClick={() => navigate('/')} className="mb-5 inline-flex items-center gap-2 text-sm text-black/55"><ArrowLeft size={16}/>Trang chủ</button>
    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#b53a20]">H-Smart · thông tin hiện hành</p>
    <h1 className="mt-2 text-3xl font-bold">{feePage ? 'Biểu phí' : 'Thanh toán, giao nhận và khiếu nại'}</h1>
    {feePage ? <div className="mt-6 space-y-5 text-sm leading-7 text-black/70">
      <section className="rounded-2xl border border-black/10 p-5"><h2 className="font-bold text-black">Hoa hồng đơn hàng mới</h2><p className="mt-2">Mức hiện hành là {settings.commission_rate}% do người bán chịu. Tính trên tiền sản phẩm sau giảm giá cộng phí vận chuyển người mua phải trả. Công thức: <code>floor(cơ sở tính × {settings.commission_rate} / 100)</code>.</p><p className="mt-2">Ví dụ: sản phẩm {money(1_000_000)} và vận chuyển {money(settings.shipping_fee)} tạo cơ sở {money(1_000_000 + settings.shipping_fee)}; hoa hồng là {money(Math.floor((1_000_000 + settings.shipping_fee) * settings.commission_rate / 100))}. Đơn cũ giữ mức phí đã chụp lúc tạo đơn.</p></section>
      <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5"><h2 className="font-bold text-amber-950">Phí đăng tin và gói ưu tiên</h2><p className="mt-2 text-amber-950">Mỗi tài khoản có {settings.listing_free_monthly} lượt xuất bản miễn phí mỗi tháng theo giờ Việt Nam; từ lượt tiếp theo là {money(settings.listing_fee)}/tin. Tin phải được duyệt trước; nếu phát sinh phí, người bán sẽ thấy và xác nhận khoản trừ từ ví H-Smart trước khi xuất bản. Gói đẩy tin {money(settings.boost_price)}/{settings.boost_days} ngày được ưu tiên luân phiên trong danh mục; VIP {money(settings.vip_price)}/{settings.vip_days} ngày được ưu tiên luân phiên tại trang chủ và danh mục. Theo sắp xếp mặc định, tối đa {settings.promotion_slots} tin ưu tiên nằm trước danh sách thường, VIP đứng trước tin đẩy, và các tin cùng gói đổi lượt định kỳ. Bộ lọc người mua vẫn được áp dụng; thứ tự có thể thay đổi theo lượt.</p></section>
      <p>Không có khoản phí nào được trừ chỉ vì chatbot đề cập đến phí. Hãy kiểm tra số tiền hiển thị trong bước xác nhận đơn.</p>
    </div> : <div className="mt-6 space-y-5 text-sm leading-7 text-black/70">
      <section className="rounded-2xl border border-black/10 p-5"><h2 className="font-bold text-black">Thanh toán</h2><p className="mt-2">Thanh toán đơn và nạp ví qua VNPay. Đơn hàng và số dư ví chỉ được cập nhật sau khi máy chủ xác minh giao dịch.</p></section>
      <section className="rounded-2xl border border-black/10 p-5"><h2 className="font-bold text-black">Giao nhận, 48 giờ và khiếu nại</h2><p className="mt-2">Sau xác nhận giao hàng hợp lệ, khoản bán hàng chờ đủ 48 giờ và các điều kiện thu tiền/đối soát. Hết thời hạn, khoản tiền chuyển sang chờ quản trị viên giải ngân vào ví; buyer xác nhận nhận hàng không rút ngắn thời hạn. Khi có khiếu nại hoặc lệnh giữ, khoản tiền tiếp tục được giữ.</p></section>
      <section className="rounded-2xl border border-amber-200 bg-amber-50 p-5"><h2 className="font-bold text-amber-950">COD có đặt cọc</h2><p className="mt-2">Đơn COD cần cọc trước {settings.cod_deposit_percent}% giá sản phẩm (quản trị viên được chọn 20–30%) trước khi người bán xác nhận và gửi. Ví dụ hàng 1.000.000đ: cọc {money(1_000_000 * settings.cod_deposit_percent / 100)}, còn {money(1_000_000 * (100 - settings.cod_deposit_percent) / 100)} tiền hàng thu khi nhận; phí giao hàng {money(settings.shipping_fee)} được thu riêng. Hoa hồng toàn đơn trừ một lần từ khoản cọc. Với phí hiện hành {settings.commission_rate}%, hoa hồng ví dụ là {money(Math.floor((1_000_000 + settings.shipping_fee) * settings.commission_rate / 100))}; phần cọc ròng được giữ chờ hết thời hạn khiếu nại. Phần COD thu trực tiếp không được ghi vào ví nội bộ. Khi đơn vị giao nhận thu tiền, trạng thái đối soát được ghi riêng. Nếu hàng hoàn về, cọc không tự động bị tịch thu; hoàn vào ví H-Smart cần người mua đồng ý và quản trị viên xác minh.</p></section>
      <section className="rounded-2xl border border-black/10 p-5"><h2 className="font-bold text-black">Hủy đơn và hỗ trợ</h2><p className="mt-2">Đơn chưa thanh toán có thể hết hạn và sản phẩm được mở bán lại. Nếu tiền đã bị trừ nhưng đơn chưa cập nhật, hãy giữ mã giao dịch và nhắn bộ phận hỗ trợ trong tài khoản.</p></section>
    </div>}
    <div className="mt-8 flex flex-wrap gap-3"><Button variant="outline" onClick={() => navigate(feePage ? '/policies/payment' : '/policies/fees')}>{feePage ? 'Thanh toán và giao nhận' : 'Xem biểu phí'}</Button><Button onClick={() => navigate('/products')}>Tìm sản phẩm</Button></div>
  </main>
}
