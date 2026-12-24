interface SatuangLogoMarkProps {
  className?: string
}

export function SatuangLogoMark({ className = '' }: SatuangLogoMarkProps) {
  return (
    <span className={`satuang-logo-mark ${className}`.trim()} aria-hidden="true">
      <svg viewBox="0 0 100 100" fill="none" role="presentation">
        <g
          transform="translate(50 51) rotate(-6) skewX(-6) translate(-50 -50)"
          stroke="currentColor"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <g strokeWidth="4">
            <path d="M18.5 29 C16 25, 10.5 25, 10 29.5 C9.5 34, 18.5 34.5, 18 40 C17.5 44.5, 11.5 45, 9.5 41" />
            <path d="M22.5 43.5 L26.2 29 L29.8 43.5 M23.8 39 H28.6" />
            <path d="M33.1 43.2 L32.9 44" strokeWidth="3.6" />
            <path d="M36 26.5 H44.5 M40.2 26.5 V43.2" />
            <path d="M47.8 27 V39.5 C47.8 43.5, 54.2 43.5, 54.2 39.5 V27" />
            <path d="M58 43 L61.8 27 L65.5 43 M59.3 37.5 H64.2" />
            <path d="M69.5 43 V27 L76.8 43 V27" />
            <path d="M88.5 30.5 C86.5 26.5, 80.5 27, 80.5 35 C80.5 43, 86.5 43.5, 88.5 40.5 V35.5 H84.5" />
          </g>
          <g strokeWidth="3.8">
            <path d="M33.5 55 C31.5 52, 26.5 52.5, 26.5 60 C26.5 67.5, 31.5 68, 33.8 65" />
            <path d="M41.5 53 C38 53, 37.5 67.5, 41.5 67.5 C45.5 67.5, 45 53, 41.5 53 Z" />
            <path d="M49.5 67.5 V53 H55.5 M49.5 60 H54.2" />
            <path d="M59.2 67.5 V53 H65.2 M59.2 60 H63.8" />
            <path d="M69 67.5 V53 H75 M69 60 H73.8 M69 67.5 H75.2" />
            <path d="M79 67.5 V53 H85 M79 60 H83.8 M79 67.5 H85.2" />
          </g>
          <path d="M22 76.5 Q53 73.8 87.5 72.5" strokeWidth="3.8" />
        </g>
      </svg>
    </span>
  )
}

interface SatuangWordmarkProps {
  className?: string
}

export function SatuangWordmark({ className = '' }: SatuangWordmarkProps) {
  return (
    <span className={`satuang-wordmark ${className}`.trim()}>
      <svg
        viewBox="0 0 202 34"
        fill="none"
        role="img"
        aria-label="SA.TUANG COFFEE"
      >
        <g
          transform="skewX(-7)"
          stroke="currentColor"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M18 10.5 C15.2 6.5, 9 6.8, 8.5 11.8 C8 16.8, 17.5 17.2, 17 23 C16.5 27.5, 10 28, 7.8 24" />
          <path d="M23 26.5 L27.5 8.5 L32 26.5 M24.6 20.5 H30.4" />
          <path d="M36.3 25.8 L36.1 26.8" strokeWidth="3.4" />
          <path d="M40.5 8.5 H51 M45.8 8.5 V26.5" />
          <path d="M55 8.5 V21.5 C55 26.5, 63 26.5, 63 21.5 V8.5" />
          <path d="M68 26.5 L72.5 8.5 L77 26.5 M69.6 20.5 H75.4" />
          <path d="M82 26.5 V8.5 L91 26.5 V8.5" />
          <path d="M106 12 C103.5 8, 96.5 8.5, 96.5 17.5 C96.5 26.5, 103.5 27, 106 23.5 V18 H101.2" />

          <path d="M130 12 C127.5 8, 120.8 8.5, 120.8 17.5 C120.8 26.5, 127.5 27, 130.2 23.5" />
          <path d="M139.5 8.5 C135.2 8.5, 134.8 26.5, 139.5 26.5 C144.2 26.5, 143.8 8.5, 139.5 8.5 Z" />
          <path d="M149.5 26.5 V8.5 H157 M149.5 17.2 H155.5" />
          <path d="M161.5 26.5 V8.5 H169 M161.5 17.2 H167.5" />
          <path d="M174 26.5 V8.5 H181.5 M174 17.2 H180 M174 26.5 H181.8" />
          <path d="M186.5 26.5 V8.5 H194 M186.5 17.2 H192.5 M186.5 26.5 H194.3" />
        </g>
      </svg>
    </span>
  )
}
