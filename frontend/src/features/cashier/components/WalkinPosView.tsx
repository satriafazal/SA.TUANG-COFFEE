import { useMemo, useRef, useState, type FormEvent } from 'react'
import {
  createCashierWalkinOrder,
  validatePromoCode,
  type CashierProduct,
  type PromoValidationResult,
  type StaffOrder,
} from '../../../api'
import type { Category, CustomerBundle, ProductAddon } from '../../../types'
import { rupiah } from '../../../utils/formatters'
import { resolveMediaUrl } from '../../../utils/media'
import { preparationGroupLabel } from '../../../utils/constants'
import { generateUUID } from '../../../utils/uuid'
import '../../../styles/walkin-pos.css'

type PosCartLine =
  | {
      key: string
      kind: 'product'
      product: CashierProduct
      quantity: number
      selectedOptions?: Record<string, string>
      addons: ProductAddon[]
      unitPrice: number
      noteLines: string[]
    }
  | {
      key: string
      kind: 'bundle'
      bundle: CustomerBundle
      quantity: number
      unitPrice: number
      noteLines: string[]
    }

type WalkinPosViewProps = {
  categories: Category[]
  products: CashierProduct[]
  bundles: CustomerBundle[]
  loadingProducts: boolean
  onReloadCatalog: () => void
  onOrderCreated: (order: StaffOrder, printPopup: Window | null, message: string) => void
  onError: (message: string) => void
}

function buildProductLineKey(
  productId: number,
  selectedOptions?: Record<string, string>,
  addons: ProductAddon[] = [],
) {
  const optionPart = selectedOptions
    ? Object.keys(selectedOptions)
        .sort()
        .map((k) => `${k}:${selectedOptions[k]}`)
        .join('|')
    : ''
  const addonPart = addons
    .map((a) => a.id)
    .sort((a, b) => a - b)
    .join(',')
  return `p-${productId}::${optionPart}::${addonPart}`
}

function computeUnitPrice(basePrice: string | number, addons: ProductAddon[] = []): number {
  const base = Math.round(Number(basePrice))
  const extra = addons.reduce((sum, addon) => sum + Math.round(Number(addon.price)), 0)
  return base + extra
}

function buildNoteLines(
  selectedOptions?: Record<string, string>,
  addons: ProductAddon[] = [],
): string[] {
  const lines: string[] = []
  if (selectedOptions) {
    for (const value of Object.values(selectedOptions)) {
      if (value.trim()) lines.push(value.trim())
    }
  }
  for (const addon of addons) {
    lines.push(`+ ${addon.name} (+${rupiah(addon.price)})`)
  }
  return lines
}

function isBundleAvailableNow(bundle: CustomerBundle): boolean {
  if (!bundle.is_active) return false
  const now = Date.now()
  if (bundle.starts_at && new Date(bundle.starts_at).getTime() > now) return false
  if (bundle.ends_at && new Date(bundle.ends_at).getTime() < now) return false
  if (
    bundle.components?.some(
      (c) =>
        !c.product ||
        c.product.is_active === false ||
        !c.product.is_available ||
        Boolean(c.product.deleted_at),
    )
  ) {
    return false
  }
  return true
}

function ItemFallbackIcon({ type }: { type: 'food' | 'drink' | 'bundle' }) {
  if (type === 'bundle') {
    return (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <polyline points="20 12 20 22 4 22 4 12" />
        <rect x="2" y="7" width="20" height="5" />
        <line x1="12" y1="22" x2="12" y2="7" />
        <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" />
        <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
      </svg>
    )
  }
  if (type === 'food') {
    return (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
        <path d="M18 8v6a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8" />
        <path d="M4 8h16" />
        <path d="M12 4v4" />
        <path d="M8 4h8" />
      </svg>
    )
  }
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round">
      <path d="M18 8h1a4 4 0 0 1 0 8h-1" />
      <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" />
      <line x1="6" y1="2" x2="6" y2="4" />
      <line x1="10" y1="2" x2="10" y2="4" />
      <line x1="14" y1="2" x2="14" y2="4" />
    </svg>
  )
}

function SearchIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="11" cy="11" r="8" />
      <line x1="21" y1="21" x2="16.65" y2="16.65" />
    </svg>
  )
}

function RefreshIcon() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="23 4 23 10 17 10" />
      <path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
    </svg>
  )
}

function TrashIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
  )
}

