import { useEffect, useMemo, useState } from 'react'
import {
  getAdminOrders,
  type AdminOrderSummary,
  type AdminOrdersFilter,
  type StaffOrder,
} from '../../../api'
import { AdminPagination } from './AdminPagination'

type DatePreset = 'all' | 'today' | 'yesterday' | '7d' | 'month' | 'custom'

type AdminOrdersViewProps = {
  initialOrders: StaffOrder[]
  initialSummary?: AdminOrderSummary
  refreshSignal: number
  currency: (value: string | number) => string
  dateTime: (value: string) => string
  statusNames: Record<string, string>
  onSelectOrder: (order: StaffOrder) => void
  onError: (msg: string) => void
}

const paymentMethodLabels: Record<string, string> = {
  cash: 'Tunai (Cash)',
  qris: 'QRIS Kasir',
  edc: 'EDC / Debit',
  midtrans: 'Online (Midtrans)',
  va: 'Virtual Account',
}

function localDateISO(date: Date): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

function presetDates(preset: Exclude<DatePreset, 'custom'>): { from: string; to: string } {
  const now = new Date()
  const today = localDateISO(now)
  if (preset === 'today') return { from: today, to: today }
  if (preset === 'yesterday') {
    const y = new Date(now)
    y.setDate(y.getDate() - 1)
    const d = localDateISO(y)
    return { from: d, to: d }
  }
  if (preset === '7d') {
    const start = new Date(now)
    start.setDate(start.getDate() - 6)
    return { from: localDateISO(start), to: today }
  }
  if (preset === 'month') {
    const first = new Date(now.getFullYear(), now.getMonth(), 1)
    return { from: localDateISO(first), to: today }
  }
  return { from: '', to: '' }
}

function csvSafeCell(value: string | number | null | undefined): string {
  const raw = String(value ?? '')
  const neutralized = /^[=+\-@]/.test(raw) ? `'${raw}` : raw
  return `"${neutralized.replace(/"/g, '""')}"`
}

