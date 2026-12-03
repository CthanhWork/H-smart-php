import { useCallback, useEffect, useState } from 'react'
import { Activity, AlertTriangle, Boxes, ChevronRight, ClipboardList, Eye, LayoutDashboard, LogOut, Megaphone, MessageCircle, Package, Receipt, Search, Shield, ShoppingCart, Users, Wallet } from 'lucide-react'
import * as api from './adminApi'
import AdminManagementPage from './AdminManagementPage'
import { Button } from './components/ui/button'
import AdminPreviewDialog from './components/AdminPreviewDialog'
import MessagePages from './MessagePages'
import AdminWithdrawalPage from './AdminWithdrawalPage'
import AdminDisputePage from './AdminDisputePage'
import AdminPromotionPage from './AdminPromotionPage'
import AdminMarketplaceSettingsPage from './AdminMarketplaceSettingsPage'
import AdminPaymentReconciliationPage from './AdminPaymentReconciliationPage'
import RevenuePage from './RevenuePage'

type Props = { accessToken: string; userId: number; navigate: (path: string) => void; onLogout: () => void }
type Section = 'overview' | 'reports' | 'orders' | 'audit' | 'management' | 'messages' | 'withdrawals' | 'disputes' | 'promotions' | 'settings' | 'reconciliation' | 'revenue'
const number = (value: number) => new Intl.NumberFormat('vi-VN').format(value)
const date = (value: string) => new Date(value).toLocaleString('vi-VN', { dateStyle: 'medium', timeStyle: 'short' })
const statusNames: Record<string, string> = { pending_payment: 'Chờ thanh toán', paid: 'Đã thanh toán', processing: 'Đang xử lý', shipping: 'Đang giao', completed: 'Hoàn tất', cancelled: 'Đã hủy', pending: 'Chờ xử lý', actioned: 'Đã xử lý', dismissed: 'Đã bỏ qua' }
const payoutStatusNames: Record<string, string> = { awaiting_dispute_window: 'Chờ hết 48 giờ', awaiting_carrier_settlement: 'Chờ đối soát COD', eligible: 'Sẽ tự giải ngân', credited_to_wallet: 'Đã vào ví người bán', refunded_to_wallet: 'Đã hoàn vào ví người mua', reconciliation_required: 'Cần đối soát thủ công', not_applicable: 'Đã thu trực tiếp ngoài sàn', held: 'Đang được giữ', not_ready: 'Chưa đủ điều kiện' }
const addressFieldNames: Record<string, string> = { recipient_name: 'Người nhận', phone: 'Số điện thoại', address: 'Địa chỉ' }

