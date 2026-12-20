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
        <span className="brand-mark">S</span>
        <span className="brand-copy">
          <strong>SA.TUANG</strong>
          <small>COFFEE · BANJAR WIJAYA</small>
        </span>
      </a>
    </footer>
  )
}
