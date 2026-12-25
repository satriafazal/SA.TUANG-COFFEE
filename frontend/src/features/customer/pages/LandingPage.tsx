import type { CustomerBanner, CustomerBundle, Product } from '../../../types'
import { BannerCarousel } from '../components/BannerCarousel'
import { resolveMediaUrl } from '../../../utils/media'
import type { Screen } from '../components/CustomerHeader'
import satuangCafeHero from '../../../assets/satuang-cafe-hero.webp'

interface LandingPageProps {
  banners: CustomerBanner[]
  menu: Product[]
  featuredProductIds?: number[]
  bundles?: CustomerBundle[]
  loading: boolean
  loadError: string
  startOrdering: () => void
  moveTo: (screen: Screen) => void
}

const SIGNATURE_SLUGS = [
  'sa-tuang-bken',
  'spaghetti-creamy-chicken-mushroom',
  'sa-tuang-brame',
]

export function LandingPage({
  banners,
  menu,
  featuredProductIds = [],
  bundles: _bundles = [],
  loading,
  loadError,
  startOrdering,
  moveTo,
}: LandingPageProps) {
  const featuredMenu = (() => {
    const availableMenu = menu.filter((item) => item.is_available)
    const picked: Product[] = []
    const usedIds = new Set<number>()

    for (const id of featuredProductIds) {
      const found = availableMenu.find((item) => item.id === id)
      if (found && !usedIds.has(found.id)) {
        picked.push(found)
        usedIds.add(found.id)
        if (picked.length >= 3) break
      }
    }

    if (picked.length < 3) {
      for (const slug of SIGNATURE_SLUGS) {
        const found = availableMenu.find((item) => item.slug === slug)
        if (found && !usedIds.has(found.id)) {
          picked.push(found)
          usedIds.add(found.id)
          if (picked.length >= 3) break
        }
      }
    }

    if (picked.length < 3) {
      for (const item of availableMenu) {
        if (!usedIds.has(item.id)) {
          picked.push(item)
          usedIds.add(item.id)
          if (picked.length >= 3) break
        }
      }
    }

    return picked.slice(0, 3)
  })()

  return (
    <section className="landing-page">
      <div className="landing-hero">
        <div className="landing-copy">
          <span className="eyebrow">
            <i /> BANJAR WIJAYA · CIPONDOH, TANGERANG · EST. 2021
          </span>
          <h1>
            Satu tuang,
            <br />
            <em>satu cerita.</em>
          </h1>
          <p>
            Kedai kopi berkonsep industrial outdoor di Banjar Wijaya sejak
            Maret 2021. Berasal dari bahasa Minang yang berarti &ldquo;Satu
            Tuang&rdquo;—menghadirkan dedikasi di setiap racikan kopi dan
            sajian hangat.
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
            <span>INDUSTRIAL · OUTDOOR · SEMEN EKSPOS</span>
          </div>
        </div>

        <div className="landing-art landing-art-photo">
          <img
            src={satuangCafeHero}
            alt="Suasana area outdoor dan gedung SA.TUANG COFFEE di Banjar Wijaya, Cipondoh"
          />
          <div className="landing-art-caption">
            <span>OUTDOOR &amp; INDUSTRIAL SPACE</span>
            <strong>BANJAR WIJAYA · CIPONDOH</strong>
          </div>
        </div>
      </div>

      {banners.length > 0 && (
        <BannerCarousel
          banners={banners}
          onActionClick={(link) => {
            const raw = link.trim()
            if (/^https?:\/\//i.test(raw)) {
              window.open(raw, '_blank', 'noopener,noreferrer')
              return
            }
            const target = raw.toLowerCase()
            if (target.startsWith('#')) {
              const id = raw.slice(1)
              document.getElementById(id)?.scrollIntoView({ behavior: 'smooth' })
              return
            }
            if (target.includes('lupa') || target === '/recovery' || target === 'recovery') moveTo('recovery')
            else if (target.includes('poin')) moveTo('member-points')
            else if (target.includes('pesanan') || target === '/orders') moveTo('orders')
            else if (target.includes('member') || target === '/member') moveTo('member-home')
            else if (target.includes('masuk') || target === '/login') moveTo('login')
            else if (target.includes('daftar') || target === '/register') moveTo('register')
            else if (target.includes('lacak') || target === '/tracking') moveTo('tracking')
            else if (target.includes('menu') || target === 'order') startOrdering()
            else startOrdering()
          }}
        />
      )}

      <section id="menu-preview" className="landing-menu">
        <div className="landing-menu-head">
          <div>
            <span className="eyebrow light">MENU TERLARIS</span>
            <h2>
              Menu andalan<span className="accent-dot">.</span>
            </h2>
            <p>
              Pilihan terlaris yang paling banyak dibeli oleh pelanggan SA.TUANG COFFEE.
            </p>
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
            {featuredMenu.map((product, index) => (
              <article
                className="preview-card"
                key={product.id}
                onClick={startOrdering}
                style={{ cursor: 'pointer' }}
              >
                <div className={`preview-visual visual-${index % 6}`}>
                  {product.image_path ? (
                    <img
                      src={resolveMediaUrl(product.image_path)}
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
                  <p>{product.description || 'Sajian andalan dari SA.TUANG COFFEE.'}</p>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section id="about" className="landing-about">
        <div className="section-kicker">FILOSOFI KAMI</div>
        <div>
          <h2>
            Dari bahasa Minang,
            <br />
            <em>&ldquo;Satu Tuang&rdquo;.</em>
          </h2>
          <p>
            Nama SA.TUANG berasal dari kata bahasa Minang/Padang yang berarti
            &ldquo;Satu Tuang&rdquo;—sebuah filosofi sederhana tentang ketulusan
            dan konsistensi untuk menyajikan cita rasa terbaik di setiap
            tuangan kopi dan hidangan bagi setiap tamu yang singgah.
          </p>
          <p>
            Hadir di Banjar Wijaya sejak 2021 dengan konsep industrial modern
            dan dominasi area outdoor beraksen semen ekspos, SA.TUANG menjadi
            ruang jeda yang nyaman untuk menikmati kopi, bertukar cerita, hingga
            berkumpul bersama komunitas.
          </p>
          <div className="about-pillars">
            <article className="about-pillar">
              <span className="pillar-label">MAKNA &ldquo;SATU TUANG&rdquo;</span>
              <p>
                Terinspirasi dari bahasa Padang/Minang yang melambangkan
                dedikasi penuh pada setiap tuangan pertama hingga akhir.
              </p>
            </article>
            <article className="about-pillar">
              <span className="pillar-label">RACIKAN BAR &amp; DAPUR</span>
              <p>
                Menghadirkan kopi signature BKEN &amp; BRAME, espresso based,
                non-coffee, hingga sajian pasta dan rice bowl hangat.
              </p>
            </article>
            <article className="about-pillar">
              <span className="pillar-label">INDUSTRIAL &amp; OUTDOOR</span>
              <p>
                Suasana terbuka beraksen semen ekspos yang luas dan nyaman di
                Banjar Wijaya untuk santai maupun agenda komunitas.
              </p>
            </article>
          </div>
        </div>
      </section>

      <section id="location" className="landing-location">
        <div>
          <span className="eyebrow">KUNJUNGI KEDAI KAMI</span>
          <h2>
            SA.TUANG COFFEE
            <br />
            <em>Banjar Wijaya</em>
          </h2>
          <p>
            Perumahan Banjar Wijaya, Blok A30 Kav. 03, Jl. Wijaya Kusuma
            RT.005/RW.010, Poris Plawad Indah, Kec. Cipondoh, Kota Tangerang,
            Banten 15141.
          </p>
          <div className="location-actions">
            <a
              className="button button-dark"
              href="https://www.google.com/maps/search/?api=1&query=-6.188973689016278,106.65835496038197"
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
          <span>SA.TUANG COFFEE · EST. 2021</span>
          <strong>
            Banjar Wijaya
            <br />
            Cipondoh, Tangerang
          </strong>
          <small>
            Pesan langsung dari meja atau di kedai
          </small>
        </div>
      </section>

      <section className="landing-last-cta">
        <span className="eyebrow light">SIAP MENIKMATI SATU TUANG?</span>
        <h2>
          Pesan langsung dari meja.
        </h2>
        <button className="button button-accent" onClick={startOrdering}>
          Pesan Sekarang <span>↗</span>
        </button>
      </section>
    </section>
  )
}
