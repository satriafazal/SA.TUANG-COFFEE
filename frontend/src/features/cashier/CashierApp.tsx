import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { SatuangLogoMark, SatuangWordmark } from '../../components/SatuangBrand'
import {
  completeCashierOrder,
  confirmCashPayment,
  confirmOnlineOrder,
  getCashierOrders,
  getCashierProducts,
  getCurrentStaff,
  loginStaff,
  logoutStaff,
  updateCashierAddonAvailability,
  updateCashierBundleAvailability,
  updateCashierProductAvailability,
  updatePreparationGroupStatus,
  type CashierAddon,
  type CashierProduct,
  type StaffOrder,
  type StaffUser,
} from '../../api'
import type { Category, CustomerBundle } from '../../types'
import '../../styles/cashier.css'
import { dateTime, escapeHtml, rupiah, todayLabel } from '../../utils/formatters'
import { resolveMediaUrl } from '../../utils/media'
import { orderStatusLabels, paymentStatusLabels, preparationGroupLabel } from '../../utils/constants'
import { parseInstructionLines } from '../../utils/orderGroups'
import WalkinPosView from './components/WalkinPosView'

type CashierView = 'orders' | 'pos' | 'menu'
type QueueFilter =
  | 'ALL'
  | 'KONFIRMASI'
  | 'SEDANG_DIBUAT'
  | 'SIAP_DIAMBIL'
  | 'SELESAI'
  | 'DIBATALKAN'

const hasStoredStaffToken = typeof window !== 'undefined' && Boolean(window.localStorage.getItem('satuang-token'))
const isCashierRole = (user: StaffUser) => user.role === 'cashier'
const productTypeLabel = (type: CashierProduct['item_type']) => preparationGroupLabel(type)

function CashierProductThumbnail({
  imagePath,
  name,
  fallback,
}: {
  imagePath?: string | null
  name: string
  fallback: React.ReactNode
}) {
  const [failed, setFailed] = useState(false)
  if (!imagePath || failed) {
    return <>{fallback}</>
  }
  return (
    <img
      src={resolveMediaUrl(imagePath)}
      alt={name}
      className="cashier-product-img"
      onError={() => setFailed(true)}
    />
  )
}

function formatPrintNotes(raw?: string | null, tag: 'small' | 'p' = 'small') {
  const lines = parseInstructionLines(raw)
  if (!lines.length) return ''
  return `<${tag}>Catatan:<br>${lines.map((l) => escapeHtml(l)).join('<br>')}</${tag}>`
}

function printMarkup(order: StaffOrder, autoPrint = true) {
  const created = escapeHtml(dateTime(order.created_at))
  const itemRows = order.items.map((item) => `<tr><td>${escapeHtml(item.quantity)}× ${escapeHtml(item.product_name_snapshot)}${formatPrintNotes(item.special_instructions, 'small')}</td><td>${escapeHtml(rupiah(item.line_total))}</td></tr>`).join('')
  const groupedItems = new Map<string, StaffOrder['items']>()
  for (const item of order.items) {
    const type = item.item_type === 'food' ? 'food' : item.item_type === 'other' ? 'other' : 'drink'
    groupedItems.set(type, [...(groupedItems.get(type) ?? []), item])
  }
  const kotGroups = Array.from(groupedItems.entries()).map(([type, items]) => `<h3>${escapeHtml(preparationGroupLabel(type).toUpperCase())}</h3>${items.map((item) => `<div class="kot-item"><b>${escapeHtml(item.quantity)}× ${escapeHtml(item.product_name_snapshot)}</b>${formatPrintNotes(item.special_instructions, 'p')}</div>`).join('')}`).join('')
  const discounts = Number(order.discount_total) + Number(order.points_discount)
  const ticketBadge = order.daily_ticket_number ? `<div><span>Antrean</span><b>${escapeHtml(order.daily_ticket_number)}</b></div>` : ''
  const autoScript = autoPrint
    ? `<script>window.addEventListener('afterprint',()=>window.close());window.addEventListener('load',()=>setTimeout(()=>window.print(),300));</script>`
    : ''
  return `<!doctype html><html lang="id"><head><meta charset="utf-8"><title>Pesanan ${escapeHtml(order.order_number)}</title><style>*{box-sizing:border-box}body{margin:0;color:#171717;font:12px/1.45 Arial,sans-serif}.paper{width:72mm;margin:0 auto;padding:4mm 2mm}.brand{text-align:center;margin-bottom:12px}.brand b{display:block;font-size:18px;letter-spacing:1px}.brand small{font-size:9px;letter-spacing:1.5px}.ticket-head{text-align:center;border-top:1px dashed #555;border-bottom:1px dashed #555;padding:8px 0;margin:8px 0}.ticket-head strong{display:block;font-size:17px;letter-spacing:.8px}.muted{color:#555;font-size:10px}.meta{display:grid;grid-template-columns:1fr 1fr;gap:2px;margin:8px 0}table{width:100%;border-collapse:collapse;margin-top:8px}td{padding:6px 0;vertical-align:top}td:last-child{text-align:right;white-space:nowrap}td small{display:block;color:#555;font-size:9px}tfoot td{border-top:1px dashed #555}.total td{font-weight:bold;font-size:14px}.thank{text-align:center;border-top:1px dashed #555;margin-top:12px;padding-top:8px;font-size:10px}.kot{page-break-before:always}.kot-item{padding:9px 0;border-bottom:1px solid #bbb;font-size:15px}.kot-item p{font-size:12px;margin:4px 0 0}.kot h2{text-align:center;font-size:18px}.kot h3{font-size:11px;letter-spacing:1px;border-bottom:1px solid #333;padding-bottom:3px}@media print{@page{size:80mm auto;margin:4mm}.paper{width:auto;padding:0}.kot{break-before:page;page-break-before:always}}</style></head><body><section class="paper invoice"><div class="brand"><b>SA.TUANG COFFEE</b><small>BANJAR WIJAYA</small></div><div class="ticket-head"><strong>INVOICE</strong><span>${order.daily_ticket_number ? `${escapeHtml(order.daily_ticket_number)} · ` : ''}${escapeHtml(order.order_number)}</span></div><div class="meta"><span>Pelanggan</span><b>${escapeHtml(order.customer_name)}</b><span>Waktu</span><b>${created}</b><span>Pembayaran</span><b>${escapeHtml(order.payment_method.toUpperCase())}</b>${ticketBadge ? `<span>Antrean</span><b>${escapeHtml(order.daily_ticket_number)}</b>` : ''}</div><table><tbody>${itemRows}</tbody><tfoot><tr><td>Subtotal</td><td>${escapeHtml(rupiah(order.subtotal))}</td></tr>${discounts > 0 ? `<tr><td>Diskon</td><td>−${escapeHtml(rupiah(discounts))}</td></tr>` : ''}<tr class="total"><td>Total</td><td>${escapeHtml(rupiah(order.total))}</td></tr></tfoot></table><div class="thank">Terima kasih telah berkunjung.</div></section><section class="paper kot"><div class="brand"><b>SA.TUANG COFFEE</b><small>BANJAR WIJAYA</small></div><div class="ticket-head"><h2>KITCHEN ORDER TICKET</h2><strong>${order.daily_ticket_number ? `${escapeHtml(order.daily_ticket_number)} · ` : ''}${escapeHtml(order.order_number)}</strong><span>${created}</span></div><div class="meta"><span>Pelanggan</span><b>${escapeHtml(order.customer_name)}</b></div>${kotGroups}</section>${autoScript}</body></html>`
}