export default function AdminPage({ accessToken, userId, navigate, onLogout }: Props) {
  const [section, setSection] = useState<Section>(() => window.location.pathname === '/admin/messages' ? 'messages' : 'overview')
  const [stats, setStats] = useState<api.AdminStats | null>(null)
  const [reports, setReports] = useState<api.AdminReport[]>([])
  const [orders, setOrders] = useState<api.AdminOrder[]>([])
  const [logs, setLogs] = useState<api.AdminAuditLog[]>([])
  const [auditQuery, setAuditQuery] = useState('')
  const [auditPage, setAuditPage] = useState(1)
  const [auditLastPage, setAuditLastPage] = useState(1)
  const [auditTotal, setAuditTotal] = useState(0)
  const [query, setQuery] = useState('')
  const [orderStatus, setOrderStatus] = useState('')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [busyReport, setBusyReport] = useState<number | null>(null)
  const [busyCod, setBusyCod] = useState(false)
  const [refundReason, setRefundReason] = useState('')
  const [showRefundReason, setShowRefundReason] = useState(false)
  const [preview, setPreview] = useState<{ kind: 'report'; value: api.AdminReport } | { kind: 'order'; value: api.AdminOrder } | { kind: 'audit'; value: api.AdminAuditLog } | null>(null)
  const menu: { id: Section; label: string; Icon: typeof LayoutDashboard }[] = [
    { id: 'overview', label: 'Tổng quan', Icon: LayoutDashboard },
    { id: 'reports', label: 'Báo cáo vi phạm', Icon: AlertTriangle },
    { id: 'orders', label: 'Giao dịch', Icon: ShoppingCart },
    { id: 'revenue', label: 'Doanh thu & nghĩa vụ', Icon: Receipt },
    { id: 'withdrawals', label: 'Chi trả cho người bán', Icon: Wallet },
    { id: 'disputes', label: 'Khiếu nại đơn hàng', Icon: AlertTriangle },
    { id: 'promotions', label: 'Gói ưu tiên tin', Icon: Megaphone },
    { id: 'settings', label: 'Biểu phí marketplace', Icon: Shield },
    { id: 'reconciliation', label: 'Đối soát thanh toán', Icon: Receipt },
    { id: 'messages', label: 'Tin nhắn hỗ trợ', Icon: MessageCircle },
    { id: 'audit', label: 'Lịch sử thao tác', Icon: Activity },
    { id: 'management', label: 'Quản lý hệ thống', Icon: Boxes },
  ]

  const load = useCallback(async () => {
    setLoading(true); setError('')
    try {
      if (section === 'overview') setStats(await api.getAdminStats(accessToken))
      if (section === 'reports') setReports((await api.getAdminReports(accessToken)).data)
      if (section === 'orders') setOrders((await api.getAdminOrders(accessToken, query, orderStatus)).data)
      if (section === 'audit') {
        const result = await api.getAdminAuditLogs(accessToken, auditPage, auditQuery.trim())
        setLogs(result.data); setAuditLastPage(result.last_page); setAuditTotal(result.total)
      }
    } catch (cause) { setError((cause as Error).message) }
    finally { setLoading(false) }
  }, [accessToken, auditPage, auditQuery, orderStatus, query, section])
  useEffect(() => { if (section !== 'management') void load() }, [load, section])

  function selectSection(next: Section) {
    setSection(next)
    const destination = next === 'messages' ? '/admin/messages' : '/admin'
    if (`${window.location.pathname}${window.location.search}` !== destination) navigate(destination)
  }

  async function actOnReport(report: api.AdminReport, action: 'hide_product' | 'suspend_user' | 'dismiss') {
    setBusyReport(report.id); setError('')
    try { await api.resolveReport(accessToken, report.id, action); setReports((items) => items.filter((item) => item.id !== report.id)); setStats((current) => current ? { ...current, pending_reports: Math.max(0, current.pending_reports - 1) } : current) }
    catch (cause) { setError((cause as Error).message) }
    finally { setBusyReport(null) }
  }

  async function actOnCod(action: 'delivered' | 'carrier_settled' | 'delivery_failed' | 'retry_delivery' | 'returned' | 'refund_deposit', refundNote?: string) {
    if (preview?.kind !== 'order') return
    const reason = action === 'delivery_failed' ? window.prompt('Lý do giao hàng thất bại')?.trim() : action === 'refund_deposit' ? refundNote?.trim() : undefined
    if ((action === 'delivery_failed' || action === 'refund_deposit') && !reason) return
    const evidence = action === 'delivered' || action === 'carrier_settled' ? window.prompt('Ghi căn cứ xác nhận (mã đối soát hoặc nguồn xác minh)')?.trim() : undefined
    if ((action === 'delivered' || action === 'carrier_settled') && !evidence) return
    let collectionType: 'carrier' | 'direct' | undefined
    if (action === 'delivered') {
      const choice = window.prompt('Ai thu phần COD còn lại? Nhập carrier (đơn vị giao nhận) hoặc direct (người bán trực tiếp).', 'carrier')?.trim().toLowerCase()
      if (choice !== 'carrier' && choice !== 'direct') return
      collectionType = choice
    }
    setBusyCod(true); setError('')
    try {
      const updated = await api.updateCodOrder(accessToken, preview.value.id, action, reason, evidence, collectionType)
      setPreview((current) => current?.kind === 'order' ? { kind: 'order', value: { ...current.value, ...updated } } : current)
      if (action === 'refund_deposit') { setShowRefundReason(false); setRefundReason('') }
      await load()
    } catch (cause) { setError((cause as Error).message) }
    finally { setBusyCod(false) }
  }

  async function confirmDelivery() {
    if (preview?.kind !== 'order') return
    const evidence = window.prompt('Ghi căn cứ giao thành công (xác nhận người mua, biên bản hoặc mã sự kiện vận chuyển)')?.trim()
    if (!evidence) return
    setBusyCod(true); setError('')
    try {
      const updated = await api.confirmOrderDelivery(accessToken, preview.value.id, evidence)
      setPreview((current) => current?.kind === 'order' ? { kind: 'order', value: { ...current.value, ...updated } } : current)
      await load()
    } catch (cause) { setError((cause as Error).message) }
    finally { setBusyCod(false) }
  }

  const cards = stats ? [
    { label: 'Người dùng', value: stats.users, Icon: Users, tone: 'bg-blue-50 text-blue-700' },
    { label: 'Tin đăng', value: stats.products, Icon: Package, tone: 'bg-violet-50 text-violet-700' },
    { label: 'Đơn hàng', value: stats.orders, Icon: ShoppingCart, tone: 'bg-emerald-50 text-emerald-700' },
    { label: 'Sản phẩm đã ẩn', value: stats.hidden_products, Icon: Shield, tone: 'bg-amber-50 text-amber-700' },
  ] : []

  return <div className="min-h-screen bg-[#f5f7fb] text-slate-900 lg:flex">
    <aside className="flex w-full shrink-0 flex-col bg-[#111827] text-white lg:sticky lg:top-0 lg:h-screen lg:w-[260px]">
      <div className="flex items-center gap-3 border-b border-white/10 px-6 py-6"><span className="grid h-10 w-10 place-items-center rounded-xl bg-orange-500"><Shield size={21} /></span><div><p className="font-bold">H-Smart</p><p className="text-xs text-slate-400">Quản trị hệ thống</p></div></div>
      <nav className="flex gap-1 overflow-x-auto p-3 lg:flex-1 lg:flex-col" aria-label="Điều hướng quản trị">
        {menu.map(({ id, label, Icon }) => <button key={id} onClick={() => selectSection(id)} className={`flex shrink-0 items-center gap-3 rounded-xl px-4 py-3 text-left text-sm transition ${section === id ? 'bg-orange-500 font-semibold text-white' : 'text-slate-300 hover:bg-white/10 hover:text-white'}`}><Icon size={18} />{label}{id === 'reports' && stats?.pending_reports ? <span className="ml-auto rounded-full bg-white px-2 py-0.5 text-xs font-semibold text-orange-600">{stats.pending_reports}</span> : null}</button>)}
      </nav>
      <button type="button" onClick={onLogout} className="hidden items-center gap-3 border-t border-white/10 px-6 py-5 text-sm text-slate-300 hover:bg-white/5 hover:text-white lg:flex"><LogOut size={17} />Đăng xuất</button>
    </aside>
    <main className="min-w-0 flex-1">
      <header className="flex items-center justify-between border-b border-slate-200 bg-white px-5 py-4 sm:px-8"><div><p className="text-xs font-medium uppercase tracking-wider text-slate-400">Không gian quản trị</p><h1 className="mt-1 text-xl font-bold">{menu.find((item) => item.id === section)?.label}</h1></div><span className="hidden items-center gap-2 rounded-full bg-slate-100 px-3 py-2 text-xs text-slate-600 sm:flex"><span className="h-2 w-2 rounded-full bg-emerald-500" />Quản trị viên</span><Button size="sm" variant="outline" className="lg:hidden" onClick={onLogout}><LogOut size={15} className="mr-2" />Đăng xuất</Button></header>
      <div className="mx-auto max-w-[1440px] p-5 sm:p-8">
        {error && <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</div>}
        {section === 'overview' && <>
          <div className="mb-7"><h2 className="text-2xl font-bold">Tổng quan</h2><p className="mt-1 text-sm text-slate-500">Theo dõi hoạt động chính của H-Smart.</p></div>
          {loading ? <p className="py-8 text-sm text-slate-500">Đang tải thống kê…</p> : <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{cards.map(({ label, value, Icon, tone }) => <article key={label} className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm"><div className="flex items-center justify-between"><span className="text-sm text-slate-500">{label}</span><span className={`grid h-10 w-10 place-items-center rounded-xl ${tone}`}><Icon size={19} /></span></div><p className="mt-4 text-3xl font-bold">{number(value)}</p></article>)}</div>}
          <button onClick={() => setSection('reports')} className="mt-6 flex w-full items-center justify-between rounded-2xl border border-orange-200 bg-orange-50 p-5 text-left hover:bg-orange-100"><span className="flex items-center gap-3"><span className="grid h-10 w-10 place-items-center rounded-xl bg-white text-orange-600"><AlertTriangle size={19} /></span><span><strong className="block">Báo cáo cần xem</strong><span className="text-sm text-slate-600">{number(stats?.pending_reports ?? 0)} báo cáo đang chờ xử lý</span></span></span><ChevronRight size={20} /></button>
          <section className="mt-6 rounded-2xl border border-slate-200 bg-white p-5"><h3 className="font-semibold">Lối tắt quản trị</h3><div className="mt-4 grid gap-3 sm:grid-cols-3">{menu.slice(1).map(({ id, label, Icon }) => <button key={id} onClick={() => selectSection(id)} className="flex items-center gap-3 rounded-xl border border-slate-200 p-4 text-left hover:border-orange-300 hover:bg-orange-50"><Icon size={19} className="text-slate-500" /><span className="text-sm font-medium">{label}</span></button>)}</div></section>
        </>}
        {section === 'reports' && <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-200 p-5"><h2 className="font-semibold">Báo cáo đang chờ xử lý</h2><p className="mt-1 text-sm text-slate-500">Mở khung xem trước để đọc báo cáo và kiểm tra nội dung liên quan trước khi xử lý.</p></div>{loading ? <p className="p-6 text-sm text-slate-500">Đang tải…</p> : reports.length === 0 ? <p className="p-8 text-center text-sm text-slate-500">Không có báo cáo đang chờ.</p> : <div className="divide-y divide-slate-100">{reports.map((report) => { const target = report.target_type === 'product' ? report.product?.title ?? `Sản phẩm #${report.target_id}` : report.reported_user?.email ?? `Tài khoản #${report.target_id}`; return <article key={report.id} className="flex flex-wrap items-center justify-between gap-4 p-5"><div><div className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-orange-50 px-2.5 py-1 text-xs font-semibold text-orange-700">{report.target_type === 'product' ? 'Sản phẩm' : 'Tài khoản'}</span><span className="text-xs text-slate-400">Báo cáo #{report.id}</span></div><h3 className="mt-2 font-semibold">{target}</h3><p className="mt-1 line-clamp-2 text-sm text-slate-600">{report.reason}</p></div><Button size="sm" variant="outline" onClick={() => setPreview({ kind: 'report', value: report })}><Eye size={15} className="mr-1.5" />Xem trước và xử lý</Button></article> })}</div>}</section>}
        {section === 'orders' && <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="flex flex-col gap-4 border-b border-slate-200 p-5 md:flex-row md:items-end md:justify-between"><div><h2 className="font-semibold">Tra cứu giao dịch</h2><p className="mt-1 text-sm text-slate-500">Tìm theo mã đơn, mã vận đơn, sản phẩm hoặc email.</p></div><div className="flex flex-col gap-2 sm:flex-row"><label className="relative"><Search size={16} className="absolute left-3 top-3 text-slate-400" /><input className="rounded-xl border border-slate-200 py-2.5 pl-9 pr-3 text-sm outline-none focus:border-orange-400" placeholder="Từ khóa…" value={query} onChange={(event) => setQuery(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') void load() }} /></label><select className="rounded-xl border border-slate-200 px-3 py-2.5 text-sm" value={orderStatus} onChange={(event) => setOrderStatus(event.target.value)}><option value="">Mọi trạng thái</option>{['pending_payment', 'paid', 'processing', 'shipping', 'completed', 'cancelled'].map((key) => <option key={key} value={key}>{statusNames[key]}</option>)}</select><Button size="sm" onClick={() => void load()}>Tìm kiếm</Button></div></div>{loading ? <p className="p-6 text-sm text-slate-500">Đang tải…</p> : <div className="overflow-x-auto"><table className="w-full min-w-[1050px] text-left text-sm"><thead className="bg-slate-50 text-xs uppercase text-slate-500"><tr>{['Mã đơn', 'Sản phẩm', 'Người mua', 'Người bán', 'Trạng thái', 'Vận chuyển', 'Tổng tiền', ''].map((label, index) => <th key={`${label}-${index}`} className={`px-5 py-3 font-medium ${index === 4 ? 'whitespace-nowrap' : ''}`}>{label}</th>)}</tr></thead><tbody className="divide-y divide-slate-100">{orders.map((order) => <tr key={order.id}><td className="px-5 py-4 font-semibold">#{order.id}<span className="mt-1 block text-xs font-normal text-slate-400">{date(order.created_at)}</span></td><td className="px-5 py-4">{order.product?.title}</td><td className="px-5 py-4">{order.buyer?.full_name || order.buyer?.email}</td><td className="px-5 py-4">{order.seller?.full_name || order.seller?.email}</td><td className="whitespace-nowrap px-5 py-4"><span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs">{statusNames[order.status] || 'Đang được kiểm tra'}</span></td><td className="px-5 py-4">{order.tracking_number || 'Chưa có mã'}{order.shipping_carrier && <span className="block text-xs text-slate-500">{order.shipping_carrier}</span>}</td><td className="whitespace-nowrap px-5 py-4 font-semibold">{number(order.total_amount)} đ</td><td className="px-5 py-4"><Button size="sm" variant="outline" onClick={() => setPreview({ kind: 'order', value: order })}><Eye size={15} className="mr-1.5" />Xem chi tiết</Button></td></tr>)}</tbody></table>{orders.length === 0 && <p className="p-8 text-center text-sm text-slate-500">Không tìm thấy đơn hàng.</p>}</div>}</section>}
        {section === 'audit' && <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"><div className="border-b border-slate-200 p-5"><h2 className="font-semibold">Nhật ký quản trị</h2><p className="mt-1 text-sm text-slate-500">Lưu lại người thực hiện, đối tượng và thời điểm thao tác.</p></div><div className="flex gap-2 border-b border-slate-100 p-4"><input aria-label="Tìm trong nhật ký quản trị" className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-2 text-sm" placeholder="Tìm nội dung thao tác…" value={auditQuery} onChange={(event) => { setAuditQuery(event.target.value); setAuditPage(1) }} onKeyDown={(event) => { if (event.key === "Enter") void load() }} /><Button variant="outline" onClick={() => void load()}>Tìm kiếm</Button></div>{loading ? <p className="p-6 text-sm text-slate-500">Đang tải…</p> : logs.length === 0 ? <p className="p-8 text-center text-sm text-slate-500">Chưa có thao tác quản trị.</p> : <div className="divide-y divide-slate-100">{logs.map((log) => <article key={log.id} className="flex flex-wrap items-center justify-between gap-3 p-5"><div className="flex items-start gap-3"><span className="grid h-9 w-9 place-items-center rounded-xl bg-slate-100 text-slate-600"><ClipboardList size={17} /></span><div><p className="font-medium">{log.summary}</p><p className="mt-1 text-xs text-slate-500">{log.admin?.full_name || log.admin?.email || 'Tài khoản đã xóa'} · {log.action} · {log.subject_type}{log.subject_id ? ` #${log.subject_id}` : ''}</p></div></div><div className="flex items-center gap-3"><time className="text-xs text-slate-500">{date(log.created_at)}</time><Button size="sm" variant="outline" onClick={() => setPreview({ kind: 'audit', value: log })}><Eye size={15} className="mr-1.5" />Chi tiết</Button></div></article>)}</div>}<div className="flex items-center justify-between border-t border-slate-100 p-4 text-sm"><span>Trang {auditPage} / {auditLastPage} · {auditTotal} thao tác</span><div className="flex gap-2"><Button variant="outline" disabled={auditPage <= 1 || loading} onClick={() => setAuditPage((page) => page - 1)}>Trước</Button><Button variant="outline" disabled={auditPage >= auditLastPage || loading} onClick={() => setAuditPage((page) => page + 1)}>Sau</Button></div></div></section>}
        {section === 'management' && <AdminManagementPage accessToken={accessToken} onBack={() => selectSection('overview')} />}
        {section === 'withdrawals' && <AdminWithdrawalPage accessToken={accessToken} />}
        {section === 'disputes' && <AdminDisputePage accessToken={accessToken} />}
        {section === 'promotions' && <AdminPromotionPage accessToken={accessToken} />}
        {section === 'settings' && <AdminMarketplaceSettingsPage accessToken={accessToken} />}
        {section === 'reconciliation' && <AdminPaymentReconciliationPage accessToken={accessToken} />}
        {section === 'revenue' && <RevenuePage accessToken={accessToken} admin />}
        {section === 'messages' && <MessagePages accessToken={accessToken} userId={userId} navigate={navigate} isAdmin />}
      </div>
      {preview?.kind === 'report' && <AdminPreviewDialog title={preview.value.target_type === 'product' ? preview.value.product?.title || `Sản phẩm #${preview.value.target_id}` : preview.value.reported_user?.full_name || preview.value.reported_user?.email || `Tài khoản #${preview.value.target_id}`} subtitle={`Báo cáo #${preview.value.id} · Gửi lúc ${date(preview.value.created_at)}`} onClose={() => setPreview(null)}>
        {preview.value.product && <><div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-3">{preview.value.product.images?.length ? preview.value.product.images.map((image, index) => <img key={image.id} src={image.url} alt={`Ảnh sản phẩm ${index + 1}`} className="aspect-square w-full rounded-xl bg-slate-100 object-cover" />) : <div className="col-span-2 grid aspect-video place-items-center rounded-xl bg-slate-100 text-sm text-slate-500">Không có ảnh sản phẩm</div>}</div><p className="text-xl font-bold">{number(preview.value.product.price)} đ</p><p className="mt-2 text-sm text-slate-600">{preview.value.product.category?.name || 'Chưa phân loại'} · {preview.value.product.condition}</p><p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-600">{preview.value.product.description}</p></>}
        <dl className="mt-5 grid gap-4 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2"><div><dt className="text-slate-500">Lý do báo cáo</dt><dd className="mt-1 font-semibold">{preview.value.reason}</dd></div><div><dt className="text-slate-500">Người gửi</dt><dd className="mt-1 font-medium">{preview.value.reporter?.full_name || preview.value.reporter?.email}</dd></div><div className="sm:col-span-2"><dt className="text-slate-500">Mô tả thêm</dt><dd className="mt-1 whitespace-pre-wrap">{preview.value.details || 'Không có mô tả thêm.'}</dd></div></dl>
        <div className="mt-5 flex flex-wrap justify-end gap-2 border-t border-slate-200 pt-4"><Button variant="outline" disabled={busyReport === preview.value.id} onClick={async () => { await actOnReport(preview.value, 'dismiss'); setPreview(null) }}>Bỏ qua báo cáo</Button>{preview.value.target_type === 'product' ? <Button variant="destructive" disabled={busyReport === preview.value.id} onClick={async () => { await actOnReport(preview.value, 'hide_product'); setPreview(null) }}>Ẩn sản phẩm</Button> : <Button variant="destructive" disabled={busyReport === preview.value.id} onClick={async () => { await actOnReport(preview.value, 'suspend_user'); setPreview(null) }}>Khóa tài khoản</Button>}</div>
      </AdminPreviewDialog>}
      {preview?.kind === 'order' && <AdminPreviewDialog title={`Đơn hàng #${preview.value.id} · ${preview.value.product.title}`} subtitle={`Tạo lúc ${date(preview.value.created_at)}`} onClose={() => setPreview(null)}><div className="flex gap-4">{preview.value.product.images?.[0] && <img src={preview.value.product.images[0].url} alt={preview.value.product.title} className="h-24 w-24 rounded-xl bg-slate-100 object-cover" />}<div><p className="text-xl font-bold">{number(preview.value.total_amount)} đ</p><p className="mt-1 text-sm text-slate-600">{statusNames[preview.value.status] || 'Đang được kiểm tra'}</p><p className="mt-1 text-sm text-slate-500">Mã vận đơn: {preview.value.tracking_number || 'Chưa có'}{preview.value.shipping_carrier ? ` · ${preview.value.shipping_carrier}` : ''}</p><p className="mt-1 text-sm text-slate-600">Giải ngân: {payoutStatusNames[preview.value.payout_status] || preview.value.payout_status}{preview.value.wallet_credited_at ? ` · ghi có lúc ${date(preview.value.wallet_credited_at)}` : ''}</p>{preview.value.release_eligible_at && <p className="text-xs text-slate-500">Đủ điều kiện từ {date(preview.value.release_eligible_at)}</p>}</div></div><dl className="mt-5 grid gap-4 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2"><div><dt className="text-slate-500">Người mua</dt><dd className="mt-1 font-medium">{preview.value.buyer.full_name || preview.value.buyer.email}</dd></div><div><dt className="text-slate-500">Người bán</dt><dd className="mt-1 font-medium">{preview.value.seller.full_name || preview.value.seller.email}</dd></div><div><dt className="text-slate-500">Tiền sản phẩm</dt><dd className="mt-1">{number(preview.value.product_amount)} đ</dd></div><div><dt className="text-slate-500">Phí vận chuyển</dt><dd className="mt-1">{number(preview.value.shipping_fee)} đ</dd></div><div><dt className="text-slate-500">Hoa hồng ({preview.value.commission_rate}%)</dt><dd className="mt-1">{number(preview.value.platform_fee)} đ</dd></div></dl>{preview.value.payment_method === 'cod' && <section className="mt-5 rounded-xl border border-orange-200 bg-orange-50 p-4"><h3 className="font-semibold">COD có đặt cọc</h3><p className="mt-1 text-sm text-slate-600">Đã cọc {number(preview.value.cod_deposit_amount || 0)} đ · còn thu trực tiếp {number(preview.value.cod_remaining_amount || 0)} đ · {preview.value.cod_remaining_collection_type === 'direct' ? 'người bán thu trực tiếp' : preview.value.carrier_settled_at ? 'đơn vị giao nhận đã đối soát' : 'chưa đối soát với đơn vị giao nhận'} · {preview.value.payout_status === 'not_applicable' ? 'đã thu trực tiếp, không có tiền chờ ghi có' : preview.value.payout_status === 'not_applicable' ? 'đã thu trực tiếp, không có tiền chờ ghi có' : preview.value.seller_paid_at ? 'đã vào ví người bán' : 'tự vào ví khi hết thời hạn và đủ đối soát'}</p><div className="mt-3 flex flex-wrap gap-2">{!preview.value.cod_collected_at && preview.value.status === 'shipping' && <Button size="sm" disabled={busyCod} onClick={() => void actOnCod('delivered')}>Xác nhận giao và thu phần còn lại</Button>}{preview.value.cod_collected_at && preview.value.cod_remaining_collection_type === 'carrier' && !preview.value.carrier_settled_at && <Button size="sm" disabled={busyCod} onClick={() => void actOnCod('carrier_settled')}>Ghi nhận đối soát đơn vị giao nhận</Button>}{preview.value.status === 'shipping' && !preview.value.cod_collected_at && <><Button size="sm" variant="outline" disabled={busyCod} onClick={() => void actOnCod('delivery_failed')}>Ghi nhận giao thất bại</Button>{preview.value.delivery_status === 'failed' && <Button size="sm" variant="outline" disabled={busyCod} onClick={() => void actOnCod('retry_delivery')}>Giao lại</Button>}{preview.value.delivery_status === 'failed' && <Button size="sm" variant="outline" disabled={busyCod} onClick={() => void actOnCod('returned')}>Đã hoàn về người bán</Button>}</>}{preview.value.status === 'cancelled' && preview.value.delivery_status === 'returned_to_seller' && preview.value.payment_status === 'paid' && preview.value.cod_deposit_wallet_consent_at && !preview.value.cod_deposit_refunded_at && (showRefundReason ? <form className="mt-3 w-full space-y-2" onSubmit={(event) => { event.preventDefault(); void actOnCod('refund_deposit', refundReason) }}><label className="block text-sm font-medium">Lý do hoàn cọc<textarea className="mt-1 w-full rounded-xl border border-slate-300 p-3 text-sm" required minLength={5} maxLength={1000} rows={3} value={refundReason} onChange={(event) => setRefundReason(event.target.value)} /></label><div className="flex gap-2"><Button size="sm" type="submit" disabled={busyCod}>Xác nhận hoàn cọc</Button><Button size="sm" type="button" variant="outline" onClick={() => { setShowRefundReason(false); setRefundReason('') }}>Hủy</Button></div></form> : <Button size="sm" variant="outline" disabled={busyCod} onClick={() => setShowRefundReason(true)}>Hoàn tiền cọc vào Ví của tôi</Button>)}</div></section>}{preview.value.payment_method !== 'cod' && preview.value.status === 'shipping' && !preview.value.delivered_at && <section className="mt-5 rounded-xl border border-blue-200 bg-blue-50 p-4"><h3 className="font-semibold">Xác nhận giao hàng</h3><p className="mt-1 text-sm text-slate-600">Bắt đầu thời hạn khiếu nại 48 giờ từ bằng chứng giao thành công.</p><Button className="mt-3" size="sm" disabled={busyCod} onClick={() => void confirmDelivery()}>Xác nhận giao thành công có bằng chứng</Button></section>}{preview.value.payout_status === 'eligible' && <section className="mt-5 rounded-xl border border-emerald-200 bg-emerald-50 p-4"><h3 className="font-semibold">Sắp tự giải ngân</h3><p className="mt-1 text-sm">Hệ thống sẽ tự ghi có vào ví người bán sau khi hết thời hạn bảo vệ và hoàn tất đối soát.</p></section>}{preview.value.payout_status === 'reconciliation_required' && <section className="mt-5 rounded-xl border border-amber-200 bg-amber-50 p-4"><h3 className="font-semibold">Cần đối soát khoản giữ</h3><p className="mt-1 text-sm">Hệ thống chưa tìm thấy đủ tiền thuộc riêng đơn này để giải ngân. Cần kiểm tra sổ giao dịch trước khi xử lý tiếp.</p></section>}{preview.value.shipping_address_snapshot && <section className="mt-5 rounded-xl border border-slate-200 p-4"><h3 className="font-semibold">Địa chỉ nhận hàng lưu cùng đơn</h3><dl className="mt-3 grid gap-3 text-sm sm:grid-cols-2">{Object.entries(preview.value.shipping_address_snapshot).map(([key, value]) => <div key={key}><dt className="text-slate-500">{addressFieldNames[key] || key.replaceAll('_', ' ')}</dt><dd className="mt-1 font-medium">{String(value ?? '—')}</dd></div>)}</dl></section>}{preview.value.status_history?.length ? <div className="mt-5"><h3 className="font-semibold">Lịch sử trạng thái</h3><ol className="mt-3 space-y-3 border-l-2 border-orange-200 pl-4">{preview.value.status_history.map((item, index) => <li key={`${item.changed_at}-${index}`} className="text-sm"><p className="font-medium">{statusNames[item.to_status] || 'Đang được kiểm tra'}</p><time className="text-xs text-slate-500">{date(item.changed_at)}</time></li>)}</ol></div> : null}</AdminPreviewDialog>}
      {preview?.kind === 'audit' && <AdminPreviewDialog title={preview.value.summary} subtitle={`Thao tác #${preview.value.id} · ${date(preview.value.created_at)}`} onClose={() => setPreview(null)}><dl className="grid gap-4 text-sm sm:grid-cols-2"><div><dt className="text-slate-500">Quản trị viên</dt><dd className="mt-1 font-medium">{preview.value.admin?.full_name || preview.value.admin?.email || 'Tài khoản đã xóa'}</dd></div><div><dt className="text-slate-500">Hành động</dt><dd className="mt-1 font-medium">{preview.value.action}</dd></div><div><dt className="text-slate-500">Đối tượng</dt><dd className="mt-1">{preview.value.subject_type}{preview.value.subject_id ? ` #${preview.value.subject_id}` : ''}</dd></div></dl><h3 className="mt-5 font-semibold">Dữ liệu thao tác</h3><pre className="mt-2 max-h-72 overflow-auto rounded-xl bg-slate-950 p-4 text-xs text-slate-100">{JSON.stringify(preview.value.details || {}, null, 2)}</pre></AdminPreviewDialog>}
    </main>
  </div>
}
