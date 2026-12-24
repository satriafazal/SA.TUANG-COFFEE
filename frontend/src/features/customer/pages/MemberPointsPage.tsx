import type { LoyaltySettings } from '../../../api'
import type { CustomerProfile } from '../../../types'
import type { Screen } from '../components/CustomerHeader'

interface MemberPointsPageProps {
  currentMember: CustomerProfile
  loyaltySettings?: LoyaltySettings | null
  moveTo: (screen: Screen) => void
}

export function MemberPointsPage({
  currentMember,
  loyaltySettings = null,
  moveTo,
}: MemberPointsPageProps) {
  const loyaltyDisabled = loyaltySettings !== null && !loyaltySettings.is_active

  return (
    <section className="points-page">
      <div className="flow-heading">
        <span className="eyebrow">AREA MEMBER · POIN LOYALITAS</span>
        <h1>
          Poin yang
          <br />
          <em>terkumpul.</em>
        </h1>
        <p>Pantau perolehan dan penggunaan poin loyalitasmu di sini.</p>
      </div>

      <article className="points-summary">
        <div className="points-summary-head">
          <span className="eyebrow">SALDO POIN SAAT INI</span>
          {loyaltyDisabled && (
            <span className="points-status-pill dark">NONAKTIF SEMENTARA</span>
          )}
        </div>
        <strong>{currentMember.points_balance.toLocaleString('id-ID')} poin</strong>

        {loyaltyDisabled ? (
          <div className="points-inactive-notice" role="status">
            <strong>ⓘ Saat ini fitur poin loyalitas sedang tidak aktif.</strong>
            <p>
              Sistem poin sementara dinonaktifkan oleh Admin. Pesanan selesai
              belum menambah poin baru dan penukaran poin di keranjang sedang
              dinonaktifkan, namun saldo poin yang sudah terkumpul tetap
              tersimpan aman di akunmu.
            </p>
          </div>
        ) : loyaltySettings?.is_active ? (
          <p>
            Setiap transaksi selesai minimal{' '}
            <strong>
              Rp {loyaltySettings.earning_threshold.toLocaleString('id-ID')}
            </strong>{' '}
            mendapat kelipatan 1 poin. Nilai tukar{' '}
            <strong>
              Rp {loyaltySettings.point_value_rupiah.toLocaleString('id-ID')}
            </strong>{' '}
            per poin (min. penukaran {loyaltySettings.min_redemption_points}{' '}
            poin, maks. potongan {loyaltySettings.max_discount_percentage}%).
          </p>
        ) : (
          <p>
            Poin baru diberikan setelah pesanan berstatus SELESAI sesuai
            ketentuan program loyalitas yang berlaku.
          </p>
        )}

        <div className="points-empty">
          <span>✳</span>
          <div>
            <b>
              {loyaltyDisabled
                ? 'Penggunaan poin sedang ditangguhkan'
                : 'Belum ada riwayat poin'}
            </b>
            <small>
              {loyaltyDisabled
                ? 'Kamu tetap bisa melakukan pemesanan seperti biasa, dan memakai poin lagi begitu fitur poin diaktifkan kembali oleh Admin.'
                : 'Perolehan dan penukaran poin tercatat otomatis setiap transaksi selesai atau dibatalkan.'}
            </small>
          </div>
        </div>
      </article>

      <button
        className="back-link"
        onClick={() => {
          moveTo('member-home')
        }}
      >
        ← Kembali ke Dashboard Member
      </button>
    </section>
  )
}