export function AdminOrdersView({
  initialOrders,
  initialSummary,
  refreshSignal,
  currency,
  dateTime,
  statusNames,
  onSelectOrder,
  onError,
}: AdminOrdersViewProps) {
  const [preset, setPreset] = useState<DatePreset>('all')
  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [q, setQ] = useState('')
  const [debouncedQ, setDebouncedQ] = useState('')
  const [orderStatus, setOrderStatus] = useState('')
  const [paymentStatus, setPaymentStatus] = useState('')
  const [paymentMethod, setPaymentMethod] = useState('')
  const [channel, setChannel] = useState<'' | 'web' | 'walkin'>('')

  const [orders, setOrders] = useState<StaffOrder[]>(initialOrders)
  const [summary, setSummary] = useState<AdminOrderSummary | undefined>(initialSummary)
  const [fetching, setFetching] = useState(false)
  const [page, setPage] = useState(1)
  const [pageSize, setPageSize] = useState(20)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedQ(q)
      setPage(1)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [q])

  useEffect(() => {
    let cancelled = false
    const filters: AdminOrdersFilter = {
      q: debouncedQ,
      status: orderStatus,
      payment_status: paymentStatus,
      payment_method: paymentMethod,
      channel,
      date_from: dateFrom,
      date_to: dateTo,
    }
    getAdminOrders(filters)
      .then((res) => {
        if (cancelled) return
        setOrders(res.orders)
        setSummary(res.summary)
      })
      .catch((err) => {
        if (!cancelled) {
          onError(err instanceof Error ? err.message : 'Data pesanan belum dapat dimuat.')
        }
      })
      .finally(() => {
        if (!cancelled) setFetching(false)
      })

    return () => {
      cancelled = true
    }
  }, [
    debouncedQ,
    orderStatus,
    paymentStatus,
    paymentMethod,
    channel,
    dateFrom,
    dateTo,
    refreshSignal,
    onError,
  ])

  function applyPreset(next: Exclude<DatePreset, 'custom'>) {
    const range = presetDates(next)
    setFetching(true)
    setPreset(next)
    setDateFrom(range.from)
    setDateTo(range.to)
    setPage(1)
  }

  function resetAllFilters() {
    setFetching(true)
    setPreset('all')
    setDateFrom('')
    setDateTo('')
    setQ('')
    setDebouncedQ('')
    setOrderStatus('')
    setPaymentStatus('')
    setPaymentMethod('')
    setChannel('')
    setPage(1)
  }

  function exportCsv() {
    const headers = [
      'No. Pesanan',
      'No. Antrean',
      'Waktu',
      'Channel',
      'Pelanggan',
      'No. HP',
      'Metode Bayar',
      'Status Bayar',
      'Status Pesanan',
      'Rincian Item',
      'Subtotal',
      'Diskon',
      'Total',
    ]
    const rows = orders.map((o) => {
      const discounts = Number(o.discount_total || 0) + Number(o.points_discount || 0)
      const itemsText = (o.items ?? [])
        .map((it) => `${it.quantity}x ${it.product_name_snapshot}`)
        .join(' | ')
      return [
        o.order_number,
        o.daily_ticket_number || '-',
        new Date(o.created_at).toLocaleString('id-ID'),
        o.user_id ? 'Walk-in Kasir' : 'Web Pelanggan',
        o.customer_name,
        o.customer_phone || '-',
        paymentMethodLabels[o.payment_method] ?? o.payment_method.toUpperCase(),
        o.payment_status,
        statusNames[o.order_status] ?? o.order_status,
        itemsText,
        Number(o.subtotal || 0),
        discounts,
        Number(o.total || 0),
      ]
        .map(csvSafeCell)
        .join(',')
    })

    const csvContent = '\uFEFF' + [headers.map(csvSafeCell).join(','), ...rows].join('\r\n')
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    const stamp = dateFrom || dateTo ? `${dateFrom || 'awal'}_sd_${dateTo || 'sekarang'}` : localDateISO(new Date())
    a.href = url
    a.download = `penjualan-satuang-${stamp}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
  }

  const paginatedOrders = useMemo(
    () => orders.slice((page - 1) * pageSize, page * pageSize),
    [orders, page, pageSize],
  )

  const hasActiveFilter = Boolean(
    q.trim() || orderStatus || paymentStatus || paymentMethod || channel || dateFrom || dateTo,
  )

  const computedSummary = summary ?? {
    total_orders: orders.length,
    paid_orders: orders.filter((o) => o.payment_status === 'BERHASIL').length,
    cancelled_orders: orders.filter((o) => o.order_status === 'DIBATALKAN').length,
    total_revenue: orders
      .filter((o) => o.payment_status === 'BERHASIL')
      .reduce((acc, o) => acc + Number(o.total || 0), 0),
    total_discount: orders
      .filter((o) => o.payment_status === 'BERHASIL')
      .reduce((acc, o) => acc + Number(o.discount_total || 0) + Number(o.points_discount || 0), 0),
    total_items_sold: orders
      .filter((o) => o.payment_status === 'BERHASIL')
      .reduce((acc, o) => acc + (o.items?.reduce((s, it) => s + it.quantity, 0) ?? 0), 0),
    avg_order_value: 0,
    payment_breakdown: [],
    top_products: [],
  }

  return (
    <div className="admin-sales-stack">
      {/* KPI Summary Cards */}
      <div className="admin-stat-grid sales">
        <article className="admin-stat-card accent">
          <span>TOTAL OMZET LUNAS</span>
          <strong>{currency(computedSummary.total_revenue)}</strong>
          <small>{computedSummary.paid_orders} transaksi lunas</small>
        </article>
        <article className="admin-stat-card">
          <span>ITEM TERJUAL</span>
          <strong>{computedSummary.total_items_sold}</strong>
          <small>Cup / porsi dari transaksi lunas</small>
        </article>
        <article className="admin-stat-card">
          <span>RATA-RATA TRANSAKSI</span>
          <strong>{currency(computedSummary.avg_order_value)}</strong>
          <small>Nilai belanja per transaksi lunas</small>
        </article>
        <article className="admin-stat-card">
          <span>TOTAL DISKON</span>
          <strong>{currency(computedSummary.total_discount)}</strong>
          <small>Promo &amp; penukaran poin</small>
        </article>
        <article className="admin-stat-card">
          <span>JUMLAH PESANAN</span>
          <strong>{computedSummary.total_orders}</strong>
          <small>
            {computedSummary.cancelled_orders > 0
              ? `${computedSummary.cancelled_orders} dibatalkan`
              : 'Semua sesuai filter'}
          </small>
        </article>
      </div>

      {/* Filters Panel */}
      <section className="admin-panel">
        <div className="admin-sales-filter-bar">
          <div className="admin-preset-row">
            <span className="admin-filter-label">Periode:</span>
            {[
              { id: 'all' as const, label: 'Semua' },
              { id: 'today' as const, label: 'Hari Ini' },
              { id: 'yesterday' as const, label: 'Kemarin' },
              { id: '7d' as const, label: '7 Hari Terakhir' },
              { id: 'month' as const, label: 'Bulan Ini' },
            ].map((item) => (
              <button
                key={item.id}
                type="button"
                className={`admin-preset-btn ${preset === item.id ? 'active' : ''}`}
                onClick={() => applyPreset(item.id)}
              >
                {item.label}
              </button>
            ))}

            <div className="admin-date-range">
              <input
                type="date"
                aria-label="Dari tanggal"
                value={dateFrom}
                onChange={(e) => {
                  setFetching(true)
                  setPreset('custom')
                  setDateFrom(e.target.value)
                  setPage(1)
                }}
              />
              <span>–</span>
              <input
                type="date"
                aria-label="Sampai tanggal"
                value={dateTo}
                onChange={(e) => {
                  setFetching(true)
                  setPreset('custom')
                  setDateTo(e.target.value)
                  setPage(1)
                }}
              />
            </div>
          </div>

          <div className="admin-sales-controls">
            <label className="admin-search">
              <span>⌕</span>
              <input
                aria-label="Cari pesanan"
                placeholder="No. pesanan, tiket, atau nama…"
                value={q}
                onChange={(e) => setQ(e.target.value)}
              />
            </label>

            <select
              aria-label="Filter channel pesanan"
              value={channel}
              onChange={(e) => {
                setFetching(true)
                setChannel(e.target.value as '' | 'web' | 'walkin')
                setPage(1)
              }}
            >
              <option value="">Semua channel</option>
              <option value="web">Web / HP Pelanggan</option>
              <option value="walkin">Walk-in Kasir</option>
            </select>

            <select
              aria-label="Filter metode pembayaran"
              value={paymentMethod}
              onChange={(e) => {
                setFetching(true)
                setPaymentMethod(e.target.value)
                setPage(1)
              }}
            >
              <option value="">Semua metode bayar</option>
              <option value="cash">Tunai (Cash)</option>
              <option value="qris">QRIS Kasir</option>
              <option value="edc">EDC / Debit</option>
              <option value="midtrans">Online (Midtrans)</option>
            </select>

            <select
              aria-label="Filter status pembayaran"
              value={paymentStatus}
              onChange={(e) => {
                setFetching(true)
                setPaymentStatus(e.target.value)
                setPage(1)
              }}
            >
              <option value="">Semua status bayar</option>
              <option value="BERHASIL">Lunas (Berhasil)</option>
              <option value="MENUNGGU">Menunggu Bayar</option>
              <option value="GAGAL">Gagal</option>
            </select>

            <select
              aria-label="Filter status pesanan"
              value={orderStatus}
              onChange={(e) => {
                setFetching(true)
                setOrderStatus(e.target.value)
                setPage(1)
              }}
            >
              <option value="">Semua status pesanan</option>
              <option value="MENUNGGU_PEMBAYARAN">Menunggu pembayaran</option>
              <option value="PESANAN_DITERIMA">Pesanan diterima</option>
              <option value="SEDANG_DIBUAT">Sedang dibuat</option>
              <option value="SIAP_DIAMBIL">Siap diambil</option>
              <option value="SELESAI">Selesai</option>
              <option value="DIBATALKAN">Dibatalkan</option>
            </select>

            {hasActiveFilter && (
              <button type="button" className="admin-button quiet" onClick={resetAllFilters}>
                Reset filter
              </button>
            )}

            <button
              type="button"
              className="admin-button primary"
              disabled={orders.length === 0}
              onClick={exportCsv}
            >
              ↓ Export CSV
            </button>
          </div>
        </div>
      </section>

      {/* Payment Breakdown & Top Products */}
      {computedSummary.paid_orders > 0 && (
        <div className="admin-analytics-grid">
          <section className="admin-panel admin-breakdown-card">
            <div className="admin-panel-head compact">
              <div>
                <h2>Rincian Metode Bayar</h2>
                <p>Rekap pembayaran lunas sesuai filter aktif.</p>
              </div>
            </div>
            <div className="admin-breakdown-list">
              {computedSummary.payment_breakdown.map((entry) => {
                const pct =
                  computedSummary.total_revenue > 0
                    ? Math.round((entry.total / computedSummary.total_revenue) * 100)
                    : 0
                return (
                  <div className="admin-breakdown-item" key={entry.method}>
                    <div className="admin-breakdown-top">
                      <strong>{paymentMethodLabels[entry.method] ?? entry.method.toUpperCase()}</strong>
                      <span>
                        {entry.count} transaksi · <b>{currency(entry.total)}</b> ({pct}%)
                      </span>
                    </div>
                    <div className="admin-breakdown-bar">
                      <span style={{ width: `${Math.max(4, pct)}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          <section className="admin-panel admin-breakdown-card">
            <div className="admin-panel-head compact">
              <div>
                <h2>Menu Terlaris</h2>
                <p>Produk/paket paling banyak terjual (transaksi lunas).</p>
              </div>
            </div>
            <div className="admin-top-products">
              {computedSummary.top_products.length > 0 ? (
                computedSummary.top_products.map((prod, idx) => (
                  <div className="admin-top-product-row" key={`${prod.name}-${idx}`}>
                    <span className="admin-rank-num">#{idx + 1}</span>
                    <div className="admin-top-product-name">
                      <strong>{prod.name}</strong>
                      <small>{prod.quantity}× terjual</small>
                    </div>
                    <b>{currency(prod.revenue)}</b>
                  </div>
                ))
              ) : (
                <p className="admin-subline">Belum ada item terjual.</p>
              )}
            </div>
          </section>
        </div>
      )}

      {/* Orders Table */}
      <section className="admin-panel">
        <div className="admin-panel-head">
          <div>
            <h2>Daftar Pesanan &amp; Penjualan</h2>
            <p>
              Menampilkan {orders.length} dari {computedSummary.total_orders} pesanan
              {fetching ? ' (memperbarui…)' : ''}
            </p>
          </div>
        </div>
        <div className="admin-table-wrap">
          <table className="admin-table">
            <thead>
              <tr>
                <th>KODE ANTREAN</th>
                <th>PELANGGAN</th>
                <th>WAKTU</th>
                <th>RINCIAN ITEM</th>
                <th>PEMBAYARAN</th>
                <th>STATUS PESANAN</th>
                <th className="align-right">TOTAL</th>
              </tr>
            </thead>
            <tbody>
              {paginatedOrders.map((o) => (
                <tr
                  key={o.id}
                  style={{ cursor: 'pointer' }}
                  onClick={() => onSelectOrder(o)}
                  title="Klik untuk rincian pesanan"
                >
                  <td>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' }}>
                      {o.daily_ticket_number && (
                        <span className="admin-ticket-pill">{o.daily_ticket_number}</span>
                      )}
                      <strong>{o.order_number}</strong>
                    </div>
                    <small className="admin-subline">
                      {o.user_id ? 'Walk-in Kasir' : 'Web Pelanggan'}
                    </small>
                  </td>
                  <td>
                    <strong>{o.customer_name}</strong>
                    {o.customer_phone && <small className="admin-subline">{o.customer_phone}</small>}
                  </td>
                  <td>{dateTime(o.created_at)}</td>
                  <td>
                    <div className="bundle-component-tags">
                      {o.items?.map((item) => (
                        <span key={item.id} className="bundle-tag">
                          {item.quantity}× {item.product_name_snapshot}
                        </span>
                      ))}
                    </div>
                  </td>
                  <td>
                    <span
                      className={`admin-status ${
                        o.payment_status === 'BERHASIL'
                          ? 'good'
                          : o.payment_status === 'GAGAL'
                            ? 'bad'
                            : 'warning'
                      }`}
                    >
                      {o.payment_method.toUpperCase()} · {o.payment_status}
                    </span>
                  </td>
                  <td>
                    <span
                      className={`admin-status ${
                        o.order_status === 'SELESAI'
                          ? 'good'
                          : o.order_status === 'SIAP_DIAMBIL'
                            ? 'warning'
                            : o.order_status === 'DIBATALKAN'
                              ? 'bad'
                              : 'neutral'
                      }`}
                    >
                      {statusNames[o.order_status] ?? o.order_status}
                    </span>
                  </td>
                  <td className="align-right">
                    <strong>{currency(o.total)}</strong>
                  </td>
                </tr>
              ))}
              {!orders.length && (
                <tr>
                  <td colSpan={7} className="admin-empty-cell">
                    Tidak ada data pesanan yang cocok dengan filter ini.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <AdminPagination
          currentPage={page}
          totalItems={orders.length}
          pageSize={pageSize}
          onPageChange={setPage}
          onPageSizeChange={setPageSize}
        />
      </section>
    </div>
  )
}
