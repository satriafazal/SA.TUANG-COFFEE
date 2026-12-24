const EXPLICIT_ASSET_ORIGIN = (import.meta.env.VITE_ASSET_BASE_URL ?? '')
  .trim()
  .replace(/\/+$/, '')

const EXPLICIT_API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '')
  .trim()
  .replace(/\/+$/, '')

/**
 * Resolves the backend asset origin for /storage/* paths when the SPA runs on
 * a separate domain (e.g. Vercel -> Fly.io). Returns empty string in single-origin
 * or Vite proxy dev setups.
 */
export function getAssetOrigin(): string {
  if (EXPLICIT_ASSET_ORIGIN) {
    return EXPLICIT_ASSET_ORIGIN
  }

  if (EXPLICIT_API_BASE && /^https?:\/\//i.test(EXPLICIT_API_BASE)) {
    try {
      return new URL(EXPLICIT_API_BASE).origin
    } catch {
      return ''
    }
  }

  return ''
}

/**
 * Normalizes product/banner/receipt image URLs so relative `/storage/...` paths
 * resolve against the API/asset host in split-origin production deployments.
 */
export function resolveMediaUrl(path?: string | null): string {
  if (!path) return ''
  const trimmed = path.trim()
  if (!trimmed) return ''

  if (/^(data:|blob:|https?:\/\/)/i.test(trimmed) || trimmed.startsWith('//')) {
    return trimmed
  }

  const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`

  if (normalized.startsWith('/storage/')) {
    const origin = getAssetOrigin()
    return origin ? `${origin}${normalized}` : normalized
  }

  return trimmed
}