function printViaHiddenFrame(order: StaffOrder): boolean {
  if (typeof document === 'undefined') return false
  const frame = document.createElement('iframe')
  frame.style.position = 'fixed'
  frame.style.right = '0'
  frame.style.bottom = '0'
  frame.style.width = '0'
  frame.style.height = '0'
  frame.style.border = '0'
  frame.setAttribute('aria-hidden', 'true')
  document.body.appendChild(frame)

  const doc = frame.contentWindow?.document
  if (!doc) {
    frame.remove()
    return false
  }
  doc.open()
  doc.write(printMarkup(order, false))
  doc.close()

  const cleanup = () => {
    window.setTimeout(() => frame.remove(), 500)
  }
  frame.contentWindow?.addEventListener('afterprint', cleanup, { once: true })

  window.setTimeout(() => {
    frame.contentWindow?.focus()
    frame.contentWindow?.print()
    window.setTimeout(() => frame.remove(), 15000)
  }, 350)
  return true
}

function openPrintWindow(order: StaffOrder) {
  const popup = window.open('', '_blank', 'width=460,height=800')
  if (!popup) {
    return printViaHiddenFrame(order)
  }
  popup.document.open()
  popup.document.write(printMarkup(order))
  popup.document.close()
  return true
}

function OrderExpiryBadge({
  expiresAt,
  onExpire,
}: {
  expiresAt?: string | null
  onExpire?: () => void
}) {
  const [timeLeft, setTimeLeft] = useState<{ minutes: number; seconds: number; isExpired: boolean } | null>(null)
  const expiredHandledRef = useRef(false)

  useEffect(() => {
    if (!expiresAt) return

    function update() {
      const diff = new Date(expiresAt!).getTime() - Date.now()
      if (diff <= 0) {
        setTimeLeft({ minutes: 0, seconds: 0, isExpired: true })
        if (!expiredHandledRef.current) {
          expiredHandledRef.current = true
          onExpire?.()
        }
      } else {
        const totalSecs = Math.floor(diff / 1000)
        const minutes = Math.floor(totalSecs / 60)
        const seconds = totalSecs % 60
        setTimeLeft({ minutes, seconds, isExpired: false })
      }
    }

    update()
    const timer = setInterval(update, 1000)
    return () => clearInterval(timer)
  }, [expiresAt, onExpire])

  if (!timeLeft) return null

  if (timeLeft.isExpired) {
    return <span className="cashier-expiry-badge expired">⚠️ Dibatalkan</span>
  }

  const isUrgent = timeLeft.minutes < 3
  const formatted = `${String(timeLeft.minutes).padStart(2, '0')}:${String(timeLeft.seconds).padStart(2, '0')}`

  return (
    <span className={`cashier-expiry-badge ${isUrgent ? 'urgent' : 'normal'}`}>
      ⏱ Batal dlm {formatted}
    </span>
  )
}

