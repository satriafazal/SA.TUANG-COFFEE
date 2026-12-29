import { useState } from 'react'
import { syncPaymentStatus } from '../../../api'
import type { CustomerOrderRecord } from '../../../types'
import { orderStatusLabels } from '../../../utils/constants'
import { orderDateFormatter, rupiah } from '../../../utils/formatters'
import { groupOrderItemsByCategory, parseInstructionLines } from '../../../utils/orderGroups'
import type { Screen } from '../components/CustomerHeader'

interface SavedOrdersPageProps {
  isMember: boolean
  sessionMode: 'guest' | 'member'
  deviceToken?: string
  currentOrders: CustomerOrderRecord[]
  ordersError?: string
  notice?: string
  copyOrderNumber: (num: string) => void
  refreshOrders: () => void
  isRefreshing?: boolean
  moveTo: (screen: Screen) => void
  onCompleteOrder?: (orderNumber: string) => Promise<void> | void
  completingOrderNumber?: string | null
  onCancelOrder?: (orderNumber: string) => Promise<boolean> | void
  cancellingOrderNumber?: string | null
  onResetGuestSession?: () => void
  onPaySnap?: (snapToken: string, snapRedirectUrl?: string | null) => void
}

export function SavedOrdersPage({
  isMember,
  sessionMode: _sessionMode,
  deviceToken,
  currentOrders,
  ordersError,
  notice,
  copyOrderNumber,
  refreshOrders,
  isRefreshing,
  moveTo,
  onCompleteOrder,
  completingOrderNumber,
  onCancelOrder,
  cancellingOrderNumber,
  onResetGuestSession,
  onPaySnap,
}: SavedOrdersPageProps) {
  const [syncingOrderNumber, setSyncingOrderNumber] = useState<string | null>(null)
  const [copiedOrderNumber, setCopiedOrderNumber] = useState<string | null>(null)
  const [cancelConfirmOrder, setCancelConfirmOrder] = useState<CustomerOrderRecord | null>(null)

  async function handleConfirmCancel() {
    if (!cancelConfirmOrder || !onCancelOrder) return
    await onCancelOrder(cancelConfirmOrder.order_number)
    setCancelConfirmOrder(null)
  }

  function handleCopyCode(orderNumber: string) {
    copyOrderNumber(orderNumber)
    setCopiedOrderNumber(orderNumber)
    window.setTimeout(() => {
      setCopiedOrderNumber((prev) => (prev === orderNumber ? null : prev))
    }, 2000)
  }

  async function handleRefreshSingle(order: CustomerOrderRecord) {
    const canSyncMidtrans =
      (order.payment_method === 'midtrans' || Boolean(order.snap_token)) &&
      (order.payment_status === 'MENUNGGU' ||
        (order.order_status === 'DIBATALKAN' && order.payment_status === 'GAGAL'))
    if (canSyncMidtrans) {
      setSyncingOrderNumber(order.order_number)
      try {
        await syncPaymentStatus(order.order_number, deviceToken, order.customer_name)
      } catch {
        // fallback ke pembaruan daftar pesanan di bawah
      } finally {
        setSyncingOrderNumber(null)
      }
    }
    refreshOrders()
  }
  return (
    <section
      className={`orders-page ${isMember ? 'member-orders-page' : 'guest-orders-page'}`}
    >
      <div className="orders-heading">
        <div>
          <span className="eyebrow">
            {isMember ? 'AREA MEMBER' : 'AREA GUEST'} · PESANAN TERSIMPAN
          </span>
          <h1>{isMember ? 'Pesanan Member.' : 'Pesanan saya.'}</h1>
          <p>
            {isMember
              ? 'Riwayat pesanan yang tertaut ke akun Member ini di server pusat.'
              : 'Pesananmu otomatis tersimpan di server pusat dan terhubung ke perangkat ini.'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: '0.5rem', alignItems: 'center' }}>
          {!isMember && onResetGuestSession && currentOrders.length > 0 && (
            <button
              type="button"
              className="button button-ghost"
              onClick={() => {
                if (window.confirm('Mulai sesi tamu baru? Nomor antrean hari ini akan direset dari perangkat ini.')) {
                  onResetGuestSession()
                }
              }}
              title="Reset sesi perangkat dan bersihkan tampilan antrean"
            >
              Sesi Baru
            </button>
          )}
          <button
            type="button"
            className="button button-outline"
            onClick={() => refreshOrders()}
            disabled={isRefreshing}
          >
            {isRefreshing ? 'Memuat…' : '↻ Perbarui'}
          </button>
          <button
            className="button button-accent"
            onClick={() => moveTo('order-menu')}
          >
            Pesan lagi <span>↗</span>
          </button>
        </div>
      </div>

      {ordersError && (
        <div className="notice error" role="alert" style={{ marginBottom: '16px', minHeight: 'auto', padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px', flexWrap: 'wrap' }}>
          <span>{ordersError}</span>
          <button
            type="button"
            className="button button-outline"
            style={{ minHeight: '34px', padding: '0 12px', fontSize: '12px' }}
            onClick={() => refreshOrders()}
            disabled={isRefreshing}
          >
            Coba Lagi
          </button>
        </div>
      )}

      {notice && (
        <div className="notice" role="status" style={{ marginBottom: '16px', minHeight: 'auto', padding: '12px 16px', color: 'var(--ink)', background: '#f6ede0', borderColor: 'var(--ink)' }}>
          {notice}
        </div>
      )}

      {currentOrders.length ? (
        <div className="orders-list">
          {currentOrders.map((order) => {
            const prepGroups = groupOrderItemsByCategory(order.items)
            const isReadyForPickup = order.order_status === 'SIAP_DIAMBIL'
            const isCompleted = order.order_status === 'SELESAI'

            return (
              <article
                className="saved-order-card"
                key={order.order_number}
              >
                <div className="saved-order-top">
                  <div>
                    <div className="order-ticket-row">
                      <span className="eyebrow" style={{ margin: 0 }}>NO. ANTREAN</span>
                      {order.daily_ticket_number && (
                        <span className="order-ticket-badge">
                          <span className="ticket-label">ANTRIAN</span>
                          <span className="ticket-num">{order.daily_ticket_number}</span>
                        </span>
                      )}
                    </div>
                    <strong className="saved-order-number">
                      {order.order_number}
                    </strong>
                    <small>
                      {orderDateFormatter.format(
                        Date.parse(order.created_at),
                      )}
                    </small>
                  </div>
                  <span
                    className={`status-pill ${
                      order.order_status === 'SELESAI'
                        ? 'success'
                        : order.order_status === 'SIAP_DIAMBIL'
                        ? 'ready'
                        : order.order_status === 'DIBATALKAN'
                        ? 'danger'
                        : ''
                    }`}
                  >
                    {orderStatusLabels[order.order_status] ?? order.order_status}
                  </span>
                </div>

                {/* Status berdasarkan kategori persiapan item */}
                <div className="saved-order-prep-groups">
                  {prepGroups.map((group) => (
                    <div className="customer-prep-group" key={group.itemType}>
                      <div className="customer-prep-head">
                        <div className="customer-prep-title">
                          <div className="customer-prep-icon-box" aria-hidden="true">
                            {group.itemType === 'food' ? (
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M18 8v6a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8" />
                                <path d="M4 8h16" />
                                <path d="M12 4v4" />
                                <path d="M8 4h8" />
                              </svg>
                            ) : (
                              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M18 8h1a4 4 0 0 1 0 8h-1" />
                                <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" />
                                <line x1="6" y1="1" x2="6" y2="4" />
                                <line x1="10" y1="1" x2="10" y2="4" />
                                <line x1="14" y1="1" x2="14" y2="4" />
                              </svg>
                            )}
                          </div>
                          <div>
                            <strong>{group.label}</strong>
                            <small>
                              {group.items.length} item{order.order_status !== 'DIBATALKAN' ? ` · ${group.readyCount}/${group.totalCount} siap` : ''}
                            </small>
                          </div>
                        </div>
                        {order.order_status !== 'DIBATALKAN' && (
                          <span
                            className={`customer-prep-status-pill ${
                              group.status === 'SIAP'
                                ? 'ready'
                                : group.status === 'DIPROSES'
                                ? 'processing'
                                : 'waiting'
                            }`}
                          >
                            <span className="prep-dot" />
                            {group.status === 'SIAP'
                              ? 'Siap'
                              : group.status === 'DIPROSES'
                              ? 'Sedang dibuat'
                              : 'Menunggu'}
                          </span>
                        )}
                      </div>

                      <div className="customer-prep-items">
                        {group.items.map((item, itemIdx) => (
                          <div className="customer-prep-item" key={item.id ?? itemIdx}>
                            <div className="prep-item-main">
                              <span className="prep-item-qty">{item.quantity}×</span>
                              <div className="prep-item-name-box">
                                <span className="prep-item-name">{item.name}</span>
                                {item.special_instructions && (
                                  <div className="prep-item-note">
                                    <span>Catatan:</span>
                                    {parseInstructionLines(item.special_instructions).map((line, i) => (
                                      <span key={i}>{line}</span>
                                    ))}
                                  </div>
                                )}
                              </div>
                            </div>
                            <div className="prep-item-meta">
                              {item.line_total !== undefined && (
                                <span className="prep-item-price">
                                  {rupiah(Number(item.line_total))}
                                </span>
                              )}
                              {order.order_status !== 'DIBATALKAN' && (
                                <span
                                  className={`prep-item-chip ${
                                    item.preparation_status === 'SIAP'
                                      ? 'ready'
                                      : item.preparation_status === 'DIPROSES'
                                      ? 'processing'
                                      : 'waiting'
                                  }`}
                                >
                                  {item.preparation_status === 'SIAP'
                                    ? 'Siap'
                                    : item.preparation_status === 'DIPROSES'
                                    ? 'Diproses'
                                    : 'Menunggu'}
                                </span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Banner / Button siap diambil */}
                {isReadyForPickup && (
                  <div className="customer-pickup-callout">
                    <div className="pickup-callout-top">
                      <span className="pickup-eyebrow">STATUS · SIAP DIAMBIL</span>
                    </div>
                    <div className="pickup-callout-copy">
                      <div className="pickup-callout-icon-box" aria-hidden="true">
                        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                          <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                        </svg>
                      </div>
                      <div>
                        <strong>Semua pesanan sudah siap diambil!</strong>
                        <p>Silakan menuju meja penyerahan / bar untuk mengambil pesananmu.</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      className="button button-pickup-complete"
                      disabled={completingOrderNumber === order.order_number}
                      onClick={() => onCompleteOrder?.(order.order_number)}
                    >
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                      {completingOrderNumber === order.order_number
                        ? 'Menyelesaikan…'
                        : 'Pesanan Selesai / Sudah Diambil'}
                    </button>
                  </div>
                )}

                {/* Banner pesanan selesai */}
                {isCompleted && (
                  <div className="customer-order-finished-banner">
                    <div className="finished-icon-box" aria-hidden="true">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    </div>
                    <div>
                      <strong>Pesanan Selesai</strong>
                      <p>Pesanan telah diserahkan dan selesai. Terima kasih telah berkunjung ke SA.TUANG COFFEE!</p>
                    </div>
                  </div>
                )}

                {/* Banner pembayaran tunai belum dikonfirmasi */}
                {order.order_status === 'MENUNGGU_PEMBAYARAN' && order.payment_method === 'cash' && (
                  <div
                    style={{
                      background: '#f7f5ef',
                      border: '1px solid #d7d1c5',
                      borderRadius: '8px',
                      padding: '10px 14px',
                      marginTop: '12px',
                      fontSize: '12px',
                    }}
                  >
                    <strong style={{ color: '#2b2824', display: 'block' }}>Menunggu Pembayaran Tunai di Kasir</strong>
                    <span style={{ color: '#5c5850' }}>
                      Tunjukkan kode antrean ke kasir untuk membayar.
                      {order.expires_at ? ` Batas bayar: ${orderDateFormatter.format(Date.parse(order.expires_at))} WIB.` : ''}
                    </span>
                  </div>
                )}

                {/* Banner pesanan dibatalkan */}
                {order.order_status === 'DIBATALKAN' && (() => {
                  const isCustomerCancelled = order.cancellation_type === 'customer'
                  const isExpired = order.cancellation_type === 'expired'
                  const cancelTitle = isCustomerCancelled
                    ? 'Pesanan Dibatalkan oleh Anda'
                    : isExpired
                    ? 'Batas Waktu Pembayaran Habis'
                    : 'Pesanan Dibatalkan'
                  const cancelMessage = isCustomerCancelled
                    ? 'Anda membatalkan pesanan ini sebelum pembayaran dilakukan. Poin yang terpakai (jika ada) dikembalikan otomatis.'
                    : isExpired
                    ? 'Pesanan dibatalkan otomatis karena melewati batas waktu pembayaran. Poin yang terpakai (jika ada) dikembalikan otomatis.'
                    : 'Pesanan tidak dilanjutkan atau dibatalkan oleh sistem. Poin yang terpakai (jika ada) dikembalikan otomatis.'

                  return (
                    <div
                      style={{
                        background: '#fef2f2',
                        border: '1px solid #fecaca',
                        borderRadius: '8px',
                        padding: '10px 14px',
                        marginTop: '12px',
                        fontSize: '12px',
                        color: '#991b1b',
                      }}
                    >
                      <strong>{cancelTitle}</strong>
                      <span style={{ display: 'block', color: '#7f1d1d' }}>
                        {cancelMessage}
                      </span>
                    </div>
                  )
                })()}

                {/* Banner pembayaran online belum selesai */}
                {order.order_status !== 'DIBATALKAN' && order.payment_status === 'MENUNGGU' && (order.payment_method === 'midtrans' || Boolean(order.snap_token)) && (
                  <div
                    style={{
                      background: '#fff8ea',
                      border: '1px solid #fedc9d',
                      borderRadius: '8px',
                      padding: '12px 14px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                      marginTop: '12px',
                      fontSize: '12px',
                      flexWrap: 'wrap',
                    }}
                  >
                    <div>
                      <strong style={{ color: '#8a4b08', display: 'block' }}>Menunggu Pembayaran Online</strong>
                      <span style={{ color: '#666' }}>
                        Buka halaman pembayaran untuk bayar via QRIS atau Virtual Account.
                        {order.expires_at ? ` Batas bayar: ${orderDateFormatter.format(Date.parse(order.expires_at))} WIB.` : ''}
                      </span>
                    </div>
                    {order.snap_token && onPaySnap && (
                      <button
                        type="button"
                        className="button button-accent"
                        style={{ minHeight: '32px', padding: '0 12px', fontSize: '11px', whiteSpace: 'nowrap' }}
                        onClick={() => onPaySnap(order.snap_token!, order.snap_redirect_url)}
                      >
                        Bayar Online Sekarang ↗
                      </button>
                    )}
                  </div>
                )}

                <div className="saved-order-total">
                  <span>
                    {order.order_status === 'DIBATALKAN'
                      ? 'Total Pesanan'
                      : order.payment_status === 'BERHASIL'
                      ? 'Total · Lunas'
                      : order.payment_status === 'MENUNGGU'
                      ? 'Total · Menunggu pembayaran'
                      : 'Total Pesanan'}
                  </span>
                  <strong>{rupiah(order.total)}</strong>
                </div>

                <div className="saved-order-actions">
                  {order.order_status === 'MENUNGGU_PEMBAYARAN' &&
                    order.payment_status === 'MENUNGGU' &&
                    onCancelOrder && (
                      <button
                        type="button"
                        className="button button-cancel-order"
                        disabled={cancellingOrderNumber === order.order_number}
                        onClick={() => setCancelConfirmOrder(order)}
                      >
                        {cancellingOrderNumber === order.order_number
                          ? 'Membatalkan…'
                          : 'Batalkan Pesanan'}
                      </button>
                    )}
                  {order.order_status === 'MENUNGGU_PEMBAYARAN' &&
                    order.payment_status === 'MENUNGGU' &&
                    order.snap_token &&
                    onPaySnap && (
                    <button
                      type="button"
                      className="button button-accent"
                      onClick={() => onPaySnap(order.snap_token!, order.snap_redirect_url)}
                    >
                      Bayar Online ↗
                    </button>
                  )}
                  <button
                    className="button button-outline"
                    onClick={() => handleCopyCode(order.order_number)}
                  >
                    {copiedOrderNumber === order.order_number ? '✓ Tersalin' : 'Salin kode'}
                  </button>
                  <button
                    className="button button-dark"
                    disabled={isRefreshing || syncingOrderNumber === order.order_number}
                    onClick={() => void handleRefreshSingle(order)}
                  >
                    {isRefreshing || syncingOrderNumber === order.order_number ? 'Memperbarui…' : 'Perbarui status'}
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      ) : (
        <div className="empty-orders">
          <div className="empty-orders-icon" aria-hidden="true">
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 8h1a4 4 0 0 1 0 8h-1" />
              <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" />
              <line x1="6" y1="1" x2="6" y2="4" />
              <line x1="10" y1="1" x2="10" y2="4" />
              <line x1="14" y1="1" x2="14" y2="4" />
            </svg>
          </div>
          <h2>Belum ada pesanan tersimpan</h2>
          <p>
            Setelah kamu membuat pesanan, nomor tiket antrean dan statusnya akan
            muncul di sini.
          </p>
          <button
            className="button button-accent"
            onClick={() => moveTo('order-menu')}
          >
            Mulai pesan <span>↗</span>
          </button>
        </div>
      )}

      <div className="orders-lookup-help">
        <div className="lookup-help-text">
          <strong>Pesanan dibuat di HP lain atau tidak muncul?</strong>
          <p>
            Kamu bisa mencari status pesanan menggunakan kode antrean atau memulihkannya dengan nomor HP.
          </p>
        </div>
        <button
          type="button"
          className="button button-outline"
          onClick={() => moveTo('tracking')}
        >
          Lacak Kode / Pulihkan <span>↗</span>
        </button>
      </div>

      {cancelConfirmOrder && (
        <div
          className="stock-alert-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cancel-order-dialog-title"
          onClick={() => {
            if (!cancellingOrderNumber) {
              setCancelConfirmOrder(null)
            }
          }}
        >
          <div className="stock-alert-modal" onClick={(e) => e.stopPropagation()}>
            <span className="stock-alert-badge">KONFIRMASI PEMBATALAN</span>
            <h3 id="cancel-order-dialog-title">
              Batalkan pesanan {cancelConfirmOrder.daily_ticket_number || cancelConfirmOrder.order_number}?
            </h3>
            <p>
              Pesanan <strong>{cancelConfirmOrder.order_number}</strong> senilai{' '}
              <strong>{rupiah(cancelConfirmOrder.total)}</strong> akan dibatalkan dan tidak dapat
              dilanjutkan.
              {cancelConfirmOrder.points_redeemed && cancelConfirmOrder.points_redeemed > 0
                ? ` Sebanyak ${cancelConfirmOrder.points_redeemed} poin member yang digunakan akan dikembalikan otomatis.`
                : ''}
            </p>
            <div className="stock-alert-actions">
              <button
                type="button"
                className="button button-outline"
                disabled={cancellingOrderNumber === cancelConfirmOrder.order_number}
                onClick={() => setCancelConfirmOrder(null)}
              >
                Kembali
              </button>
              <button
                type="button"
                className="button button-danger-solid"
                disabled={cancellingOrderNumber === cancelConfirmOrder.order_number}
                onClick={() => void handleConfirmCancel()}
              >
                {cancellingOrderNumber === cancelConfirmOrder.order_number
                  ? 'Membatalkan…'
                  : 'Ya, Batalkan Pesanan'}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
