import { SatuangLogoMark, SatuangWordmark } from '../../../components/SatuangBrand'
import type { Screen } from './CustomerHeader'

interface CustomerFooterProps {
  screen: Screen
  moveTo: (screen: Screen) => void
}

export function CustomerFooter({ screen, moveTo }: CustomerFooterProps) {
  return (
    <footer className="site-footer customer-footer">
      <a
        className="brand footer-brand"
        href="#top"
        onClick={(e) => {
          e.preventDefault()
          if (screen === 'landing') {
            window.scrollTo({ top: 0, behavior: 'smooth' })
          } else {
            moveTo('landing')
          }
        }}
      >
        <SatuangLogoMark className="brand-mark" />
        <span className="brand-copy">
          <SatuangWordmark />
          <small>BANJAR WIJAYA</small>
        </span>
      </a>
      <p className="footer-copyright">© 2026 Kelompok 41</p>
    </footer>
  )
}
