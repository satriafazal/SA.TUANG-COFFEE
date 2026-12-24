import type { LoyaltySettings } from '../../../api'
import type { CustomerProfile, CustomerOrderRecord } from '../../../types'
import type { Screen } from '../components/CustomerHeader'

interface MemberDashboardPageProps {
  currentMember: CustomerProfile
  currentOrders: CustomerOrderRecord[]
  loyaltySettings?: LoyaltySettings | null
  moveTo: (screen: Screen) => void
}

export function MemberDashboardPage({
  currentMember,
  currentOrders,
  loyaltySettings = null,
  moveTo,
}: MemberDashboardPageProps) {
  const loyaltyDisabled = loyaltySettings !== null && !loyaltySettings.is_active

  return (
    <section className="member-page">
      <div className="member-welcome">
        <div>
          <span className="eyebrow">RUANG MEMBER</span>
          <h1>Halo, {currentMember.name.split(' ')[0]}.</h1>
          <p>Pesanan dan poin loyalitasmu, tersimpan di satu tempat.</p>
        </div>
        <div className="member-badge">
          SA.TUANG
          <br />
          <small>MEMBER</small>
        </div>
      </div>

      <div className="member-dashboard-grid">
        <article className="points-card">
          <div className="points-card-head">
            <span className="eyebrow light">SALDO POIN</span>
            {loyaltyDisabled && (
              <span className="points-status-pill">NONAKTIF</span>
            )}
          </div>
          <strong>
            {currentMember.points_balance.toLocaleString('id-ID')}
            <small> poin</small>
          </strong>
          {loyaltyDisabled ? (
            <p className="points-disabled-copy">
              Saat ini fitur poin loyalitas sedang dinonaktifkan sementara oleh
              Admin. Saldo poinmu tetap tersimpan aman.
            </p>
          ) : loyaltySettings?.is_active ? (
            <p>
              Dapatkan 1 poin per Rp{' '}
              {loyaltySettings.earning_threshold.toLocaleString('id-ID')} setelah
              pembayaran dikonfirmasi. Tukar min. {loyaltySettings.min_redemption_points}{' '}
              poin saat checkout.
            </p>
          ) : (
            <p>
              Poin diperoleh setelah pembayaran dikonfirmasi lunas dan dapat ditukarkan saat
              program poin aktif.
            </p>
          )}
          <button
            className="button button-outline-light"
            onClick={() => moveTo('member-points')}
          >
            Lihat detail poin <span>↗</span>
          </button>
        </article>

        <article className="member-action-card">
          <span className="eyebrow">MULAI PESAN</span>
          <h2>Temukan teman jedamu.</h2>
          <p>
            Pilih menu, lihat ringkasan, lalu pesan untuk diambil di Banjar
            Wijaya.
          </p>
          <button
            className="button button-accent"
            onClick={() => moveTo('order-menu')}
          >
            Lihat menu <span>↗</span>
          </button>
        </article>

        <article className="member-history-card">
          <div>
            <span className="eyebrow">AKUN MEMBER</span>
            <h2>Pesanan dan akunmu</h2>
            <p>
              {currentOrders.length
                ? `${currentOrders.length} pesanan tersimpan`
                : 'Pesanan yang kamu buat akan tersimpan di sini.'}
            </p>
          </div>
          <div className="member-history-actions">
            <button
              className="button button-dark"
              onClick={() => moveTo('orders')}
            >
              Pesanan saya
            </button>
            <span>{currentMember.email}</span>
          </div>
        </article>
      </div>
    </section>
  )
}
