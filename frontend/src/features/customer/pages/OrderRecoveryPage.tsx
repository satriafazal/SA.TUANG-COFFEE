import type { FormEvent } from 'react'
import type { RecoveredOrderSummary } from '../../../api'
import { orderStatusLabels } from '../../../utils/constants'
import { orderDateFormatter, rupiah } from '../../../utils/formatters'
import type { CustomerMode, Screen } from '../components/CustomerHeader'

interface OrderRecoveryPageProps {
  sessionMode: CustomerMode
  recoveryName: string
  setRecoveryName: (val: string) => void
  recoveryPhone: string
  setRecoveryPhone: (val: string) => void
  recoveryError: string
  recoveryBusy?: boolean
  recoveredOrders: RecoveredOrderSummary[]
  recoverOrder: (event: FormEvent<HTMLFormElement>) => void
  setLookupOrderNumber: (val: string) => void
  setLookupName: (val: string) => void
  setLookupResult: (val: null) => void
  moveTo: (screen: Screen) => void
}

export function OrderRecoveryPage({
  sessionMode,
  recoveryName,
  setRecoveryName,
  recoveryPhone,
  setRecoveryPhone,
  recoveryError,
  recoveryBusy = false,
  recoveredOrders,
  recoverOrder,
  setLookupOrderNumber,
  setLookupName,
  setLookupResult,
  moveTo,
}: OrderRecoveryPageProps) {
  return (
    <section className="recovery-page">
      <div className="flow-heading">
        <span className="eyebrow">PEMULIHAN KODE ANTREAN</span>
        <h1>
          Temukan kode
          <br />
          <em>pesananmu.</em>
        </h1>
        <p>
          Masukkan nama pemesan dan nomor HP yang dicantumkan saat checkout untuk
          menemukan kode pesananmu dalam 7 hari terakhir, termasuk dari perangkat lain.
        </p>
      </div>

      <form
        className="customer-form recovery-form"
        onSubmit={recoverOrder}
      >
        <label>
          Nama pada pesanan
          <input
            type="text"
            autoComplete="name"
            required
            maxLength={160}
            value={recoveryName}
            onChange={(event) => setRecoveryName(event.target.value)}
            placeholder="Nama yang dicantumkan saat checkout"
          />
        </label>
        <label>
          Nomor HP
          <input
            type="tel"
            inputMode="tel"
            required
            value={recoveryPhone}
            onChange={(event) => setRecoveryPhone(event.target.value)}
            placeholder="08xxxxxxxxxx"
          />
        </label>
        <p className="field-help">
          Demi keamanan, pencarian mencocokkan nama pemesan dan nomor HP di server pusat (mendukung awalan 08 atau +62).
        </p>

        {recoveryError && (
          <p className="form-error" role="alert">
            {recoveryError}
          </p>
        )}

        <button className="button button-dark full" disabled={recoveryBusy}>
          {recoveryBusy ? 'Mencari pesanan…' : 'Cari pesanan'}
        </button>

        {recoveredOrders.length > 0 && (
          <div className="recovered-orders-list" style={{ display: 'grid', gap: '10px', marginTop: '8px' }}>
            {recoveredOrders.map((order) => (
              <div className="recovered-order" key={order.order_number}>
                <span className="eyebrow">
                  {order.daily_ticket_number ? `ANTREAN ${order.daily_ticket_number} · ` : ''}KODE ANTREAN DITEMUKAN
                </span>
                <strong>{order.order_number}</strong>
                <span>
                  {order.customer_name} · {rupiah(order.total)} ·{' '}
                  {orderStatusLabels[order.order_status] ?? order.order_status}
                </span>
                <small style={{ color: '#6b655c' }}>
                  {orderDateFormatter.format(Date.parse(order.created_at))}
                </small>
                <button
                  type="button"
                  className="button button-outline"
                  onClick={() => {
                    setLookupOrderNumber(order.order_number)
                    setLookupName(order.customer_name)
                    setLookupResult(null)
                    moveTo('tracking')
                  }}
                >
                  Lacak pesanan ini
                </button>
              </div>
            ))}
          </div>
        )}

        <button
          type="button"
          className="back-link"
          onClick={() =>
            moveTo(sessionMode === 'member' ? 'orders' : 'tracking')
          }
        >
          ← Kembali ke pelacakan pesanan
        </button>
      </form>
    </section>
  )
}
