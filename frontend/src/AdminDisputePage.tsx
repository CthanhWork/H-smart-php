import { useCallback, useEffect, useState } from 'react'
import { AlertTriangle, RefreshCw } from 'lucide-react'
import { Alert } from './components/ui/alert'
import { Button } from './components/ui/button'
import DisputeEvidenceMedia, { type DisputeEvidenceMediaItem } from './components/DisputeEvidenceMedia'
import { productRequest } from './productApi'

type Dispute = {
  id: number; status: string; reason: string; details: string; evidence_notes: string[] | null; evidence_media: DisputeEvidenceMediaItem[]; resolution: string | null; resolution_note: string | null
  buyer_wallet_refund_consent_at: string | null; created_at: string; opener: { id: number; name: string } | null
  events: Array<{ action: string; note: string | null; created_at: string }>
  order: { id: number; status: string; payment_status: string | null; payment_method: string | null; payment_provider: string | null; cod_remaining_collection_type: string | null; cod_deposit_amount: number; carrier_settled_at: string | null; payout_status: string; product_amount: number; shipping_fee: number; platform_fee: number; total_amount: number; buyer: { id: number; username: string; full_name: string | null; email: string } | null; seller: { id: number; username: string; full_name: string | null; email: string } | null; product: { id: number; title: string; status: string } | null }
}
type Props = { accessToken: string }
const money = (value: number) => new Intl.NumberFormat('vi-VN', { style: 'currency', currency: 'VND' }).format(value)
const providerLabels: Record<string, string> = { vnpay: 'VNPay', vnpay_mock: 'VNPay', cod: 'COD', vietqr: 'VietQR' }
const payoutLabels: Record<string, string> = {
  awaiting_dispute_window: 'Chờ hết 48 giờ', awaiting_carrier_settlement: 'Chờ đối soát COD', eligible: 'Sẽ tự giải ngân',
  held: 'Đang được giữ', credited_to_wallet: 'Đã vào ví người bán', not_ready: 'Chưa đủ điều kiện', refunded: 'Đã hoàn tiền',
  refunded_to_wallet: 'Đã hoàn vào ví người mua', reconciliation_required: 'Cần đối soát thủ công',
  not_applicable: 'Đã thu trực tiếp ngoài sàn',
}
const eventLabels: Record<string, string> = { release_to_seller: 'Giải ngân cho người bán', refund_to_buyer_wallet: 'Hoàn vào ví người mua', manual_reconciliation: 'Chuyển sang chờ đối soát' }