export default function CashierApp() {
  const [staff, setStaff] = useState<StaffUser | null>(null)
  const [sessionChecking, setSessionChecking] = useState(hasStoredStaffToken)
  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [loginBusy, setLoginBusy] = useState(false)
  const [loginError, setLoginError] = useState('')
  const [view, setView] = useState<CashierView>('orders')
  const [search, setSearch] = useState('')
  const [queueFilter, setQueueFilter] = useState<QueueFilter>('ALL')
  const [orders, setOrders] = useState<StaffOrder[]>([])
  const [selectedOrderNumber, setSelectedOrderNumber] = useState<string | null>(null)
  const [categories, setCategories] = useState<Category[]>([])
  const [products, setProducts] = useState<CashierProduct[]>([])
  const [bundles, setBundles] = useState<CustomerBundle[]>([])
  const [addons, setAddons] = useState<CashierAddon[]>([])
  const [menuTab, setMenuTab] = useState<'all' | 'products' | 'bundles' | 'addons'>('all')
  const [loadingOrders, setLoadingOrders] = useState(false)
  const [loadingProducts, setLoadingProducts] = useState(false)
  const [busyAction, setBusyAction] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [productSearch, setProductSearch] = useState('')

  useEffect(() => {
    const handleAuthExpired = (event: Event) => {
      const detail = (event as CustomEvent<{ scope?: string }>).detail
      if (detail?.scope === 'staff') {
        setStaff(null)
        setOrders([])
        setLoginError('Sesi kasir Anda telah berakhir. Silakan masuk kembali.')
      }
    }
    window.addEventListener('satuang:auth-expired', handleAuthExpired)
    return () => window.removeEventListener('satuang:auth-expired', handleAuthExpired)
  }, [])

  useEffect(() => {
    if (!localStorage.getItem('satuang-token')) return
    getCurrentStaff().then((user) => {
      if (!isCashierRole(user)) {
        localStorage.removeItem('satuang-token')
        localStorage.removeItem('satuang-staff')
        if (user.role === 'admin') {
          setLoginError('Akun Administrator tidak memiliki izin akses ke portal Kasir. Silakan masuk menggunakan akun Kasir.')
        } else {
          setLoginError('Akun ini tidak memiliki akses Kasir.')
        }
        return
      }
      setStaff(user)
    }).catch(() => {
      localStorage.removeItem('satuang-token')
      localStorage.removeItem('satuang-staff')
    }).finally(() => setSessionChecking(false))
  }, [])

  const refreshOrders = useCallback(async (quiet = false) => {
    if (!staff) return
    if (!quiet) setLoadingOrders(true)
    try {
      const response = await getCashierOrders(search)
      setOrders(response.orders)
      setError('')
      setSelectedOrderNumber((selected) => selected && response.orders.some((order) => order.order_number === selected) ? selected : response.orders[0]?.order_number ?? null)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Pesanan belum dapat dimuat. Coba muat ulang.')
    } finally {
      setLoadingOrders(false)
    }
  }, [staff, search])

  useEffect(() => {
    if (!staff || view !== 'orders') return
    const timer = window.setTimeout(() => { void refreshOrders() }, search ? 250 : 0)
    return () => window.clearTimeout(timer)
  }, [staff, view, refreshOrders, search])

  useEffect(() => {
    if (!staff || view !== 'orders') return
    const refreshQuiet = () => {
      void refreshOrders(true)
    }
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshQuiet()
      }
    }
    const timer = window.setInterval(refreshQuiet, 4000)
    window.addEventListener('focus', refreshQuiet)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', refreshQuiet)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [staff, view, refreshOrders])

  const reloadCatalog = useCallback(async () => {
    if (!staff) return
    setLoadingProducts(true)
    try {
      const response = await getCashierProducts()
      setCategories(response.categories ?? [])
      setProducts(response.products)
      setBundles(response.bundles ?? [])
      setAddons(response.addons ?? [])
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Katalog menu belum dapat dimuat.')
    } finally {
      setLoadingProducts(false)
    }
  }, [staff])

  useEffect(() => {
    if (!staff || (view !== 'menu' && view !== 'pos')) return
    let active = true
    getCashierProducts()
      .then((response) => {
        if (!active) return
        setCategories(response.categories ?? [])
        setProducts(response.products)
        setBundles(response.bundles ?? [])
        setAddons(response.addons ?? [])
      })
      .catch((cause: Error) => {
        if (active) setError(cause.message)
      })
      .finally(() => {
        if (active) setLoadingProducts(false)
      })
    return () => { active = false }
  }, [staff, view])

  const needConfirmationOrders = useMemo(
    () => orders.filter((o) =>
      (o.payment_method === 'cash' && o.order_status === 'MENUNGGU_PEMBAYARAN') ||
      (o.payment_method !== 'cash' && o.payment_status === 'BERHASIL' && !o.payments?.some((p) => p.verified_by))
    ),
    [orders]
  )
  const inProgressOrders = useMemo(
    () => orders.filter((o) =>
      o.order_status === 'SEDANG_DIBUAT' ||
      (o.order_status === 'PESANAN_DITERIMA' && (o.payment_method === 'cash' || Boolean(o.payments?.some((p) => p.verified_by))))
    ),
    [orders]
  )
  const readyOrders = useMemo(
    () => orders.filter((o) => o.order_status === 'SIAP_DIAMBIL'),
    [orders]
  )
  const completedOrders = useMemo(
    () => orders.filter((o) => o.order_status === 'SELESAI'),
    [orders]
  )
  const cancelledOrders = useMemo(
    () => orders.filter((o) => o.order_status === 'DIBATALKAN'),
    [orders]
  )

  const filteredOrders = useMemo(() => {
    return orders.filter((order) => {
      if (queueFilter === 'ALL') return true
      if (queueFilter === 'KONFIRMASI') {
        return (
          (order.payment_method === 'cash' && order.order_status === 'MENUNGGU_PEMBAYARAN') ||
          (order.payment_method !== 'cash' && order.payment_status === 'BERHASIL' && !order.payments?.some((p) => p.verified_by))
        )
      }
      if (queueFilter === 'SEDANG_DIBUAT') {
        return (
          order.order_status === 'SEDANG_DIBUAT' ||
          (order.order_status === 'PESANAN_DITERIMA' &&
            (order.payment_method === 'cash' || Boolean(order.payments?.some((p) => p.verified_by))))
        )
      }
      if (queueFilter === 'SIAP_DIAMBIL') {
        return order.order_status === 'SIAP_DIAMBIL'
      }
      if (queueFilter === 'SELESAI') {
        return order.order_status === 'SELESAI'
      }
      if (queueFilter === 'DIBATALKAN') {
        return order.order_status === 'DIBATALKAN'
      }
      return true
    })
  }, [orders, queueFilter])
  const selectedOrder = useMemo(() => orders.find((order) => order.order_number === selectedOrderNumber) ?? null, [orders, selectedOrderNumber])
  const filteredProducts = useMemo(() => products.filter((product) => `${product.name} ${productTypeLabel(product.item_type)}`.toLowerCase().includes(productSearch.toLowerCase())), [products, productSearch])
  const filteredBundles = useMemo(() => bundles.filter((bundle) => `${bundle.name} ${bundle.description ?? ''}`.toLowerCase().includes(productSearch.toLowerCase())), [bundles, productSearch])
  const filteredAddons = useMemo(() => addons.filter((addon) => addon.name.toLowerCase().includes(productSearch.toLowerCase())), [addons, productSearch])
  const selectedPreparationGroups = useMemo(() => {
    if (!selectedOrder) return []
    const grouped = new Map<string, StaffOrder['items']>()
    for (const item of selectedOrder.items) {
      const itemType = item.item_type === 'food' ? 'food' : item.item_type === 'other' ? 'other' : 'drink'
      grouped.set(itemType, [...(grouped.get(itemType) ?? []), item])
    }
    return Array.from(grouped.entries()).map(([itemType, items]) => ({
      itemType,
      label: preparationGroupLabel(itemType),
      items,
      readyCount: items.filter((item) => item.preparation_status === 'SIAP').length,
      status: items.every((item) => item.preparation_status === 'SIAP') ? 'SIAP' : items.some((item) => item.preparation_status !== 'MENUNGGU') ? 'DIPROSES' : 'MENUNGGU',
      allProcessing: items.every((item) => item.preparation_status === 'DIPROSES'),
    }))
  }, [selectedOrder])

  async function submitLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setLoginError('')
    setLoginBusy(true)
    try {
      const user = await loginStaff(loginEmail.trim(), loginPassword)
      if (!isCashierRole(user)) {
        try { await logoutStaff() } catch { /* access token is cleared by logoutStaff */ }
        throw new Error('Akun Administrator tidak memiliki izin akses ke portal Kasir. Silakan masuk menggunakan akun Kasir.')
      }
      setStaff(user)
      setLoginPassword('')
      setView('orders')
      setNotice('')
    } catch (cause) {
      setLoginError(cause instanceof Error ? cause.message : 'Tidak dapat masuk. Periksa kembali akun dan kata sandi.')
    } finally {
      setLoginBusy(false)
    }
  }

  async function signOut() {
    try { await logoutStaff() } catch { /* logoutStaff always clears local session */ }
    setStaff(null)
    setOrders([])
    setCategories([])
    setProducts([])
    setSelectedOrderNumber(null)
    setLoginPassword('')
  }

  async function handleConfirmCash(order: StaffOrder) {
    const popup = window.open('', '_blank', 'width=460,height=800')
    setBusyAction(`payment:${order.order_number}`)
    setError('')
    setNotice('')
    try {
      const result = await confirmCashPayment(order.order_number)
      if (popup) {
        popup.document.open()
        popup.document.write(printMarkup(result.order))
        popup.document.close()
      } else if (!printViaHiddenFrame(result.order)) {
        setNotice('Pembayaran berhasil dikonfirmasi. Jika halaman cetak tidak muncul otomatis, tekan tombol Cetak pada detail pesanan.')
      }
      setSelectedOrderNumber(order.order_number)
      await refreshOrders(true)
    } catch (cause) {
      popup?.close()
      setError(cause instanceof Error ? cause.message : 'Pembayaran belum dapat dikonfirmasi.')
      await refreshOrders(true)
    } finally {
      setBusyAction('')
    }
  }

  async function handleConfirmOnline(order: StaffOrder) {
    const popup = window.open('', '_blank', 'width=460,height=800')
    setBusyAction(`payment:${order.order_number}`)
    setError('')
    setNotice('')
    try {
      const result = await confirmOnlineOrder(order.order_number)
      if (popup) {
        popup.document.open()
        popup.document.write(printMarkup(result.order))
        popup.document.close()
      } else if (!printViaHiddenFrame(result.order)) {
        setNotice('Pembayaran cashless berhasil dikonfirmasi. Jika halaman cetak tidak muncul otomatis, tekan tombol Cetak pada detail pesanan.')
      }
      setSelectedOrderNumber(order.order_number)
      await refreshOrders(true)
    } catch (cause) {
      popup?.close()
      setError(cause instanceof Error ? cause.message : 'Pembayaran cashless belum dapat dikonfirmasi.')
      await refreshOrders(true)
    } finally {
      setBusyAction('')
    }
  }

  async function handlePreparationGroupStatus(orderNumber: string, itemType: string, status: 'DIPROSES' | 'SIAP') {
    setBusyAction(`group:${orderNumber}:${itemType}`)
    setError('')
    try {
      await updatePreparationGroupStatus(orderNumber, itemType, status)
      await refreshOrders(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Status kategori belum dapat diperbarui.')
      await refreshOrders(true)
    } finally {
      setBusyAction('')
    }
  }

  async function handleComplete(order: StaffOrder) {
    setBusyAction(`complete:${order.order_number}`)
    setError('')
    setNotice('')
    try {
      await completeCashierOrder(order.order_number)
      setNotice(`Pesanan ${order.order_number} selesai dan dipindahkan ke riwayat.`)
      await refreshOrders(true)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Pesanan belum dapat diselesaikan.')
      await refreshOrders(true)
    } finally {
      setBusyAction('')
    }
  }

  async function handleAvailability(product: CashierProduct) {
    setBusyAction(`product:${product.id}`)
    setError('')
    try {
      const response = await updateCashierProductAvailability(product.id, !product.is_available)
      setProducts((current) => current.map((item) => item.id === product.id ? response.product : item))
      setNotice(`${product.name} ${response.product.is_available ? 'tersedia kembali' : 'ditandai habis'}.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Ketersediaan menu belum dapat diperbarui.')
    } finally {
      setBusyAction('')
    }
  }

  async function handleBundleAvailability(bundle: CustomerBundle) {
    const nextState = !bundle.is_active
    setBusyAction(`bundle:${bundle.id}`)
    setError('')
    try {
      const response = await updateCashierBundleAvailability(bundle.id, nextState)
      setBundles((current) => current.map((item) => item.id === bundle.id ? response.bundle : item))
      setNotice(`Paket ${bundle.name} ${response.bundle.is_active ? 'tersedia kembali' : 'ditandai habis'}.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Ketersediaan paket menu belum dapat diperbarui.')
    } finally {
      setBusyAction('')
    }
  }

  async function handleAddonAvailability(addon: CashierAddon) {
    setBusyAction(`addon:${addon.id}`)
    setError('')
    try {
      const response = await updateCashierAddonAvailability(addon.id, !addon.is_available)
      setAddons((current) => current.map((item) => item.id === addon.id ? response.addon : item))
      setNotice(`Extra ${addon.name} ${response.addon.is_available ? 'tersedia kembali' : 'ditandai habis'}.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Ketersediaan extra / topping belum dapat diperbarui.')
    } finally {
      setBusyAction('')
    }
  }

  if (sessionChecking) return <div className="cashier-loading" role="status"><span className="cashier-spinner" />Memeriksa sesi…</div>

  if (!staff) return <main className="cashier-login-page">
    <section className="cashier-login">
      <a className="cashier-brand" href="/" aria-label="SA.TUANG COFFEE"><SatuangLogoMark className="cashier-brand-mark" /><span><SatuangWordmark /><small>BANJAR WIJAYA</small></span></a>
      <span className="cashier-eyebrow">AKSES OPERASIONAL</span>
      <h1>Masuk Kasir</h1>
      <p className="cashier-login-intro">Gunakan akun staf SA.TUANG COFFEE untuk membuka antrean dan operasional outlet.</p>
      <form onSubmit={submitLogin} className="cashier-login-form">
        <label>Email<input type="email" required autoComplete="username" value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} placeholder="nama@contoh.com" /></label>
        <label>Kata sandi<input type="password" required autoComplete="current-password" value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} placeholder="Kata sandi" /></label>
        {loginError && <p className="cashier-error" role="alert">{loginError}</p>}
        <button className="cashier-button primary wide" disabled={loginBusy}>{loginBusy ? 'Memeriksa akun…' : 'Masuk ke Kasir'}</button>
      </form>
      <a className="cashier-back-home" href="/">← Kembali ke halaman pelanggan</a>
    </section>
  </main>

  return <div className="cashier-app">
    <header className="cashier-topbar">
      <a className="cashier-brand" href="/kasir"><SatuangLogoMark className="cashier-brand-mark" /><span><SatuangWordmark /><small>BANJAR WIJAYA</small></span></a>
      <nav className="cashier-view-switch" aria-label="Menu utama kasir">
        <button className={view === 'orders' ? 'selected' : ''} onClick={() => { setView('orders'); setNotice(''); setError('') }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><line x1="7" y1="9" x2="17" y2="9"/><line x1="7" y1="13" x2="17" y2="13"/><line x1="7" y1="17" x2="13" y2="17"/></svg>
          <span>Pesanan</span>
        </button>
        <button className={view === 'pos' ? 'selected' : ''} onClick={() => { setLoadingProducts(true); setView('pos'); setNotice(''); setError('') }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
          <span>Walk-in</span>
        </button>
        <button className={view === 'menu' ? 'selected' : ''} onClick={() => { setLoadingProducts(true); setView('menu'); setNotice(''); setError('') }}>
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/></svg>
          <span>Menu</span>
        </button>
      </nav>
      <div className="cashier-account"><span className="cashier-account-avatar">{staff.name.slice(0, 1).toUpperCase()}</span><span className="cashier-account-copy"><b>{staff.name}</b><small>Kasir</small></span><button className="cashier-logout" onClick={() => void signOut()}>Keluar</button></div>
    </header>
    <main className="cashier-main">
      <div className="cashier-page-head">
        <div>
          <span className="cashier-eyebrow">SA.TUANG COFFEE · BANJAR WIJAYA</span>
          <h1>{view === 'orders' ? 'Antrean pesanan' : view === 'pos' ? 'Pesanan walk-in' : 'Ketersediaan menu'}</h1>
          <p>{view === 'orders' ? 'Pantau antrean pesanan hari ini, pembayaran, dan alur persiapan.' : view === 'pos' ? 'Catat pesanan pelanggan langsung di kasir tanpa perlu HP pelanggan.' : 'Perbarui status menu sesuai ketersediaan hari ini.'}</p>
        </div>
        <div className="cashier-head-actions">
          <div className="cashier-head-date"><span>◷</span>{todayLabel}</div>
        </div>
      </div>
      {error && <div className="cashier-alert error" role="alert"><span>!</span>{error}<button aria-label="Tutup pesan" onClick={() => setError('')}>×</button></div>}
      {notice && <div className="cashier-alert success" role="status"><span>✓</span>{notice}<button aria-label="Tutup pesan" onClick={() => setNotice('')}>×</button></div>}

      {view === 'orders' ? <>
        <div className="cashier-summary-row">
          <div className="cashier-summary-card">
            <small>PERLU KONFIRMASI</small>
            <strong>{needConfirmationOrders.length}</strong>
          </div>

          <div className="cashier-summary-card">
            <small>SEDANG DIBUAT</small>
            <strong>{inProgressOrders.length}</strong>
          </div>

          <div className="cashier-summary-card">
            <small>SIAP DIAMBIL</small>
            <strong>{readyOrders.length}</strong>
          </div>

          <div className="cashier-summary-card">
            <small>SELESAI</small>
            <strong>{completedOrders.length}</strong>
          </div>

          {cancelledOrders.length > 0 && (
            <div className="cashier-summary-card">
              <small>DIBATALKAN</small>
              <strong style={{ color: '#c5221f' }}>{cancelledOrders.length}</strong>
            </div>
          )}

          <div className="cashier-summary-card">
            <small>TOTAL HARI INI</small>
            <strong>{orders.length}</strong>
          </div>
        </div>

        <div className="cashier-workspace">
          <section className="cashier-queue-panel" aria-label="Daftar pesanan">
            <div className="queue-panel-head"><div><h2>Antrean hari ini</h2><span>{filteredOrders.length} pesanan</span></div><button className="cashier-icon-button" onClick={() => void refreshOrders()} aria-label="Muat ulang pesanan" title="Muat ulang">↻</button></div>
            <label className="cashier-search"><span>⌕</span><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari kode atau nama pelanggan" /></label>
            <div className="cashier-filter-row">
              {[
                { id: 'ALL' as const, label: 'Semua', count: orders.length },
                { id: 'KONFIRMASI' as const, label: 'Menunggu konfirmasi', count: needConfirmationOrders.length },
                { id: 'SEDANG_DIBUAT' as const, label: 'Sedang dibuat', count: inProgressOrders.length },
                { id: 'SIAP_DIAMBIL' as const, label: 'Siap diambil', count: readyOrders.length },
                { id: 'SELESAI' as const, label: 'Selesai', count: completedOrders.length },
                { id: 'DIBATALKAN' as const, label: 'Dibatalkan', count: cancelledOrders.length },
              ].map((btn) => (
                <button
                  key={btn.id}
                  className={queueFilter === btn.id ? 'active' : ''}
                  onClick={() => { setQueueFilter(btn.id); setSelectedOrderNumber(null) }}
                >
                  {btn.label} <small style={{ opacity: 0.8, marginLeft: '3px' }}>({btn.count})</small>
                </button>
              ))}
            </div>
            <div className="cashier-queue-list">
              {loadingOrders && !orders.length ? <div className="cashier-empty"><span className="cashier-spinner" />Memuat pesanan…</div> : filteredOrders.length ? filteredOrders.map((order) => <button key={order.order_number} className={`cashier-queue-card ${selectedOrderNumber === order.order_number ? 'selected' : ''}`} onClick={() => setSelectedOrderNumber(order.order_number)}><div className="queue-card-top"><div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>{order.daily_ticket_number && <span style={{ background: '#ffdd00', color: '#000', fontWeight: 900, padding: '1px 6px', borderRadius: '4px', border: '1px solid #000', fontSize: '11px' }}>{order.daily_ticket_number}</span>}<strong>{order.order_number}</strong></div><span className={`cashier-status ${order.order_status.toLowerCase()}`}>{orderStatusLabels[order.order_status] ?? order.order_status}</span></div><div className="queue-customer">{order.customer_name}</div><div className="queue-card-bottom"><span>{order.items.length} item · {dateTime(order.created_at)}</span><b>{rupiah(order.total)}</b></div><div className="queue-payment-line"><span className={`cashier-payment ${order.payment_status === 'BERHASIL' ? 'paid' : ''}`}>{order.payment_method === 'cash' ? 'CASH' : 'CASHLESS'} · {order.order_status === 'DIBATALKAN' ? (order.cancellation_type === 'expired' ? 'Kedaluwarsa' : 'Dibatalkan') : (paymentStatusLabels[order.payment_status] ?? order.payment_status)}</span>{order.order_status === 'MENUNGGU_PEMBAYARAN' && <OrderExpiryBadge expiresAt={order.expires_at} onExpire={() => void refreshOrders(true)} />}{order.payment_method !== 'cash' && order.payment_status === 'BERHASIL' && !order.payments?.some((p) => p.verified_by) && <span style={{ background: '#f59e0b', color: '#000', fontSize: '10px', fontWeight: 800, padding: '2px 6px', borderRadius: '4px', textTransform: 'uppercase' }}>Perlu Cetak</span>}</div></button>) : <div className="cashier-empty"><span className="empty-cup"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8h1a4 4 0 0 1 0 8h-1"/><path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z"/><line x1="6" y1="1" x2="6" y2="4"/><line x1="10" y1="1" x2="10" y2="4"/><line x1="14" y1="1" x2="14" y2="4"/></svg></span><strong>{search ? 'Pesanan tidak ditemukan' : 'Belum ada pesanan pada kategori ini'}</strong><p>{search ? 'Coba kode antrean atau nama yang berbeda.' : 'Pesanan hari ini akan muncul di bagian ini saat tersedia.'}</p></div>}
            </div>
            <div className="queue-auto-refresh"><span className="cashier-live-dot" /> Diperbarui otomatis setiap 20 detik</div>
          </section>
          <section className="cashier-detail-panel" aria-label="Detail pesanan">
            {selectedOrder ? <>
              <div className="detail-topline"><div><span className="cashier-eyebrow">DETAIL PESANAN</span><h2>{selectedOrder.daily_ticket_number ? `${selectedOrder.daily_ticket_number} · ` : ''}{selectedOrder.order_number}</h2></div><span className={`cashier-status large ${selectedOrder.order_status.toLowerCase()}`}>{orderStatusLabels[selectedOrder.order_status] ?? selectedOrder.order_status}</span></div>
              <div className="detail-customer"><span className="customer-avatar">{selectedOrder.customer_name.slice(0, 1).toUpperCase()}</span><div><strong>{selectedOrder.customer_name}</strong><small>{selectedOrder.customer_phone || 'Pelanggan'}</small></div><time>{dateTime(selectedOrder.created_at)}</time></div>
              <div className="detail-payment"><div><small>METODE PEMBAYARAN</small><strong>{selectedOrder.payment_method === 'cash' ? 'CASH' : 'CASHLESS'}</strong></div><div><small>STATUS PEMBAYARAN</small><strong className={selectedOrder.payment_status === 'BERHASIL' ? 'text-success' : 'text-amber'}>{selectedOrder.order_status === 'DIBATALKAN' ? (selectedOrder.cancellation_type === 'expired' ? 'Kedaluwarsa' : 'Dibatalkan') : (paymentStatusLabels[selectedOrder.payment_status] ?? selectedOrder.payment_status)}</strong></div></div>
              {selectedOrder.payment_method === 'cash' && selectedOrder.payment_status === 'MENUNGGU' && selectedOrder.order_status === 'MENUNGGU_PEMBAYARAN' && <div className="cashier-payment-callout"><span>◉</span><div><strong>Konfirmasi pembayaran tunai</strong><small>Pastikan pembayaran diterima sebelum mengonfirmasi pesanan.</small>{selectedOrder.expires_at && <div style={{ marginTop: '8px', display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}><OrderExpiryBadge expiresAt={selectedOrder.expires_at} onExpire={() => void refreshOrders(true)} /><small style={{ color: '#8c3d18', fontWeight: 600 }}>Otomatis batal jika melewati batas waktu pembayaran.</small></div>}</div><button className="cashier-button primary" disabled={busyAction === `payment:${selectedOrder.order_number}`} onClick={() => void handleConfirmCash(selectedOrder)}>{busyAction === `payment:${selectedOrder.order_number}` ? 'Menyimpan…' : 'Konfirmasi & cetak'}</button></div>}
              {selectedOrder.payment_method !== 'cash' && selectedOrder.payment_status === 'BERHASIL' && !selectedOrder.payments?.some((p) => p.verified_by) && (
                <div
                  className="cashier-payment-callout"
                  style={{ background: '#fef3c7', borderColor: '#f59e0b' }}
                >
                  <span>◉</span>
                  <div>
                    <strong>Konfirmasi pembayaran cashless & cetak</strong>
                    <small>
                      Pembayaran cashless telah diterima (Lunas). Konfirmasi pesanan dan cetak invoice + KOT untuk barista/dapur.
                    </small>
                  </div>
                  <button
                    className="cashier-button primary"
                    disabled={busyAction === `payment:${selectedOrder.order_number}`}
                    onClick={() => void handleConfirmOnline(selectedOrder)}
                  >
                    {busyAction === `payment:${selectedOrder.order_number}` ? 'Menyimpan…' : 'Konfirmasi & cetak'}
                  </button>
                </div>
              )}
              {selectedOrder.order_status === 'DIBATALKAN' && (() => {
                const isCustomer = selectedOrder.cancellation_type === 'customer'
                const isExpired = selectedOrder.cancellation_type === 'expired'
                const cancelTitle = isCustomer
                  ? 'Dibatalkan oleh Pelanggan'
                  : isExpired
                  ? 'Batas Waktu Pembayaran Habis'
                  : 'Pesanan Dibatalkan'
                const cancelDetail = isCustomer
                  ? 'Pelanggan membatalkan pesanan ini sendiri sebelum pembayaran selesai.'
                  : isExpired
                  ? 'Pesanan ini dibatalkan otomatis karena melewati batas waktu pembayaran.'
                  : selectedOrder.cancellation_reason || 'Pesanan ini dibatalkan oleh sistem atau penyedia pembayaran.'
                return (
                  <div className="cashier-payment-callout" style={{ background: '#fdf2f2', border: '1.5px solid #f8b4b4' }}>
                    <span style={{ color: '#c81e1e' }}>✕</span>
                    <div>
                      <strong style={{ color: '#9b1c1c' }}>{cancelTitle}</strong>
                      <small style={{ color: '#771d1d' }}>{cancelDetail}</small>
                    </div>
                  </div>
                )
              })()}
              {selectedOrder.payment_status === 'MENUNGGU' && selectedOrder.payment_method !== 'cash' && <div className="cashier-payment-callout waiting"><span>◷</span><div><strong>Menunggu verifikasi pembayaran</strong><small>Pembayaran cashless akan diproses setelah konfirmasi dari penyedia pembayaran.</small></div></div>}
              <div className="detail-section-head"><div><h3>Item pesanan</h3><span>{selectedOrder.items.reduce((sum, item) => sum + item.quantity, 0)} item</span></div>{selectedOrder.payment_status === 'BERHASIL' && <button className="cashier-button outline compact cashier-print" onClick={() => { if (!openPrintWindow(selectedOrder)) setNotice('Izinkan jendela cetak pada browser untuk mencetak invoice dan KOT.') }}>Cetak invoice + KOT</button>}</div>
              <div className="cashier-order-items">{selectedPreparationGroups.map((group) => {
                const groupActionKey = `group:${selectedOrder.order_number}:${group.itemType}`
                const canUpdateGroup = ['PESANAN_DITERIMA', 'SEDANG_DIBUAT', 'SIAP_DIAMBIL'].includes(selectedOrder.order_status)
                return <section className="cashier-preparation-group" key={group.itemType}>
                  <div className="cashier-preparation-head">
                    <div>
                      <strong>{group.label}</strong>
                      <small>{group.items.length} item{selectedOrder.order_status !== 'DIBATALKAN' ? ` · ${group.readyCount}/${group.items.length} siap` : ''}</small>
                    </div>
                    {selectedOrder.order_status !== 'DIBATALKAN' && (
                      <div className={`item-preparation ${group.status === 'SIAP' ? 'ready' : group.status === 'DIPROSES' ? 'processing' : ''}`}>
                        <span />{group.status === 'SIAP' ? 'Siap' : group.status === 'DIPROSES' ? 'Sedang dibuat' : 'Menunggu persiapan'}
                      </div>
                    )}
                  </div>
                  <div className="cashier-group-items">{group.items.map((item) => <article className="cashier-order-item" key={item.id}><div className="item-type-icon">{item.item_type === 'food' ? '◒' : item.item_type === 'drink' ? '◉' : '◈'}</div><div className="cashier-item-copy"><div className="cashier-item-title"><span>{item.quantity}× {item.product_name_snapshot}</span><span>{rupiah(item.line_total)}</span></div><small>{item.unit_price ? rupiah(item.unit_price) : ''}</small>{item.special_instructions && <div className="item-note"><span>Catatan:</span>{parseInstructionLines(item.special_instructions).map((line, i) => <span key={i}>{line}</span>)}</div>}</div></article>)}</div>
                  {canUpdateGroup && group.readyCount < group.items.length && <div className="cashier-group-actions"><button className="ready-action" disabled={busyAction === groupActionKey} onClick={() => void handlePreparationGroupStatus(selectedOrder.order_number, group.itemType, 'SIAP')}>Tandai kategori siap</button></div>}
                </section>
              })}</div>
              <div className="cashier-total-box"><div><span>Subtotal</span><span>{rupiah(selectedOrder.subtotal)}</span></div>{Number(selectedOrder.discount_total) + Number(selectedOrder.points_discount) > 0 && <div><span>Diskon</span><span>−{rupiah(Number(selectedOrder.discount_total) + Number(selectedOrder.points_discount))}</span></div>}<div className="grand-total"><strong>Total</strong><strong>{rupiah(selectedOrder.total)}</strong></div></div>
              {selectedOrder.order_status === 'SIAP_DIAMBIL' && selectedOrder.payment_status === 'BERHASIL' && <button className="cashier-button complete-order wide" disabled={busyAction === `complete:${selectedOrder.order_number}`} onClick={() => void handleComplete(selectedOrder)}>{busyAction === `complete:${selectedOrder.order_number}` ? 'Menyelesaikan…' : '✓  Tandai pesanan sudah diserahkan'}</button>}
              {selectedOrder.order_status === 'SELESAI' && <div className="order-complete-note"><span>✓</span> Pesanan telah diserahkan kepada pelanggan.</div>}
            </> : <div className="cashier-detail-empty"><span>▤</span><h2>Pilih pesanan</h2><p>Pilih pesanan pada daftar untuk melihat pembayaran, item, dan tindakan yang tersedia.</p></div>}
          </section>
        </div>
      </> : view === 'pos' ? (
        <WalkinPosView
          categories={categories}
          products={products}
          bundles={bundles}
          loadingProducts={loadingProducts}
          onReloadCatalog={() => void reloadCatalog()}
          onError={(msg) => setError(msg)}
          onOrderCreated={(order, printPopup, message) => {
            if (printPopup) {
              printPopup.document.open()
              printPopup.document.write(printMarkup(order))
              printPopup.document.close()
              setNotice(message)
            } else if (order.payment_status === 'BERHASIL') {
              if (!printViaHiddenFrame(order)) {
                setNotice(`${message} Jika halaman cetak tidak muncul otomatis, tekan tombol Cetak pada detail pesanan.`)
              } else {
                setNotice(message)
              }
            } else {
              setNotice(message)
            }
            setError('')
            setQueueFilter('ALL')
            setSelectedOrderNumber(order.order_number)
            setView('orders')
            void refreshOrders(true)
          }}
        />
      ) : <section className="cashier-menu-page">
        <div className="menu-availability-head">
          <div>
            <h2>Ketersediaan menu & paket</h2>
            <p>Item atau paket yang ditandai habis tidak dapat dipesan oleh pelanggan.</p>
          </div>
          <div className="cashier-menu-filter-row">
            <button className={menuTab === 'all' ? 'active' : ''} onClick={() => setMenuTab('all')}>Semua ({products.length + bundles.length + addons.length})</button>
            <button className={menuTab === 'products' ? 'active' : ''} onClick={() => setMenuTab('products')}>Menu Satuan ({products.length})</button>
            <button className={menuTab === 'bundles' ? 'active' : ''} onClick={() => setMenuTab('bundles')}>Paket Menu ({bundles.length})</button>
            <button className={menuTab === 'addons' ? 'active' : ''} onClick={() => setMenuTab('addons')}>Extra / Topping ({addons.length})</button>
          </div>
          <label className="cashier-search">
            <span>⌕</span>
            <input value={productSearch} onChange={(event) => setProductSearch(event.target.value)} placeholder="Cari menu, paket, atau extra" />
          </label>
        </div>
        {loadingProducts ? (
          <div className="cashier-empty"><span className="cashier-spinner" />Memuat menu…</div>
        ) : (filteredProducts.length || filteredBundles.length || filteredAddons.length) ? (
          <div className="cashier-menu-sections">
            {(menuTab === 'all' || menuTab === 'addons') && filteredAddons.length > 0 && (
              <div className="cashier-menu-group">
                <h3 className="cashier-group-title">Extra / Topping ({filteredAddons.length})</h3>
                <div className="cashier-products-grid">
                  {filteredAddons.map((addon) => (
                    <article className={`cashier-product-card ${!addon.is_available ? 'unavailable' : ''}`} key={`addon-${addon.id}`}>
                      <div className="cashier-product-icon">+</div>
                      <div className="cashier-product-content">
                        <span className="cashier-eyebrow">EXTRA / TOPPING</span>
                        <h3>{addon.name}</h3>
                        <strong>+ {rupiah(addon.price)}</strong>
                      </div>
                      <div className="cashier-product-toggle">
                        <span className={addon.is_available ? 'available' : 'not-available'}>
                          {addon.is_available ? 'Tersedia' : 'Habis'}
                        </span>
                        <button
                          className={`availability-switch ${addon.is_available ? 'on' : ''}`}
                          role="switch"
                          aria-checked={addon.is_available}
                          aria-label={`${addon.is_available ? 'Tandai habis' : 'Tandai tersedia'}: ${addon.name}`}
                          disabled={busyAction === `addon:${addon.id}`}
                          onClick={() => void handleAddonAvailability(addon)}
                        >
                          <span />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}
            {(menuTab === 'all' || menuTab === 'bundles') && filteredBundles.length > 0 && (
              <div className="cashier-menu-group">
                <h3 className="cashier-group-title">Paket Menu ({filteredBundles.length})</h3>
                <div className="cashier-products-grid">
                  {filteredBundles.map((bundle) => (
                    <article className={`cashier-product-card ${!bundle.is_active ? 'unavailable' : ''}`} key={`bundle-${bundle.id}`}>
                      <div className="cashier-product-icon">
                        <CashierProductThumbnail
                          imagePath={bundle.image_path}
                          name={bundle.name}
                          fallback={
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="20 12 20 22 4 22 4 12" />
                              <rect x="2" y="7" width="20" height="5" />
                              <line x1="12" y1="22" x2="12" y2="7" />
                              <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" />
                              <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
                            </svg>
                          }
                        />
                      </div>
                      <div className="cashier-product-content">
                        <span className="cashier-eyebrow">{bundle.category?.name ? bundle.category.name.toUpperCase() : 'PAKET MENU'}</span>
                        <h3>{bundle.name}</h3>
                        {bundle.components && bundle.components.length > 0 && (
                          <small className="cashier-bundle-hint">
                            {bundle.components.map((c) => `${c.quantity}x ${c.product?.name ?? 'Item'}`).join(', ')}
                          </small>
                        )}
                        <strong>{rupiah(bundle.price)}</strong>
                      </div>
                      <div className="cashier-product-toggle">
                        <span className={bundle.is_active ? 'available' : 'not-available'}>
                          {bundle.is_active ? 'Tersedia' : 'Habis'}
                        </span>
                        <button
                          className={`availability-switch ${bundle.is_active ? 'on' : ''}`}
                          role="switch"
                          aria-checked={bundle.is_active}
                          aria-label={`${bundle.is_active ? 'Tandai habis' : 'Tandai tersedia'}: ${bundle.name}`}
                          disabled={busyAction === `bundle:${bundle.id}`}
                          onClick={() => void handleBundleAvailability(bundle)}
                        >
                          <span />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}
            {(menuTab === 'all' || menuTab === 'products') && filteredProducts.length > 0 && (
              <div className="cashier-menu-group">
                {menuTab === 'all' && filteredBundles.length > 0 && (
                  <h3 className="cashier-group-title">Menu Satuan ({filteredProducts.length})</h3>
                )}
                <div className="cashier-products-grid">
                  {filteredProducts.map((product) => (
                    <article className={`cashier-product-card ${!product.is_available ? 'unavailable' : ''}`} key={product.id}>
                      <div className="cashier-product-icon">
                        <CashierProductThumbnail
                          imagePath={product.image_path}
                          name={product.name}
                          fallback={
                            product.item_type === 'food' ? (
                              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M18 8v6a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8" />
                                <path d="M4 8h16" />
                                <path d="M12 4v4" />
                                <path d="M8 4h8" />
                              </svg>
                            ) : (
                              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M18 8h1a4 4 0 0 1 0 8h-1" />
                                <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" />
                                <line x1="6" y1="1" x2="6" y2="4" />
                                <line x1="10" y1="1" x2="10" y2="4" />
                                <line x1="14" y1="1" x2="14" y2="4" />
                              </svg>
                            )
                          }
                        />
                      </div>
                      <div className="cashier-product-content">
                        <span className="cashier-eyebrow">{productTypeLabel(product.item_type)}</span>
                        <h3>{product.name}</h3>
                        <strong>{rupiah(product.price)}</strong>
                      </div>
                      <div className="cashier-product-toggle">
                        <span className={product.is_available ? 'available' : 'not-available'}>
                          {product.is_available ? 'Tersedia' : 'Habis'}
                        </span>
                        <button
                          className={`availability-switch ${product.is_available ? 'on' : ''}`}
                          role="switch"
                          aria-checked={product.is_available}
                          aria-label={`${product.is_available ? 'Tandai habis' : 'Tandai tersedia'}: ${product.name}`}
                          disabled={busyAction === `product:${product.id}`}
                          onClick={() => void handleAvailability(product)}
                        >
                          <span />
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="cashier-empty">
            <strong>Menu tidak ditemukan</strong>
            <p>Coba kata kunci lain.</p>
          </div>
        )}
      </section>}
      <footer className="cashier-footer"><span>SA.TUANG COFFEE · BANJAR WIJAYA</span><span>{staff.email}</span></footer>
    </main>
  </div>
}
