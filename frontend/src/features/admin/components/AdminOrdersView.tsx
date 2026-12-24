import { useEffect, useMemo, useState } from 'react'
import {
  getAdminOrders,
  type AdminOrderSummary,
  type AdminOrdersFilter,
  type StaffOrder,
} from '../../../api'
import { AdminPagination } from './AdminPagination'
import '../../../styles/admin-sales.css'

type DatePreset = 'all' | 'today' | 'yesterday' | '7d' | 'month' | 'custom'
type SalesTab = 'transactions' | 'analytics'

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

const paymentMethodShortLabels: Record<string, string> = {
  cash: 'Tunai',
  qris: 'QRIS Kasir',
  edc: 'EDC / Debit',
  midtrans: 'Online',
  va: 'Transfer VA',
}

const paymentStatusReadable: Record<string, string> = {
  BERHASIL: 'Lunas',
  MENUNGGU: 'Menunggu Bayar',
  GAGAL: 'Gagal',
}

function localDateISO(date: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date)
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
  const [activeTab, setActiveTab] = useState<SalesTab>('transactions')
  const [showAdvanced, setShowAdvanced] = useState(false)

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
        new Date(o.created_at).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta' }),
        o.user_id ? 'Walk-in Kasir' : 'Web / QR Pelanggan',
        o.customer_name,
        o.customer_phone || '-',
        paymentMethodShortLabels[o.payment_method] ?? o.payment_method.toUpperCase(),
        paymentStatusReadable[o.payment_status] ?? o.payment_status,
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

  const advancedCount = [channel, paymentMethod, orderStatus].filter(Boolean).length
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

  const periodCaption = useMemo(() => {
    if (preset === 'today') return 'Hari Ini'
    if (preset === 'yesterday') return 'Kemarin'
    if (preset === '7d') return '7 Hari Terakhir'
    if (preset === 'month') return 'Bulan Ini'
    if (dateFrom || dateTo) return `${dateFrom || 'Awal'} s/d ${dateTo || 'Sekarang'}`
    return 'Semua Waktu'
  }, [preset, dateFrom, dateTo])

  return (
    <div className="sales-page">
      {/* 1. Balanced KPI Summary Row */}
      <div className="sales-kpi-grid">
        <article className="sales-kpi-card hero">
          <div className="sales-kpi-head">
            <span>Total Omzet Lunas</span>
            <em className="sales-period-pill">{periodCaption}</em>
          </div>
          <strong>{currency(computedSummary.total_revenue)}</strong>
          <small>
            Dari <b>{computedSummary.paid_orders}</b> transaksi lunas ·{' '}
            <b>{computedSummary.total_items_sold}</b> item terjual
          </small>
        </article>

        <article className="sales-kpi-card">
          <span className="sales-kpi-label">Rata-rata / Transaksi</span>
          <strong>{currency(computedSummary.avg_order_value)}</strong>
          <small>Belanja rata-rata per order lunas</small>
        </article>

        <article className="sales-kpi-card">
          <span className="sales-kpi-label">Total Diskon Diberikan</span>
          <strong>{currency(computedSummary.total_discount)}</strong>
          <small>Kode promo &amp; penukaran poin</small>
        </article>

        <article className="sales-kpi-card">
          <span className="sales-kpi-label">Total Pesanan Masuk</span>
          <strong>{computedSummary.total_orders}</strong>
          <small>
            {computedSummary.cancelled_orders > 0
              ? `${computedSummary.cancelled_orders} pesanan dibatalkan`
              : 'Belum ada pesanan dibatalkan'}
          </small>
        </article>
      </div>

      {/* 2. Clean Filter Bar */}
      <section className="sales-panel sales-filter-panel">
        <div className="sales-filter-top">
          <div className="sales-presets">
            <span className="sales-filter-label">Periode</span>
            <div className="sales-preset-group" role="group" aria-label="Pilih periode penjualan">
              {[
                { id: 'all' as const, label: 'Semua' },
                { id: 'today' as const, label: 'Hari Ini' },
                { id: 'yesterday' as const, label: 'Kemarin' },
                { id: '7d' as const, label: '7 Hari' },
                { id: 'month' as const, label: 'Bulan Ini' },
              ].map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={preset === item.id ? 'active' : ''}
                  onClick={() => applyPreset(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="sales-date-range">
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
            <span>s/d</span>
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

        <div className="sales-filter-controls">
          <label className="sales-search">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8" />
              <line x1="21" y1="21" x2="16.65" y2="16.65" />
            </svg>
            <input
              aria-label="Cari pesanan"
              placeholder="Cari kode pesanan, nomor antrean, atau nama pelanggan…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            {q && (
              <button
                type="button"
                className="sales-search-clear"
                aria-label="Hapus pencarian"
                onClick={() => setQ('')}
              >
                ×
              </button>
            )}
          </label>

          <select
            className="sales-select"
            aria-label="Filter status pembayaran"
            value={paymentStatus}
            onChange={(e) => {
              setFetching(true)
              setPaymentStatus(e.target.value)
              setPage(1)
            }}
          >
            <option value="">Status Bayar: Semua</option>
            <option value="BERHASIL">Sudah Lunas</option>
            <option value="MENUNGGU">Menunggu Bayar</option>
            <option value="GAGAL">Gagal</option>
          </select>

          <button
            type="button"
            className={`sales-btn outline ${showAdvanced || advancedCount > 0 ? 'highlighted' : ''}`}
            onClick={() => setShowAdvanced((prev) => !prev)}
          >
            <span>Filter Lanjutan{advancedCount > 0 ? ` (${advancedCount})` : ''}</span>
          </button>

          {hasActiveFilter && (
            <button type="button" className="sales-btn ghost" onClick={resetAllFilters}>
              Reset
            </button>
          )}

          <button
            type="button"
            className="sales-btn primary"
            disabled={orders.length === 0}
            onClick={exportCsv}
          >
            ↓ Export CSV
          </button>
        </div>

        {showAdvanced && (
          <div className="sales-advanced-row">
            <label>
              <span>Channel Pemesanan</span>
              <select
                value={channel}
                onChange={(e) => {
                  setFetching(true)
                  setChannel(e.target.value as '' | 'web' | 'walkin')
                  setPage(1)
                }}
              >
                <option value="">Semua Channel</option>
                <option value="web">Web / HP Pelanggan</option>
                <option value="walkin">Walk-in Kasir</option>
              </select>
            </label>

            <label>
              <span>Metode Pembayaran</span>
              <select
                value={paymentMethod}
                onChange={(e) => {
                  setFetching(true)
                  setPaymentMethod(e.target.value)
                  setPage(1)
                }}
              >
                <option value="">Semua Metode</option>
                <option value="cash">Tunai (Cash)</option>
                <option value="qris">QRIS Kasir</option>
                <option value="edc">EDC / Debit</option>
                <option value="midtrans">Online (Midtrans)</option>
              </select>
            </label>

            <label>
              <span>Status Pesanan</span>
              <select
                value={orderStatus}
                onChange={(e) => {
                  setFetching(true)
                  setOrderStatus(e.target.value)
                  setPage(1)
                }}
              >
                <option value="">Semua Status Pesanan</option>
                <option value="MENUNGGU_PEMBAYARAN">Menunggu pembayaran</option>
                <option value="PESANAN_DITERIMA">Pesanan diterima</option>
                <option value="SEDANG_DIBUAT">Sedang dibuat</option>
                <option value="SIAP_DIAMBIL">Siap diambil</option>
                <option value="SELESAI">Selesai</option>
                <option value="DIBATALKAN">Dibatalkan</option>
              </select>
            </label>
          </div>
        )}
      </section>

      {/* 3. Clear View Tabs: Daftar Transaksi vs Rekap & Menu Terlaris */}
      <div className="sales-view-bar">
        <div className="sales-tabs" role="tablist">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'transactions'}
            className={activeTab === 'transactions' ? 'active' : ''}
            onClick={() => setActiveTab('transactions')}
          >
            Daftar Transaksi
            <span className="sales-tab-count">{orders.length}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'analytics'}
            className={activeTab === 'analytics' ? 'active' : ''}
            onClick={() => setActiveTab('analytics')}
          >
            Rekap Metode &amp; Menu Terlaris
          </button>
        </div>
        <span className="sales-meta-hint">
          {fetching
            ? 'Memperbarui data…'
            : `Menampilkan ${orders.length} dari ${computedSummary.total_orders} pesanan · Klik baris untuk detail`}
        </span>
      </div>

      {/* Tab Content */}
      {activeTab === 'transactions' ? (
        <section className="sales-panel">
          <div className="sales-table-wrap">
            <table className="sales-table">
              <thead>
                <tr>
                  <th>KODE &amp; CHANNEL</th>
                  <th>PELANGGAN</th>
                  <th>WAKTU</th>
                  <th>ITEM PESANAN</th>
                  <th>PEMBAYARAN</th>
                  <th>STATUS</th>
                  <th className="align-right">TOTAL</th>
                </tr>
              </thead>
              <tbody>
                {paginatedOrders.map((o) => {
                  const items = o.items ?? []
                  const previewItems = items.slice(0, 2)
                  const remainingCount = Math.max(0, items.length - 2)
                  const methodLabel =
                    paymentMethodShortLabels[o.payment_method] ?? o.payment_method.toUpperCase()
                  const payLabel = paymentStatusReadable[o.payment_status] ?? o.payment_status

                  return (
                    <tr
                      key={o.id}
                      className="sales-table-row"
                      onClick={() => onSelectOrder(o)}
                    >
                      <td>
                        <div className="sales-code-cell">
                          {o.daily_ticket_number && (
                            <span className="sales-ticket-pill">{o.daily_ticket_number}</span>
                          )}
                          <strong>{o.order_number}</strong>
                        </div>
                        <span className={`sales-channel-pill ${o.user_id ? 'walkin' : 'web'}`}>
                          {o.user_id ? 'Walk-in' : 'Web / QR'}
                        </span>
                      </td>
                      <td>
                        <strong>{o.customer_name}</strong>
                        {o.customer_phone && (
                          <small className="sales-subtext">{o.customer_phone}</small>
                        )}
                      </td>
                      <td className="sales-nowrap">{dateTime(o.created_at)}</td>
                      <td>
                        <div className="sales-items-preview">
                          {previewItems.map((item) => (
                            <span key={item.id} className="sales-item-chip">
                              {item.quantity}× {item.product_name_snapshot}
                            </span>
                          ))}
                          {remainingCount > 0 && (
                            <span className="sales-item-more">+{remainingCount} lainnya</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span
                          className={`sales-badge ${
                            o.payment_status === 'BERHASIL'
                              ? 'good'
                              : o.payment_status === 'GAGAL'
                                ? 'bad'
                                : 'warning'
                          }`}
                        >
                          {methodLabel} · {payLabel}
                        </span>
                      </td>
                      <td>
                        <span
                          className={`sales-badge ${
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
                      <td className="align-right sales-nowrap">
                        <strong className="sales-total-cell">{currency(o.total)}</strong>
                      </td>
                    </tr>
                  )
                })}
                {!orders.length && (
                  <tr>
                    <td colSpan={7} className="sales-empty-cell">
                      Tidak ada transaksi yang cocok dengan filter yang dipilih.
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
      ) : (
        <div className="sales-analytics-grid">
          <section className="sales-panel sales-card-pad">
            <div className="sales-card-head">
              <div>
                <h2>Rincian per Metode Pembayaran</h2>
                <p>Akumulasi transaksi lunas untuk periode {periodCaption.toLowerCase()}.</p>
              </div>
              <b className="sales-card-total">{currency(computedSummary.total_revenue)}</b>
            </div>
            {computedSummary.payment_breakdown.length > 0 ? (
              <div className="sales-breakdown-list">
                {computedSummary.payment_breakdown.map((entry) => {
                  const pct =
                    computedSummary.total_revenue > 0
                      ? Math.round((entry.total / computedSummary.total_revenue) * 100)
                      : 0
                  return (
                    <div className="sales-breakdown-item" key={entry.method}>
                      <div className="sales-breakdown-top">
                        <div>
                          <strong>
                            {paymentMethodShortLabels[entry.method] ?? entry.method.toUpperCase()}
                          </strong>
                          <small>{entry.count} transaksi</small>
                        </div>
                        <div className="sales-breakdown-val">
                          <b>{currency(entry.total)}</b>
                          <small>{pct}%</small>
                        </div>
                      </div>
                      <div className="sales-breakdown-bar">
                        <span style={{ width: `${Math.max(4, pct)}%` }} />
                      </div>
                    </div>
                  )
                })}
              </div>
            ) : (
              <div className="sales-empty-box">Belum ada pembayaran lunas pada periode ini.</div>
            )}
          </section>

          <section className="sales-panel sales-card-pad">
            <div className="sales-card-head">
              <div>
                <h2>10 Menu Terlaris</h2>
                <p>Berdasarkan jumlah cup/porsi terjual (transaksi lunas).</p>
              </div>
              <b className="sales-card-total">{computedSummary.total_items_sold} item</b>
            </div>
            {computedSummary.top_products.length > 0 ? (
              <div className="sales-top-products">
                {computedSummary.top_products.map((prod, idx) => (
                  <div className="sales-top-row" key={`${prod.name}-${idx}`}>
                    <span className={`sales-rank ${idx < 3 ? 'top' : ''}`}>#{idx + 1}</span>
                    <div className="sales-top-name">
                      <strong>{prod.name}</strong>
                      <small>{prod.quantity}× terjual</small>
                    </div>
                    <b className="sales-top-rev">{currency(prod.revenue)}</b>
                  </div>
                ))}
              </div>
            ) : (
              <div className="sales-empty-box">Belum ada menu terjual pada periode ini.</div>
            )}
          </section>
        </div>
      )}
    </div>
  )
}