export default function AdminDisputePage({ accessToken }: Props) {
  const [items, setItems] = useState<Dispute[]>([])
  const [notes, setNotes] = useState<Record<number, string>>({})
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<number | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [view, setView] = useState<'open' | 'resolved'>('open')
  const [refundConfirmation, setRefundConfirmation] = useState<Dispute | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try { setItems((await productRequest<{ content: Dispute[] }>(`admin/disputes?status=${view}`, accessToken)).data.content) }
    catch (cause) { setError((cause as Error).message) }
    finally { setLoading(false) }
  }, [accessToken, view])
  useEffect(() => { void load() }, [load])

  async function resolve(dispute: Dispute, resolution: 'release_to_seller' | 'refund_to_buyer_wallet') {
    const note = (notes[dispute.id] ?? '').trim()
    if (note.length < 5) { setError('Ghi ngắn gọn căn cứ xử lý (ít nhất 5 ký tự).'); return }
    setBusyId(dispute.id); setError(''); setNotice('')
    try {
      const result = await productRequest<Dispute>(`admin/disputes/${dispute.id}/resolve`, accessToken, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ resolution, note }) })
      setNotice(result.message)
      await load()
    } catch (cause) { setError((cause as Error).message) }
    finally { setBusyId(null) }
  }

  return <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
    <div className="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 p-5">
      <div><h2 className="flex items-center gap-2 font-semibold"><AlertTriangle size={18}/>Khiếu nại đơn hàng</h2><p className="mt-1 max-w-3xl text-sm text-slate-500">Xem hồ sơ rồi chọn một trong hai kết quả. Nếu cần thêm thông tin, cứ để khiếu nại đang mở; tiền vẫn được giữ.</p><div className="mt-3 flex gap-2"><Button size="sm" variant={view === 'open' ? 'default' : 'outline'} onClick={() => setView('open')}>Đang xử lý</Button><Button size="sm" variant={view === 'resolved' ? 'default' : 'outline'} onClick={() => setView('resolved')}>Đã xử lý</Button></div></div>
      <Button size="sm" variant="outline" onClick={() => void load()} disabled={loading}><RefreshCw size={15}/>Làm mới</Button>
    </div>
    {error && <Alert variant="error" className="m-5">{error}</Alert>}{notice && <Alert variant="success" className="m-5">{notice}</Alert>}
    {loading ? <p className="p-6 text-sm text-slate-500">Đang tải…</p> : items.length === 0 ? <p className="p-8 text-center text-sm text-slate-500">{view === 'open' ? 'Không có khiếu nại đang mở.' : 'Chưa có khiếu nại đã xử lý.'}</p> : <div className="divide-y divide-slate-100">{items.map((item) => {
      const canResolveForSeller = item.order.payment_status === 'paid' && (item.order.payment_method !== 'cod' || item.order.cod_remaining_collection_type === 'direct' || Boolean(item.order.carrier_settled_at))
      const canRefund = Boolean(item.buyer_wallet_refund_consent_at) && item.order.payment_status === 'paid' && (item.order.payment_method !== 'cod' || (item.order.cod_deposit_amount > 0 && (item.order.cod_remaining_collection_type === 'direct' || Boolean(item.order.carrier_settled_at))))
      const resolved = item.status === 'resolved'
      return <article key={item.id} className="p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs text-slate-500">Khiếu nại #{item.id} · Đơn #{item.order.id} · {new Date(item.created_at).toLocaleString('vi-VN')}</p><h3 className="mt-1 text-lg font-semibold">{item.reason}</h3><p className="mt-1 text-sm text-slate-600">{item.order.product?.title ?? 'Sản phẩm'} · {item.order.payment_method?.toUpperCase() ?? 'Thanh toán'}{item.order.payment_provider ? ` / ${providerLabels[item.order.payment_provider] ?? 'Thanh toán'}` : ''} · {payoutLabels[item.order.payout_status] ?? 'Đang được kiểm tra'}</p></div><span className={`rounded-full px-3 py-1 text-xs font-semibold ${resolved ? 'bg-emerald-100 text-emerald-900' : 'bg-amber-100 text-amber-900'}`}>{resolved ? 'Đã xử lý' : 'Đang xử lý'}</span></div>
        <p className="mt-4 whitespace-pre-wrap text-sm leading-6 text-slate-700">{item.details}</p>
        {item.evidence_notes?.length ? <div className="mt-3 rounded-xl bg-slate-50 p-3"><h4 className="text-xs font-semibold uppercase text-slate-500">Ghi chú/bằng chứng</h4><ul className="mt-2 list-inside list-disc space-y-1 text-sm">{item.evidence_notes.map((evidence, index) => <li key={index}>{evidence}</li>)}</ul></div> : null}
        {item.evidence_media?.length > 0 && <><h4 className="mt-3 text-xs font-semibold uppercase text-slate-500">Ảnh/video đính kèm</h4><DisputeEvidenceMedia items={item.evidence_media} accessToken={accessToken} /></>}
        <dl className="mt-4 grid gap-3 rounded-xl bg-slate-50 p-4 text-sm sm:grid-cols-2"><div><dt className="text-slate-500">Người mua</dt><dd className="font-medium">{item.order.buyer?.full_name || item.order.buyer?.email}</dd></div><div><dt className="text-slate-500">Người bán</dt><dd className="font-medium">{item.order.seller?.full_name || item.order.seller?.email}</dd></div><div><dt className="text-slate-500">Tổng đơn</dt><dd className="font-medium">{money(item.order.total_amount)}</dd></div><div><dt className="text-slate-500">Phí sàn</dt><dd className="font-medium">{money(item.order.platform_fee)}</dd></div></dl>
        {item.order.payment_method === 'cod' && <p className="mt-3 rounded-lg bg-orange-50 p-3 text-xs text-orange-950">COD: cọc {money(item.order.cod_deposit_amount)}. {item.order.cod_deposit_amount <= 0 ? 'Đơn này không có tiền cọc do H-Smart giữ.' : item.order.carrier_settled_at || item.order.cod_remaining_collection_type === 'direct' ? 'Khoản thu đã đủ điều kiện đối soát.' : 'Cần chờ đơn vị giao hàng đối soát phần COD còn lại.'}</p>}
        {item.buyer_wallet_refund_consent_at ? <p className="mt-3 rounded-lg bg-emerald-50 p-3 text-xs text-emerald-900">Người mua đã đồng ý nhận hoàn vào ví H-Smart lúc {new Date(item.buyer_wallet_refund_consent_at).toLocaleString('vi-VN')}.</p> : <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">Muốn hoàn tiền vào ví, người mua cần đồng ý trước.</p>}
        {item.resolution_note && <p className="mt-3 rounded-lg border border-slate-200 p-3 text-sm"><strong>Kết quả:</strong> {item.resolution_note}</p>}
        {item.events.length > 0 && <details className="mt-3"><summary className="cursor-pointer text-xs font-semibold text-slate-600">Lịch sử ({item.events.length})</summary><ol className="mt-2 space-y-2">{item.events.map((event, index) => <li key={`${event.action}-${index}`} className="text-xs text-slate-600">{new Date(event.created_at).toLocaleString('vi-VN')} · {eventLabels[event.action] ?? 'Cập nhật khiếu nại'}{event.note ? ` — ${event.note}` : ''}</li>)}</ol></details>}
        {!resolved && <><label className="mt-4 block text-sm font-medium">Căn cứ xử lý<textarea className="mt-1.5 w-full rounded-xl border border-slate-200 p-3 text-sm" rows={2} maxLength={2000} minLength={5} value={notes[item.id] ?? ''} onChange={(event) => setNotes((current) => ({ ...current, [item.id]: event.target.value }))} placeholder="Tóm tắt kết luận hoặc thông tin đã đối soát" /></label>
          <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" onClick={() => void resolve(item, 'release_to_seller')} disabled={busyId === item.id || !canResolveForSeller}>Giải quyết và chuyển tiền cho người bán</Button><Button size="sm" variant="destructive" onClick={() => setRefundConfirmation(item)} disabled={busyId === item.id || !canRefund}>Hoàn tiền vào ví người mua</Button></div>
          {!canResolveForSeller && <p className="mt-2 text-xs text-amber-800">Chưa xác nhận đã thu tiền hoặc chưa đối soát xong COD. Hãy để hồ sơ mở đến khi có đủ thông tin.</p>}
          {canResolveForSeller && <p className="mt-2 text-xs text-slate-500">Nếu chọn người bán, tiền sẽ tự vào ví sau khi hết 48 giờ và đủ điều kiện đối soát. Không cần giải ngân thủ công lần nữa.</p>}
        </>}
      </article>
    })}</div>}
    {refundConfirmation && <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" role="presentation"><section className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-2xl" role="dialog" aria-modal="true" aria-labelledby="refund-confirmation-title"><h2 id="refund-confirmation-title" className="text-lg font-bold">Xác nhận hoàn tiền</h2><p className="mt-2 text-sm text-slate-600">Bạn sắp ghi có {money(refundConfirmation.order.payment_method === 'cod' ? refundConfirmation.order.cod_deposit_amount : refundConfirmation.order.total_amount)} vào ví người mua cho đơn #{refundConfirmation.order.id}. Thao tác này sẽ chốt khiếu nại và không thể hoàn tác.</p><p className="mt-2 text-sm font-medium">Người nhận: {refundConfirmation.order.buyer?.full_name || refundConfirmation.order.buyer?.email || 'Người mua'}</p><div className="mt-5 flex justify-end gap-2"><Button variant="outline" onClick={() => setRefundConfirmation(null)} disabled={busyId === refundConfirmation.id}>Quay lại</Button><Button variant="destructive" onClick={() => { const dispute = refundConfirmation; setRefundConfirmation(null); void resolve(dispute, 'refund_to_buyer_wallet') }} disabled={busyId === refundConfirmation.id}>Xác nhận hoàn tiền</Button></div></section></div>}
  </section>
}
