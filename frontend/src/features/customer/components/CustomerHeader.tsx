import type { MouseEvent } from 'react'
import type { CustomerProfile } from '../../../types'

export type CustomerMode = 'guest' | 'member'

export type Screen =
  | 'landing'
  | 'identity'
  | 'login'
  | 'register'
  | 'member-home'
  | 'member-points'
  | 'order-menu'
  | 'orders'
  | 'tracking'
  | 'recovery'

interface CustomerHeaderProps {
  screen: Screen
  isMember: boolean
  isOrderingSession: boolean
  guestName?: string
  currentMember?: CustomerProfile | null
  sessionMode: CustomerMode
  itemCount: number
  hasEntered: boolean
  moveTo: (screen: Screen) => void
  setCartOpen: (open: boolean) => void
  signOutMember: () => void
  resetGuestSession?: () => void
}

export function CustomerHeader({
  screen,
  isMember,
  isOrderingSession: _isOrderingSession,
  guestName: _guestName,
  currentMember,
  sessionMode: _sessionMode,
  itemCount,
  hasEntered: _hasEntered,
  moveTo,
  setCartOpen,
  signOutMember,
  resetGuestSession: _resetGuestSession,
}: CustomerHeaderProps) {
  const handleBrandClick = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault()
    moveTo('landing')
  }

  return (
    <header className={`site-header customer-header ${isMember ? 'member-header' : ''}`}>
      <a
        className="brand"
        href="#top"
        onClick={handleBrandClick}
        aria-label="SA.TUANG COFFEE beranda"
      >
        <span className="brand-mark">S</span>
        <span className="brand-copy">
          <strong>SA.TUANG</strong>
          <small>COFFEE · BANJAR WIJAYA</small>
        </span>
      </a>

      {/* Navigasi Utama: Beranda, Menu, dan Pesanan selalu tersedia */}
      <nav className="desktop-nav" aria-label="Navigasi utama">
        <button
          type="button"
          className={`nav-link ${screen === 'landing' ? 'active' : ''}`}
          onClick={() => moveTo('landing')}
        >
          Beranda
        </button>
        <button
          type="button"
          className={`nav-link ${screen === 'order-menu' ? 'active' : ''}`}
          onClick={() => moveTo('order-menu')}
        >
          Menu
        </button>
        <button
          type="button"
          className={`nav-link ${screen === 'orders' ? 'active' : ''}`}
          onClick={() => moveTo('orders')}
        >
          Pesanan
        </button>
      </nav>

      {/* Area Kanan: Akun Member atau Tombol Masuk Member, serta Keranjang */}
      <div className="header-actions">
        {isMember ? (
          <div className="member-profile-chip">
            <button
              type="button"
              className="profile-btn"
              onClick={() => moveTo('member-home')}
              title="Buka Dashboard Member"
            >
              <span className="member-badge">M</span>
              <span className="member-name">{currentMember?.name || 'Member'}</span>
              <span className="member-pts">{currentMember?.points_balance ?? 0} pts</span>
            </button>
            <button
              type="button"
              className="sign-out-btn"
              onClick={signOutMember}
              title="Keluar dari akun"
            >
              Keluar
            </button>
          </div>
        ) : (
          <button
            type="button"
            className="button button-outline header-auth-btn"
            onClick={() => moveTo('login')}
          >
            Masuk Member
          </button>
        )}

        <button
          type="button"
          className="cart-trigger header-cart-trigger"
          onClick={() => setCartOpen(true)}
          aria-label={`Buka keranjang belanja (${itemCount} item)`}
        >
          <span role="img" aria-hidden="true">🛒</span>
          <span className="cart-label">Keranjang</span>
          <span className="cart-count">{itemCount}</span>
        </button>
      </div>

      {/* Navigasi Ponsel */}
      <nav className="mobile-nav" aria-label="Navigasi ponsel">
        <button
          type="button"
          className={`mobile-nav-link ${screen === 'landing' ? 'active' : ''}`}
          onClick={() => moveTo('landing')}
        >
          Beranda
        </button>
        <button
          type="button"
          className={`mobile-nav-link ${screen === 'order-menu' ? 'active' : ''}`}
          onClick={() => moveTo('order-menu')}
        >
          Menu
        </button>
        <button
          type="button"
          className={`mobile-nav-link ${screen === 'orders' ? 'active' : ''}`}
          onClick={() => moveTo('orders')}
        >
          Pesanan
        </button>
        {isMember ? (
          <button
            type="button"
            className={`mobile-nav-link ${screen === 'member-home' || screen === 'member-points' ? 'active' : ''}`}
            onClick={() => moveTo('member-home')}
          >
            Member
          </button>
        ) : (
          <button
            type="button"
            className={`mobile-nav-link ${screen === 'login' || screen === 'register' ? 'active' : ''}`}
            onClick={() => moveTo('login')}
          >
            Masuk
          </button>
        )}
      </nav>
    </header>
  )
}

