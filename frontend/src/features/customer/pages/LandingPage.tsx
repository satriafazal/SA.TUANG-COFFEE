import type { CustomerBanner, CustomerBundle, Product } from '../../../types'
import { BannerCarousel } from '../components/BannerCarousel'
import type { Screen } from '../components/CustomerHeader'

interface LandingPageProps {
  banners: CustomerBanner[]
  menu: Product[]
  bundles?: CustomerBundle[]
  loading: boolean
  loadError: string
  startOrdering: () => void
  moveTo: (screen: Screen) => void
}

export function LandingPage({
  banners,
  menu,
  bundles: _bundles = [],
  loading,
  loadError,
  startOrdering,
  moveTo,
}: LandingPageProps) {
  return (
    <section className="landing-page">
      <div className="landing-hero">
        <div className="landing-copy">
          <span className="eyebrow">
            <i /> BANJAR WIJAYA · TANGERANG
          </span>
          <h1>
            Satu tuang,
            <br />
            <em>satu jeda.</em>
          </h1>
          <p>
            Ruang singgah untuk menikmati kopi, makanan, dan waktu bersama.
            Temukan suasana SA.TUANG COFFEE Banjar Wijaya.
          </p>
          <div className="landing-actions">
            <button className="button button-accent" onClick={startOrdering}>
              Pesan Sekarang <span>↗</span>
            </button>
            <button
              className="button button-outline landing-track-button"
              onClick={() => moveTo('orders')}
            >
              Cek Pesanan <span>⌕</span>
            </button>
            <a className="button button-outline" href="#about">
              Kenali SA.TUANG <span>↓</span>
            </a>
          </div>
          <div className="landing-meta">
            <span>SA.TUANG COFFEE</span>
            <span>INDUSTRIAL · OUTDOOR · EVERYDAY</span>
          </div>
        </div>

        <div
          className="landing-art"
          role="img"
          aria-label="Ilustrasi kopi dalam suasana industrial"
        >
          <span className="art-label">
            ONE
            <br />
            POUR
          </span>
          <div className="landing-sun" />
          <div className="landing-cup">
            <span>✳</span>
          </div>
          <span className="art-caption">BREWED FOR A LITTLE PAUSE</span>
          <span className="art-side">BANJAR WIJAYA · TANGERANG</span>
        </div>
      </div>

      {banners.length > 0 && (
        <BannerCarousel
          banners={banners}
          onActionClick={(link) => {
            const target = link.trim().toLowerCase()
            if (target.startsWith('#')) {
              const id = link.trim().slice(1)
              document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
              return
            }
            if (target.includes('pesanan') || target === '/orders') moveTo('orders')
            else if (target.includes('member') || target === '/member') moveTo('member-home')
            else if (target.includes('masuk') || target === '/login') moveTo('login')
            else if (target.includes('daftar') || target === '/register') moveTo('register')
            else if (target.includes('lacak') || target === '/tracking') moveTo('tracking')
            else if (target.includes('menu') || target === 'order') startOrdering()
            else startOrdering()
          }}
        />
      )}

      <section id="about" className="landing-about">
        <div className="section-kicker">01 — TENTANG KAMI</div>
        <div>
          <h2>
            Ruang untuk
            <br />
            <em>berhenti sebentar.</em>
          </h2>
          <p>
            SA.TUANG menghadirkan kopi dan sajian untuk menemani jeda—dengan suasana
            industrial dan area terbuka di Banjar Wijaya. Datang untuk secangkir
            kopi, tinggal untuk kebersamaan.
          </p>
          <p className="small-copy">
            “Sa.Tuang” dimaknai sebagai “One Pour”—satu tuang yang membuka ruang
            untuk menikmati momen.
          </p>
        </div>
      </section>

      <section id="menu-preview" className="landing-menu">
        <div className="landing-menu-head">
          <div>
            <span className="eyebrow light">DARI BAR KAMI</span>
            <h2>
              Kenali menu pilihan<span className="accent-dot">.</span>
            </h2>
            <p>Jelajahi sajian sebelum memulai pemesanan.</p>
          </div>
          <button
            className="button button-outline-light"
            onClick={startOrdering}
          >
            Lihat menu pemesanan <span>↗</span>
          </button>
        </div>

        {loading ? (
          <div className="notice">Menyiapkan pilihan menu…</div>
        ) : loadError ? (
          <div className="notice error">Menu belum dapat dimuat. {loadError}</div>
        ) : (
          <div className="landing-menu-grid">
            {menu.slice(0, 3).map((product, index) => (
              <article
                className="preview-card"
                key={product.id}
                onClick={startOrdering}
                style={{ cursor: 'pointer' }}
              >
                <div className={`preview-visual visual-${index % 6}`}>
                  {product.image_path ? (
                    <img
                      src={product.image_path}
                      alt={product.name}
                      onError={(e) => {
                        ;(e.currentTarget as HTMLImageElement).style.display =
                          'none'
                      }}
                    />
                  ) : null}
                  {product.item_type === 'food' ? (
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M18 8v6a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8" />
                      <path d="M4 8h16" />
                      <path d="M12 4v4" />
                      <path d="M8 4h8" />
                    </svg>
                  ) : (
                    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M18 8h1a4 4 0 0 1 0 8h-1" />
                      <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" />
                      <line x1="6" y1="1" x2="6" y2="4" />
                      <line x1="10" y1="1" x2="10" y2="4" />
                      <line x1="14" y1="1" x2="14" y2="4" />
                    </svg>
                  )}
                </div>
                <div className="preview-info">
                  <small>{product.category?.name ?? 'Menu'}</small>
                  <h3>{product.name}</h3>
                  <p>{product.description || 'Sajian dari SA.TUANG COFFEE.'}</p>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section id="location" className="landing-location">
        <div>
          <span className="eyebrow">KUNJUNGI KAMI</span>
          <h2>
            SA.TUANG COFFEE
            <br />
            <em>Banjar Wijaya</em>
          </h2>
          <p>Jl. Wijaya Kusuma, Banjar Wijaya, Cipondoh, Kota Tangerang</p>
          <div className="location-actions">
            <a
              className="button button-dark"
              href="https://maps.google.com/?q=SA.TUANG+COFFEE+Banjar+Wijaya"
              target="_blank"
              rel="noreferrer"
            >
              Buka peta <span>↗</span>
            </a>
            <a
              className="text-link"
              href="https://www.instagram.com/sa.tuangcoffee/"
              target="_blank"
              rel="noreferrer"
            >
              Instagram @sa.tuangcoffee
            </a>
          </div>
        </div>
        <div className="location-note">
          <span>SA.TUANG</span>
          <strong>
            Banjar Wijaya
            <br />
            Tangerang
          </strong>
          <small>Ruang kopi, jeda, dan cerita.</small>
        </div>
      </section>

      <section className="landing-last-cta">
        <span className="eyebrow light">SIAP MENIKMATI JEDA?</span>
        <h2>
          Pilih cara memesan
          <br />
          yang paling nyaman.
        </h2>
        <button className="button button-accent" onClick={startOrdering}>
          Pesan Sekarang <span>↗</span>
        </button>
      </section>
    </section>
  )
}