export default function WalkinPosView({
  categories,
  products,
  bundles,
  loadingProducts,
  onReloadCatalog,
  onOrderCreated,
  onError,
}: WalkinPosViewProps) {
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | 'BUNDLES' | number>('ALL')
  const [cart, setCart] = useState<PosCartLine[]>([])
  const idempotencyKeyRef = useRef(generateUUID())

  // Customization modal state
  const [customizingProduct, setCustomizingProduct] = useState<CashierProduct | null>(null)
  const [modalOptions, setModalOptions] = useState<Record<string, string>>({})
  const [modalAddonIds, setModalAddonIds] = useState<number[]>([])
  const [modalQty, setModalQty] = useState(1)

  // Step 2 Checkout Modal state
  const [checkoutOpen, setCheckoutOpen] = useState(false)
  const [customerName, setCustomerName] = useState('')
  const [customerPhone, setCustomerPhone] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'qris' | 'edc'>('cash')
  const [confirmImmediately, setConfirmImmediately] = useState(true)
  const [cashReceivedInput, setCashReceivedInput] = useState('')
  const [showPromoInput, setShowPromoInput] = useState(false)
  const [promoCodeInput, setPromoCodeInput] = useState('')
  const [appliedPromo, setAppliedPromo] = useState<PromoValidationResult | null>(null)
  const [promoBusy, setPromoBusy] = useState(false)
  const [promoMessage, setPromoMessage] = useState('')
  const [checkoutError, setCheckoutError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const topCategories = useMemo(() => {
    return categories.filter((c) => !c.parent_id)
  }, [categories])

  const childCategoryMap = useMemo(() => {
    const map = new Map<number, Set<number>>()
    for (const cat of categories) {
      if (cat.parent_id) {
        const set = map.get(cat.parent_id) ?? new Set<number>()
        set.add(cat.id)
        map.set(cat.parent_id, set)
      }
    }
    return map
  }, [categories])

  const filteredProducts = useMemo(() => {
    if (categoryFilter === 'BUNDLES') return []
    const q = search.trim().toLowerCase()
    return products.filter((product) => {
      if (typeof categoryFilter === 'number') {
        const childIds = childCategoryMap.get(categoryFilter)
        const matchesCat =
          product.category_id === categoryFilter ||
          (product.category_id !== null &&
            product.category_id !== undefined &&
            Boolean(childIds?.has(product.category_id)))
        if (!matchesCat) return false
      }
      if (!q) return true
      const catName = product.category?.name ?? ''
      return `${product.name} ${catName} ${preparationGroupLabel(product.item_type)}`
        .toLowerCase()
        .includes(q)
    })
  }, [products, categoryFilter, childCategoryMap, search])

  const filteredBundles = useMemo(() => {
    if (typeof categoryFilter === 'number') return []
    const q = search.trim().toLowerCase()
    return bundles.filter((bundle) => {
      if (!bundle.is_active) return false
      if (!q) return true
      return `${bundle.name} ${bundle.description ?? ''}`.toLowerCase().includes(q)
    })
  }, [bundles, categoryFilter, search])

  const productCartQty = useMemo(() => {
    const map = new Map<number, number>()
    for (const line of cart) {
      if (line.kind === 'product') {
        map.set(line.product.id, (map.get(line.product.id) ?? 0) + line.quantity)
      }
    }
    return map
  }, [cart])

  const bundleCartQty = useMemo(() => {
    const map = new Map<number, number>()
    for (const line of cart) {
      if (line.kind === 'bundle') {
        map.set(line.bundle.id, (map.get(line.bundle.id) ?? 0) + line.quantity)
      }
    }
    return map
  }, [cart])

  const subtotal = useMemo(
    () => cart.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0),
    [cart],
  )

  const discountAmount = useMemo(() => {
    if (!appliedPromo?.valid || !appliedPromo.promo) return 0
    const promo = appliedPromo.promo
    if (subtotal < promo.min_spend) return 0
    if (promo.discount_type === 'percent') {
      let disc = Math.round(subtotal * (promo.discount_value / 100))
      if (promo.max_discount && promo.max_discount > 0) {
        disc = Math.min(disc, promo.max_discount)
      }
      return Math.min(disc, subtotal)
    }
    return Math.min(Math.round(promo.discount_value), subtotal)
  }, [appliedPromo, subtotal])

  const promoMinSpendUnmet = Boolean(
    appliedPromo?.valid && appliedPromo.promo && subtotal < appliedPromo.promo.min_spend,
  )

  const grandTotal = Math.max(0, subtotal - discountAmount)
  const totalItemsCount = useMemo(
    () => cart.reduce((sum, line) => sum + line.quantity, 0),
    [cart],
  )

  const parsedCashReceived = useMemo(() => {
    const digits = cashReceivedInput.replace(/[^\d]/g, '')
    if (!digits) return null
    return Number(digits)
  }, [cashReceivedInput])

  const cashShort =
    paymentMethod === 'cash' &&
    confirmImmediately &&
    parsedCashReceived !== null &&
    parsedCashReceived < grandTotal

  const cashChange =
    paymentMethod === 'cash' &&
    confirmImmediately &&
    parsedCashReceived !== null &&
    parsedCashReceived >= grandTotal
      ? parsedCashReceived - grandTotal
      : null

  function addProductToCart(
    product: CashierProduct,
    qty: number,
    selectedOptions?: Record<string, string>,
    addons: ProductAddon[] = [],
  ) {
    const key = buildProductLineKey(product.id, selectedOptions, addons)
    const unitPrice = computeUnitPrice(product.price, addons)
    const noteLines = buildNoteLines(selectedOptions, addons)
    setCart((prev) => {
      const idx = prev.findIndex((item) => item.key === key)
      if (idx >= 0) {
        return prev.map((item, i) =>
          i === idx ? { ...item, quantity: Math.min(30, item.quantity + qty) } : item,
        )
      }
      return [
        ...prev,
        {
          key,
          kind: 'product',
          product,
          quantity: qty,
          selectedOptions,
          addons,
          unitPrice,
          noteLines,
        },
      ]
    })
  }

  function addBundleToCart(bundle: CustomerBundle) {
    const key = `b-${bundle.id}`
    const unitPrice = Math.round(Number(bundle.price))
    const noteLines =
      bundle.components?.map((c) => `${c.quantity}× ${c.product?.name ?? 'Menu'}`) ?? []
    setCart((prev) => {
      const idx = prev.findIndex((item) => item.key === key)
      if (idx >= 0) {
        return prev.map((item, i) =>
          i === idx ? { ...item, quantity: Math.min(30, item.quantity + 1) } : item,
        )
      }
      return [
        ...prev,
        {
          key,
          kind: 'bundle',
          bundle,
          quantity: 1,
          unitPrice,
          noteLines,
        },
      ]
    })
  }

  function handleSelectProduct(product: CashierProduct) {
    if (!product.is_available) return
    const hasOptions = (product.option_groups?.length ?? 0) > 0
    const hasAddons = (product.addons?.length ?? 0) > 0

    if (!hasOptions && !hasAddons) {
      addProductToCart(product, 1)
      return
    }

    const defaults: Record<string, string> = {}
    for (const group of product.option_groups ?? []) {
      if (group.options.length > 0) {
        defaults[group.name] = group.options[0]
      }
    }
    setModalOptions(defaults)
    setModalAddonIds([])
    setModalQty(1)
    setCustomizingProduct(product)
  }

  function handleToggleModalAddon(addonId: number) {
    setModalAddonIds((prev) =>
      prev.includes(addonId) ? prev.filter((id) => id !== addonId) : [...prev, addonId],
    )
  }

  function handleConfirmModal() {
    if (!customizingProduct) return
    const selectedAddons = (customizingProduct.addons ?? []).filter(
      (addon) => modalAddonIds.includes(addon.id) && addon.is_available,
    )
    const normalizedOptions =
      Object.keys(modalOptions).length > 0 ? modalOptions : undefined
    addProductToCart(customizingProduct, modalQty, normalizedOptions, selectedAddons)
    setCustomizingProduct(null)
  }

  function updateLineQty(key: string, delta: number) {
    setCart((prev) =>
      prev
        .map((line) => (line.key === key ? { ...line, quantity: line.quantity + delta } : line))
        .filter((line) => line.quantity > 0),
    )
  }

  function removeLine(key: string) {
    setCart((prev) => prev.filter((line) => line.key !== key))
  }

  function clearCart() {
    setCart([])
    setAppliedPromo(null)
    setPromoMessage('')
    setPromoCodeInput('')
    setShowPromoInput(false)
    setCashReceivedInput('')
    setCheckoutError('')
  }

  function openCheckoutModal() {
    if (cart.length === 0) return
    setCheckoutError('')
    setCheckoutOpen(true)
  }

  async function handleApplyPromo() {
    const code = promoCodeInput.trim().toUpperCase()
    if (!code || subtotal <= 0) return
    setPromoBusy(true)
    setPromoMessage('')
    try {
      const res = await validatePromoCode(code, subtotal)
      setAppliedPromo(res)
      setPromoMessage(res.message)
    } catch (cause) {
      setAppliedPromo(null)
      setPromoMessage(cause instanceof Error ? cause.message : 'Kode promo tidak valid.')
    } finally {
      setPromoBusy(false)
    }
  }

  async function handleSubmitOrder(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (submitting || cart.length === 0) return

    const trimmedName = customerName.trim()
    if (!trimmedName) {
      setCheckoutError('Nama pelanggan wajib diisi sebelum menyimpan pesanan.')
      return
    }
    if (cashShort) {
      setCheckoutError('Nominal uang yang diterima kurang dari total pembayaran.')
      return
    }
    if (promoMinSpendUnmet && appliedPromo?.promo) {
      setCheckoutError(
        `Promo ${appliedPromo.promo.code} membutuhkan minimal belanja ${rupiah(appliedPromo.promo.min_spend)}.`,
      )
      return
    }

    const shouldConfirmNow = paymentMethod !== 'cash' ? true : confirmImmediately
    const printPopup = shouldConfirmNow ? window.open('', '_blank', 'width=460,height=800') : null

    setSubmitting(true)
    setCheckoutError('')
    onError('')
    try {
      const items = cart.map((line) => {
        if (line.kind === 'bundle') {
          return {
            bundle_id: line.bundle.id,
            quantity: line.quantity,
          }
        }
        return {
          product_id: line.product.id,
          quantity: line.quantity,
          ...(line.selectedOptions ? { selected_options: line.selectedOptions } : {}),
          ...(line.addons.length > 0 ? { addon_ids: line.addons.map((a) => a.id) } : {}),
        }
      })

      const result = await createCashierWalkinOrder(
        {
          customer_name: trimmedName,
          ...(customerPhone.trim() ? { customer_phone: customerPhone.trim() } : {}),
          payment_method: paymentMethod,
          confirm_immediately: shouldConfirmNow,
          ...(appliedPromo?.valid && appliedPromo.promo
            ? { promo_code: appliedPromo.promo.code }
            : {}),
          items,
        },
        idempotencyKeyRef.current,
      )

      idempotencyKeyRef.current = generateUUID()
      setCheckoutOpen(false)
      setCart([])
      setCustomerName('')
      setCustomerPhone('')
      setCashReceivedInput('')
      setAppliedPromo(null)
      setPromoCodeInput('')
      setPromoMessage('')
      setShowPromoInput(false)
      onOrderCreated(result.order, printPopup, result.message)
    } catch (cause) {
      printPopup?.close()
      const msg = cause instanceof Error ? cause.message : 'Pesanan walk-in gagal dibuat.'
      setCheckoutError(msg)
      onError(msg)
    } finally {
      setSubmitting(false)
    }
  }

  const modalSelectedAddons = customizingProduct
    ? (customizingProduct.addons ?? []).filter(
        (addon) => modalAddonIds.includes(addon.id) && addon.is_available,
      )
    : []
  const modalUnitPrice = customizingProduct
    ? computeUnitPrice(customizingProduct.price, modalSelectedAddons)
    : 0

  return (
    <div className="cashier-pos-layout">
      <section className="cashier-pos-catalog" aria-label="Pilih menu walk-in">
        <div className="pos-catalog-head">
          <div>
            <h2>Pilih Menu</h2>
            <p>Ketuk menu untuk menambah ke pesanan pelanggan.</p>
          </div>
          <button
            type="button"
            className="pos-refresh-btn"
            onClick={onReloadCatalog}
            aria-label="Muat ulang katalog"
            title="Muat ulang katalog"
          >
            <RefreshIcon />
            <span>Segarkan</span>
          </button>
        </div>

        <label className="cashier-search pos-search">
          <span className="pos-search-icon">
            <SearchIcon />
          </span>
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama kopi, makanan, atau paket..."
          />
          {search && (
            <button
              type="button"
              className="pos-search-clear"
              aria-label="Bersihkan pencarian"
              onClick={() => setSearch('')}
            >
              ×
            </button>
          )}
        </label>

        <div className="pos-category-row">
          <button
            type="button"
            className={categoryFilter === 'ALL' ? 'active' : ''}
            onClick={() => setCategoryFilter('ALL')}
          >
            Semua
          </button>
          {topCategories.map((cat) => (
            <button
              key={cat.id}
              type="button"
              className={categoryFilter === cat.id ? 'active' : ''}
              onClick={() => setCategoryFilter(cat.id)}
            >
              {cat.name}
            </button>
          ))}
          {bundles.some((b) => b.is_active) && (
            <button
              type="button"
              className={categoryFilter === 'BUNDLES' ? 'active' : ''}
              onClick={() => setCategoryFilter('BUNDLES')}
            >
              Paket Menu
            </button>
          )}
        </div>

        {loadingProducts ? (
          <div className="cashier-empty">
            <span className="cashier-spinner" />
            Memuat daftar menu…
          </div>
        ) : filteredProducts.length === 0 && filteredBundles.length === 0 ? (
          <div className="cashier-empty">
            <strong>Menu tidak ditemukan</strong>
            <p>Coba pilih kategori lain atau ubah kata kunci pencarian.</p>
          </div>
        ) : (
          <div className="pos-catalog-scroll">
            {filteredProducts.length > 0 && (
              <div className="pos-menu-grid">
                {filteredProducts.map((product) => {
                  const qtyInCart = productCartQty.get(product.id) ?? 0
                  const hasCustom =
                    (product.option_groups?.length ?? 0) > 0 || (product.addons?.length ?? 0) > 0
                  return (
                    <button
                      type="button"
                      key={`pos-prod-${product.id}`}
                      className={`pos-menu-card ${!product.is_available ? 'unavailable' : ''} ${qtyInCart > 0 ? 'in-cart' : ''}`}
                      disabled={!product.is_available}
                      onClick={() => handleSelectProduct(product)}
                    >
                      <div className="pos-menu-thumb">
                        {product.image_path ? (
                          <img
                            src={resolveMediaUrl(product.image_path)}
                            alt={product.name}
                            onError={(e) => {
                              const img = e.currentTarget as HTMLImageElement
                              img.style.display = 'none'
                              const fb = img.nextElementSibling as HTMLElement | null
                              if (fb) fb.style.display = 'inline-flex'
                            }}
                          />
                        ) : null}
                        <span
                          className="pos-thumb-fallback"
                          style={{ display: product.image_path ? 'none' : 'inline-flex' }}
                        >
                          <ItemFallbackIcon
                            type={product.item_type === 'food' ? 'food' : 'drink'}
                          />
                        </span>
                        {qtyInCart > 0 && <em className="pos-qty-badge">{qtyInCart}×</em>}
                      </div>
                      <div className="pos-menu-body">
                        <span className="pos-card-cat">
                          {product.category?.name ?? preparationGroupLabel(product.item_type)}
                        </span>
                        <strong>{product.name}</strong>
                        <div className="pos-menu-foot">
                          <b>{rupiah(product.price)}</b>
                          {!product.is_available ? (
                            <span className="pos-tag soldout">Habis</span>
                          ) : hasCustom ? (
                            <span className="pos-tag custom">Pilih Opsi</span>
                          ) : (
                            <span className="pos-tag add">+ Tambah</span>
                          )}
                        </div>
                      </div>
                    </button>
                  )
                })}
              </div>
            )}

            {filteredBundles.length > 0 && (
              <div className="pos-bundle-section">
                <h3 className="pos-section-heading">Paket Menu</h3>
                <div className="pos-menu-grid">
                  {filteredBundles.map((bundle) => {
                    const available = isBundleAvailableNow(bundle)
                    const qtyInCart = bundleCartQty.get(bundle.id) ?? 0
                    return (
                      <button
                        type="button"
                        key={`pos-bundle-${bundle.id}`}
                        className={`pos-menu-card ${!available ? 'unavailable' : ''} ${qtyInCart > 0 ? 'in-cart' : ''}`}
                        disabled={!available}
                        onClick={() => available && addBundleToCart(bundle)}
                      >
                        <div className="pos-menu-thumb">
                          {bundle.image_path ? (
                            <img
                              src={resolveMediaUrl(bundle.image_path)}
                              alt={bundle.name}
                              onError={(e) => {
                                const img = e.currentTarget as HTMLImageElement
                                img.style.display = 'none'
                                const fb = img.nextElementSibling as HTMLElement | null
                                if (fb) fb.style.display = 'inline-flex'
                              }}
                            />
                          ) : null}
                          <span
                            className="pos-thumb-fallback"
                            style={{ display: bundle.image_path ? 'none' : 'inline-flex' }}
                          >
                            <ItemFallbackIcon type="bundle" />
                          </span>
                          {qtyInCart > 0 && <em className="pos-qty-badge">{qtyInCart}×</em>}
                        </div>
                        <div className="pos-menu-body">
                          <span className="pos-card-cat">
                            {bundle.category?.name ?? 'Paket Menu'}
                          </span>
                          <strong>{bundle.name}</strong>
                          {bundle.components && bundle.components.length > 0 && (
                            <small className="pos-bundle-desc">
                              {bundle.components
                                .map((c) => `${c.quantity}× ${c.product?.name ?? 'Item'}`)
                                .join(', ')}
                            </small>
                          )}
                          <div className="pos-menu-foot">
                            <b>{rupiah(bundle.price)}</b>
                            {!available ? (
                              <span className="pos-tag soldout">Habis</span>
                            ) : (
                              <span className="pos-tag add">+ Tambah</span>
                            )}
                          </div>
                        </div>
                      </button>
                    )
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* Clean, Spacious Order Summary Panel (Step 1) */}
      <aside className="cashier-pos-cart" aria-label="Ringkasan pesanan walk-in">
        <div className="pos-cart-head">
          <div className="pos-cart-title">
            <h2>Pesanan Walk-in</h2>
            <span className="pos-item-pill">{totalItemsCount} item</span>
          </div>
          {cart.length > 0 && (
            <button type="button" className="pos-clear-btn" onClick={clearCart}>
              Kosongkan
            </button>
          )}
        </div>

        <div className="pos-cart-items">
          {cart.length === 0 ? (
            <div className="pos-cart-empty">
              <div className="pos-empty-icon">
                <ItemFallbackIcon type="drink" />
              </div>
              <strong>Belum ada menu dipilih</strong>
              <p>Ketuk menu di sebelah kiri untuk memasukkannya ke daftar pesanan.</p>
            </div>
          ) : (
            cart.map((line) => (
              <div className="pos-cart-line" key={line.key}>
                <div className="pos-cart-line-top">
                  <div className="pos-cart-line-info">
                    <strong>
                      {line.kind === 'product' ? line.product.name : line.bundle.name}
                    </strong>
                    <span className="pos-unit-price">{rupiah(line.unitPrice)} / item</span>
                    {line.noteLines.length > 0 && (
                      <div className="pos-line-notes">
                        <span className="pos-notes-label">Catatan:</span>
                        {line.noteLines.map((note, idx) => (
                          <span key={idx}>{note}</span>
                        ))}
                      </div>
                    )}
                  </div>
                  <b className="pos-line-total">{rupiah(line.unitPrice * line.quantity)}</b>
                </div>

                <div className="pos-cart-line-actions">
                  <div className="pos-qty-stepper">
                    <button
                      type="button"
                      aria-label="Kurangi jumlah"
                      onClick={() => updateLineQty(line.key, -1)}
                    >
                      −
                    </button>
                    <span>{line.quantity}</span>
                    <button
                      type="button"
                      aria-label="Tambah jumlah"
                      onClick={() => updateLineQty(line.key, 1)}
                    >
                      +
                    </button>
                  </div>
                  <button
                    type="button"
                    className="pos-remove-line"
                    onClick={() => removeLine(line.key)}
                    aria-label="Hapus item"
                  >
                    <TrashIcon />
                    <span>Hapus</span>
                  </button>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="pos-cart-footer">
          <div className="pos-summary-lines">
            <div className="pos-summary-row">
              <span>Subtotal ({totalItemsCount} item)</span>
              <span>{rupiah(subtotal)}</span>
            </div>
            {discountAmount > 0 && (
              <div className="pos-summary-row discount">
                <span>Diskon ({appliedPromo?.promo?.code})</span>
                <span>−{rupiah(discountAmount)}</span>
              </div>
            )}
            <div className="pos-summary-total">
              <strong>Total</strong>
              <strong>{rupiah(grandTotal)}</strong>
            </div>
          </div>

          <button
            type="button"
            className="cashier-button primary wide pos-checkout-cta"
            disabled={cart.length === 0}
            onClick={openCheckoutModal}
          >
            {cart.length === 0
              ? 'Pilih Menu Terlebih Dahulu'
              : `Lanjut ke Pembayaran · ${rupiah(grandTotal)}`}
          </button>
        </div>
      </aside>

      {/* Modal 1: Item Variant & Extra Customization */}
      {customizingProduct && (
        <div
          className="pos-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Pilih opsi untuk ${customizingProduct.name}`}
          onClick={() => setCustomizingProduct(null)}
        >
          <div className="pos-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-head">
              <div>
                <span className="pos-card-cat">
                  {customizingProduct.category?.name ??
                    preparationGroupLabel(customizingProduct.item_type)}
                </span>
                <h3>{customizingProduct.name}</h3>
                <b>{rupiah(customizingProduct.price)}</b>
              </div>
              <button
                type="button"
                className="pos-modal-close"
                aria-label="Tutup"
                onClick={() => setCustomizingProduct(null)}
              >
                ×
              </button>
            </div>

            <div className="pos-modal-body">
              {(customizingProduct.option_groups ?? []).map((group) => (
                <div className="pos-option-group" key={group.name}>
                  <span className="pos-option-label">{group.name}</span>
                  <div className="pos-option-pills">
                    {group.options.map((opt) => (
                      <button
                        type="button"
                        key={opt}
                        className={modalOptions[group.name] === opt ? 'selected' : ''}
                        onClick={() =>
                          setModalOptions((prev) => ({ ...prev, [group.name]: opt }))
                        }
                      >
                        {opt}
                      </button>
                    ))}
                  </div>
                </div>
              ))}

              {(customizingProduct.addons?.length ?? 0) > 0 && (
                <div className="pos-option-group">
                  <span className="pos-option-label">Tambahan / Extra (Opsional)</span>
                  <div className="pos-addon-list">
                    {(customizingProduct.addons ?? []).map((addon) => {
                      const checked = modalAddonIds.includes(addon.id)
                      return (
                        <button
                          type="button"
                          key={addon.id}
                          disabled={!addon.is_available}
                          className={`pos-addon-item ${checked ? 'selected' : ''} ${!addon.is_available ? 'soldout' : ''}`}
                          onClick={() => handleToggleModalAddon(addon.id)}
                        >
                          <span className="pos-addon-check">{checked ? '✓' : ''}</span>
                          <span className="pos-addon-name">
                            {addon.name}
                            {!addon.is_available && <em> (Habis)</em>}
                          </span>
                          <b>+{rupiah(addon.price)}</b>
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="pos-modal-foot">
              <div className="pos-qty-stepper large">
                <button
                  type="button"
                  aria-label="Kurangi jumlah"
                  onClick={() => setModalQty((q) => Math.max(1, q - 1))}
                >
                  −
                </button>
                <span>{modalQty}</span>
                <button
                  type="button"
                  aria-label="Tambah jumlah"
                  onClick={() => setModalQty((q) => Math.min(30, q + 1))}
                >
                  +
                </button>
              </div>
              <button
                type="button"
                className="cashier-button primary pos-modal-confirm"
                onClick={handleConfirmModal}
              >
                Tambah ke Pesanan · {rupiah(modalUnitPrice * modalQty)}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal 2: Step-by-step Customer & Payment Modal */}
      {checkoutOpen && (
        <div
          className="pos-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Pembayaran pesanan walk-in"
          onClick={() => !submitting && setCheckoutOpen(false)}
        >
          <div className="pos-modal pos-checkout-modal" onClick={(e) => e.stopPropagation()}>
            <div className="pos-modal-head">
              <div>
                <span className="pos-card-cat">KONFIRMASI PESANAN WALK-IN</span>
                <h3>Data Pelanggan &amp; Pembayaran</h3>
              </div>
              <button
                type="button"
                className="pos-modal-close"
                aria-label="Tutup"
                disabled={submitting}
                onClick={() => setCheckoutOpen(false)}
              >
                ×
              </button>
            </div>

            <form onSubmit={handleSubmitOrder} className="pos-checkout-form">
              <div className="pos-modal-body pos-checkout-body">
                {checkoutError && (
                  <div className="pos-modal-error" role="alert">
                    {checkoutError}
                  </div>
                )}

                {/* Section 1: Customer */}
                <section className="pos-checkout-section">
                  <div className="pos-section-title-row">
                    <h4>1. Info Pelanggan</h4>
                    <button
                      type="button"
                      className="pos-quick-fill"
                      onClick={() => setCustomerName('Pelanggan Walk-in')}
                    >
                      Isi Cepat “Walk-in”
                    </button>
                  </div>
                  <div className="pos-two-col">
                    <label className="pos-field">
                      <span>Nama Pelanggan *</span>
                      <input
                        type="text"
                        required
                        autoFocus
                        maxLength={160}
                        value={customerName}
                        onChange={(e) => setCustomerName(e.target.value)}
                        placeholder="Cth: Budi / Meja 3"
                      />
                    </label>
                    <label className="pos-field">
                      <span>No. HP (Opsional)</span>
                      <input
                        type="tel"
                        maxLength={32}
                        value={customerPhone}
                        onChange={(e) => setCustomerPhone(e.target.value)}
                        placeholder="08xxxxxxxxxx"
                      />
                    </label>
                  </div>
                </section>

                {/* Section 2: Payment Method */}
                <section className="pos-checkout-section">
                  <h4>2. Metode Pembayaran</h4>
                  <div className="pos-payment-methods">
                    {[
                      { id: 'cash' as const, label: 'Tunai', desc: 'Bayar uang cash' },
                      { id: 'qris' as const, label: 'QRIS Kasir', desc: 'Scan QR di meja kasir' },
                      { id: 'edc' as const, label: 'EDC / Debit', desc: 'Gesek atau transfer' },
                    ].map((method) => (
                      <button
                        key={method.id}
                        type="button"
                        className={`pos-pay-card ${paymentMethod === method.id ? 'active' : ''}`}
                        onClick={() => {
                          setPaymentMethod(method.id)
                          if (method.id !== 'cash') {
                            setConfirmImmediately(true)
                          }
                        }}
                      >
                        <strong>{method.label}</strong>
                        <small>{method.desc}</small>
                      </button>
                    ))}
                  </div>

                  {paymentMethod === 'cash' ? (
                    <div className="pos-cash-panel">
                      <div className="pos-status-choice">
                        <button
                          type="button"
                          className={confirmImmediately ? 'active' : ''}
                          onClick={() => setConfirmImmediately(true)}
                        >
                          <strong>Sudah Dibayar (Lunas)</strong>
                          <small>Langsung diproses &amp; cetak struk</small>
                        </button>
                        <button
                          type="button"
                          className={!confirmImmediately ? 'active' : ''}
                          onClick={() => setConfirmImmediately(false)}
                        >
                          <strong>Bayar Nanti</strong>
                          <small>Simpan ke antrean belum bayar</small>
                        </button>
                      </div>

                      {confirmImmediately && (
                        <div className="pos-change-calc">
                          <label className="pos-field">
                            <span>Uang Diterima (Opsional untuk hitung kembalian)</span>
                            <input
                              type="text"
                              inputMode="numeric"
                              value={cashReceivedInput}
                              onChange={(e) =>
                                setCashReceivedInput(e.target.value.replace(/[^\d]/g, ''))
                              }
                              placeholder={`Kosongkan jika uang pas (${rupiah(grandTotal)})`}
                            />
                          </label>
                          <div className="pos-quick-cash">
                            <button
                              type="button"
                              onClick={() => setCashReceivedInput(String(grandTotal))}
                            >
                              Uang Pas
                            </button>
                            <button type="button" onClick={() => setCashReceivedInput('20000')}>
                              Rp 20.000
                            </button>
                            <button type="button" onClick={() => setCashReceivedInput('50000')}>
                              Rp 50.000
                            </button>
                            <button type="button" onClick={() => setCashReceivedInput('100000')}>
                              Rp 100.000
                            </button>
                          </div>
                          {cashChange !== null && (
                            <div className="pos-change-result ok">
                              <span>Kembalian untuk pelanggan</span>
                              <strong>{rupiah(cashChange)}</strong>
                            </div>
                          )}
                          {cashShort && parsedCashReceived !== null && (
                            <div className="pos-change-result warn">
                              <span>Uang kurang</span>
                              <strong>−{rupiah(grandTotal - parsedCashReceived)}</strong>
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  ) : (
                    <div className="pos-cashless-box">
                      Pastikan transaksi {paymentMethod.toUpperCase()} di kasir sudah berhasil
                      sebelum menekan tombol konfirmasi.
                    </div>
                  )}
                </section>

                {/* Section 3: Collapsible Promo */}
                <section className="pos-checkout-section">
                  {!showPromoInput && !appliedPromo?.valid ? (
                    <button
                      type="button"
                      className="pos-promo-toggle"
                      onClick={() => setShowPromoInput(true)}
                    >
                      + Punya kode promo?
                    </button>
                  ) : (
                    <div className="pos-promo-box">
                      <div className="pos-section-title-row">
                        <h4>Kode Promo</h4>
                        {!appliedPromo?.valid && (
                          <button
                            type="button"
                            className="pos-quick-fill"
                            onClick={() => {
                              setShowPromoInput(false)
                              setPromoCodeInput('')
                              setPromoMessage('')
                            }}
                          >
                            Tutup
                          </button>
                        )}
                      </div>
                      <div className="pos-promo-row">
                        <input
                          type="text"
                          value={promoCodeInput}
                          onChange={(e) => setPromoCodeInput(e.target.value.toUpperCase())}
                          placeholder="Masukkan kode promo"
                          aria-label="Kode promo"
                        />
                        {appliedPromo?.valid ? (
                          <button
                            type="button"
                            className="cashier-button outline compact"
                            onClick={() => {
                              setAppliedPromo(null)
                              setPromoCodeInput('')
                              setPromoMessage('')
                            }}
                          >
                            Hapus
                          </button>
                        ) : (
                          <button
                            type="button"
                            className="cashier-button outline compact"
                            disabled={promoBusy || !promoCodeInput.trim()}
                            onClick={() => void handleApplyPromo()}
                          >
                            {promoBusy ? 'Cek…' : 'Terapkan'}
                          </button>
                        )}
                      </div>
                      {promoMessage && (
                        <small className={appliedPromo?.valid ? 'pos-promo-ok' : 'pos-promo-err'}>
                          {promoMessage}
                        </small>
                      )}
                      {promoMinSpendUnmet && appliedPromo?.promo && (
                        <small className="pos-promo-err">
                          Minimal belanja promo {appliedPromo.promo.code} adalah{' '}
                          {rupiah(appliedPromo.promo.min_spend)}.
                        </small>
                      )}
                    </div>
                  )}
                </section>
              </div>

              <div className="pos-checkout-foot">
                <div className="pos-checkout-total-bar">
                  <div>
                    <small>Total Tagihan ({totalItemsCount} item)</small>
                    <strong>{rupiah(grandTotal)}</strong>
                  </div>
                  {discountAmount > 0 && (
                    <span className="pos-discount-pill">Hemat {rupiah(discountAmount)}</span>
                  )}
                </div>

                <div className="pos-checkout-actions">
                  <button
                    type="button"
                    className="cashier-button outline"
                    disabled={submitting}
                    onClick={() => setCheckoutOpen(false)}
                  >
                    ← Kembali
                  </button>
                  <button
                    type="submit"
                    className="cashier-button primary pos-confirm-btn"
                    disabled={submitting || cashShort || promoMinSpendUnmet}
                  >
                    {submitting
                      ? 'Menyimpan…'
                      : paymentMethod === 'cash' && !confirmImmediately
                        ? 'Simpan ke Antrean Tunai'
                        : 'Konfirmasi & Cetak Struk + KOT'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  )
}
