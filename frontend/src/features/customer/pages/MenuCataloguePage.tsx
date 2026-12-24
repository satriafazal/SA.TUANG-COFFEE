import { useEffect, useMemo, useState } from 'react'
import type { CustomerMode } from '../components/CustomerHeader'
import type { Category, CustomerBundle, Product } from '../../../types'
import { rupiah } from '../../../utils/formatters'
import { resolveMediaUrl } from '../../../utils/media'
import type { CartAction, CartLine } from '../components/CartDrawer'
import { ProductDetailModal, type SelectedMenuItem } from '../components/ProductDetailModal'

interface MenuCataloguePageProps {
  sessionMode: CustomerMode
  isViewOnly?: boolean
  onStartOrder?: () => void
  onLoginMember?: () => void
  itemCount: number
  cart?: Record<string, CartLine>
  category?: string
  setCategory?: (cat: string) => void
  query: string
  setQuery: (q: string) => void
  categories: Category[]
  filtered?: Product[]
  products?: Product[]
  bundles?: CustomerBundle[]
  loading: boolean
  loadError: string
  setGuestOfferOpen: (open: boolean) => void
  setCartOpen: (open: boolean) => void
  dispatch: (action: CartAction) => void
  onAddToCart?: (item: {
    name: string
    price: number
    image_path?: string | null
  }) => void
  onDetailOpenChange?: (open: boolean) => void
}

export function MenuCataloguePage({
  sessionMode,
  isViewOnly = false,
  onStartOrder,
  onLoginMember,
  itemCount: _itemCount,
  cart = {},
  category: _category,
  setCategory: _setCategory,
  query,
  setQuery,
  categories,
  filtered,
  products = [],
  bundles = [],
  loading,
  loadError,
  setGuestOfferOpen,
  setCartOpen: _setCartOpen,
  dispatch,
  onAddToCart,
  onDetailOpenChange,
}: MenuCataloguePageProps) {
  const [activeParentId, setActiveParentId] = useState<number | 'all' | 'bundles'>('all')
  const [subCategory, setSubCategory] = useState<string>('semua')
  const [selectedItem, setSelectedItem] = useState<SelectedMenuItem | null>(null)

  useEffect(() => {
    return () => {
      onDetailOpenChange?.(false)
    }
  }, [onDetailOpenChange])

  function openItemDetail(item: SelectedMenuItem) {
    setSelectedItem(item)
    onDetailOpenChange?.(true)
  }

  function closeItemDetail() {
    setSelectedItem(null)
    onDetailOpenChange?.(false)
  }

  const rawProducts = useMemo(
    () => (products.length ? products : (filtered ?? [])),
    [products, filtered],
  )

  const parentCategories = useMemo(() => {
    const parents = categories.filter((c) => !c.parent_id)
    if (parents.length > 0) return parents

    const hasDrink = categories.some((c) => c.item_type === 'drink')
    const hasFood = categories.some((c) => c.item_type === 'food')
    const synthetic: Category[] = []
    if (hasDrink) synthetic.push({ id: -1, name: 'Minuman', slug: 'minuman', item_type: 'drink' })
    if (hasFood) synthetic.push({ id: -2, name: 'Makanan', slug: 'makanan', item_type: 'food' })
    return synthetic
  }, [categories])

  const relevantSubCategories = useMemo(() => {
    if (activeParentId === 'bundles') {
      const bundleCatIds = new Set(bundles.map((b) => b.category_id).filter(Boolean))
      return categories.filter((c) => bundleCatIds.has(c.id))
    }
    if (activeParentId === 'all') {
      const subs = categories.filter((c) => Boolean(c.parent_id))
      return subs.length ? subs : categories
    }
    return categories.filter((c) => c.parent_id === activeParentId)
  }, [activeParentId, categories, bundles])

  const parentCounts = useMemo(() => {
    const counts: Record<string | number, number> = {
      all: rawProducts.length + bundles.length,
      bundles: bundles.length,
    }
    parentCategories.forEach((p) => {
      const prodCount = rawProducts.filter((prod) => {
        if (prod.category_id === p.id) return true
        if (prod.category?.parent_id === p.id) return true
        if (p.id < 0 && p.item_type && prod.item_type === p.item_type) return true
        return false
      }).length
      const bundleCount = bundles.filter((b) => {
        if (b.category_id === p.id) return true
        if (b.category?.parent_id === p.id) return true
        return false
      }).length
      counts[p.id] = prodCount + bundleCount
    })
    return counts
  }, [parentCategories, rawProducts, bundles])

  const displayedBundles = useMemo(() => {
    const filteredBundles = bundles.filter((bundle) => {
      if (activeParentId !== 'all' && activeParentId !== 'bundles') {
        const matchesCategory =
          bundle.category_id === activeParentId || bundle.category?.parent_id === activeParentId
        if (!matchesCategory) return false
      }
      if (subCategory !== 'semua') {
        const itemCatSlug = (bundle.category?.slug ?? '').toLowerCase()
        if (itemCatSlug !== subCategory.toLowerCase()) return false
      }
      if (query.trim()) {
        const compNames = bundle.components?.map((c) => c.product?.name ?? '').join(' ') ?? ''
        const match = `${bundle.name} ${bundle.description ?? ''} ${compNames}`
          .toLowerCase()
          .includes(query.trim().toLowerCase())
        if (!match) return false
      }
      return true
    })

    return [...filteredBundles].sort((a, b) => {
      const availA =
        a.is_active &&
        (!a.components ||
          a.components.every(
            (c) =>
              Boolean(c.product) &&
              c.product!.is_active !== false &&
              c.product!.is_available !== false &&
              !c.product!.deleted_at,
          ))
      const availB =
        b.is_active &&
        (!b.components ||
          b.components.every(
            (c) =>
              Boolean(c.product) &&
              c.product!.is_active !== false &&
              c.product!.is_available !== false &&
              !c.product!.deleted_at,
          ))
      if (availA !== availB) return availA ? -1 : 1
      return a.name.localeCompare(b.name, 'id')
    })
  }, [bundles, activeParentId, subCategory, query])

  const displayedProducts = useMemo(() => {
    if (activeParentId === 'bundles') return []

    const filteredProds = rawProducts.filter((product) => {
      if (activeParentId !== 'all') {
        const parent = parentCategories.find((p) => p.id === activeParentId)
        const matchesParent =
          product.category_id === activeParentId ||
          product.category?.parent_id === activeParentId ||
          (parent && parent.id < 0 && parent.item_type && product.item_type === parent.item_type)
        if (!matchesParent) return false
      }
      if (subCategory !== 'semua') {
        const itemCatSlug = (product.category?.slug ?? '').toLowerCase()
        if (itemCatSlug !== subCategory.toLowerCase()) return false
      }
      if (query.trim()) {
        const match = `${product.name} ${product.description ?? ''}`
          .toLowerCase()
          .includes(query.trim().toLowerCase())
        if (!match) return false
      }
      return true
    })

    return [...filteredProds].sort((a, b) => {
      if (a.is_available !== b.is_available) return a.is_available ? -1 : 1
      return a.name.localeCompare(b.name, 'id')
    })
  }, [rawProducts, activeParentId, parentCategories, subCategory, query])

  const productSections = useMemo(() => {
    const groups = new Map<string, Product[]>()
    for (const product of displayedProducts) {
      const sectionName =
        product.category?.name ??
        (product.item_type === 'drink' ? 'Minuman' : 'Makanan')
      const existing = groups.get(sectionName)
      if (existing) existing.push(product)
      else groups.set(sectionName, [product])
    }
    return Array.from(groups.entries()).map(([title, items]) => ({ title, items }))
  }, [displayedProducts])

  const totalVisibleItems = displayedProducts.length + displayedBundles.length

  const productTotalQtyMap = useMemo(() => {
    const map = new Map<number, number>()
    for (const line of Object.values(cart)) {
      if (line.product_id) {
        map.set(line.product_id, (map.get(line.product_id) ?? 0) + line.quantity)
      }
    }
    return map
  }, [cart])

  function handleParentTabChange(id: number | 'all' | 'bundles') {
    setActiveParentId(id)
    setSubCategory('semua')
  }

  function isBundleAvailable(bundle: CustomerBundle) {
    return (
      bundle.is_active &&
      (!bundle.components ||
        bundle.components.every(
          (c) =>
            Boolean(c.product) &&
            c.product!.is_active !== false &&
            c.product!.is_available !== false &&
            !c.product!.deleted_at,
        ))
    )
  }

  const liveSelectedItem = useMemo<SelectedMenuItem | null>(() => {
    if (!selectedItem) return null
    if (selectedItem.kind === 'bundle') {
      const freshBundle = bundles.find((b) => b.id === selectedItem.bundle.id)
      return freshBundle ? { ...selectedItem, bundle: freshBundle } : selectedItem
    }
    const freshProduct = rawProducts.find((p) => p.id === selectedItem.product.id)
    return freshProduct ? { ...selectedItem, product: freshProduct } : selectedItem
  }, [selectedItem, rawProducts, bundles])

  const selectedCartLine =
    liveSelectedItem?.kind === 'bundle'
      ? cart[`b-${liveSelectedItem.bundle.id}`]
      : liveSelectedItem?.kind === 'product' &&
          !(liveSelectedItem.product.option_groups && liveSelectedItem.product.option_groups.length > 0) &&
          !(liveSelectedItem.product.addons && liveSelectedItem.product.addons.length > 0)
      ? cart[`p-${liveSelectedItem.product.id}`]
      : undefined
  const selectedAvailable = liveSelectedItem
    ? liveSelectedItem.kind === 'bundle'
      ? isBundleAvailable(liveSelectedItem.bundle)
      : liveSelectedItem.product.is_available
    : true

  return (
    <section className="catalogue-page">
      <div className="catalogue-heading catalogue-heading-compact">
        <div>
          <span className="eyebrow">
            {isViewOnly
              ? 'KATALOG MENU · SA.TUANG BANJAR WIJAYA'
              : sessionMode === 'member'
              ? 'PEMESANAN MEMBER · BANJAR WIJAYA'
              : 'MENU PEMESANAN · BANJAR WIJAYA'}
          </span>
          <h1>
            Pilih yang <em>kamu suka.</em>
          </h1>
          <p>
            {isViewOnly
              ? 'Temukan ragam minuman dan sajian SA.TUANG. Klik tombol Pesan untuk mulai memesan.'
              : sessionMode === 'member'
              ? 'Ketuk menu untuk lihat detail & pilihan pesanan, atau tekan + untuk memesan.'
              : 'Pesan langsung tanpa akun, atau masuk Member untuk kumpulkan poin.'}
          </p>
        </div>
        <div className="catalogue-actions">
          {isViewOnly ? (
            <button
              className="button button-accent"
              onClick={onStartOrder}
            >
              Mulai Pesan <span>↗</span>
            </button>
          ) : sessionMode === 'guest' ? (
            <button
              className="text-button"
              onClick={() => (onLoginMember ? onLoginMember() : setGuestOfferOpen(true))}
            >
              Masuk / Daftar Member
            </button>
          ) : null}
        </div>
      </div>

      <section className="menu-section order-menu-section">
        <div className="sticky-menu-toolbar">
          <div className="toolbar-search-row">
            <div className="catalogue-main-tabs" role="tablist" aria-label="Kategori Utama Menu">
              <button
                type="button"
                role="tab"
                aria-selected={activeParentId === 'all'}
                className={`main-tab-button ${activeParentId === 'all' ? 'active' : ''}`}
                onClick={() => handleParentTabChange('all')}
              >
                <span>Semua Menu</span>
                <span className="tab-count">{parentCounts.all ?? 0}</span>
              </button>

              {parentCategories.map((parent) => (
                <button
                  key={parent.id}
                  type="button"
                  role="tab"
                  aria-selected={activeParentId === parent.id}
                  className={`main-tab-button ${activeParentId === parent.id ? 'active' : ''}`}
                  onClick={() => handleParentTabChange(parent.id)}
                >
                  <span>{parent.name}</span>
                  <span className="tab-count">{parentCounts[parent.id] ?? 0}</span>
                </button>
              ))}

              <button
                type="button"
                role="tab"
                aria-selected={activeParentId === 'bundles'}
                className={`main-tab-button ${activeParentId === 'bundles' ? 'active' : ''}`}
                onClick={() => handleParentTabChange('bundles')}
              >
                <span>Paket Menu</span>
                <span className="tab-count">{parentCounts.bundles ?? 0}</span>
              </button>
            </div>

            <label className="search-box">
              <span aria-hidden="true">⌕</span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Cari minuman atau makanan"
                aria-label="Cari menu"
              />
            </label>
          </div>

          {relevantSubCategories.length > 0 && (
            <div className="catalogue-sub-chips" aria-label="Filter Sub-Kategori">
              <button
                type="button"
                className={`sub-chip-button ${subCategory === 'semua' ? 'active' : ''}`}
                onClick={() => setSubCategory('semua')}
              >
                {activeParentId === 'all'
                  ? 'Semua Menu'
                  : `Semua ${parentCategories.find((p) => p.id === activeParentId)?.name ?? ''}`}
              </button>

              {relevantSubCategories.map((cat) => (
                <button
                  key={cat.id}
                  type="button"
                  className={`sub-chip-button ${subCategory === cat.slug ? 'active' : ''}`}
                  onClick={() => setSubCategory(cat.slug)}
                >
                  {cat.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {loading ? (
          <div className="notice">Menyiapkan daftar menu…</div>
        ) : loadError ? (
          <div className="notice error">
            <strong>Menu belum bisa dimuat.</strong>
            <span>{loadError}</span>
            <button
              className="text-button"
              onClick={() => location.reload()}
            >
              Coba lagi
            </button>
          </div>
        ) : totalVisibleItems > 0 ? (
          <div className="catalogue-sections-stack">
            {displayedBundles.length > 0 && (
              <div className="catalogue-section">
                <div className="catalogue-section-title">
                  <span>Paket Menu</span>
                  <small>{displayedBundles.length} MENU</small>
                </div>
                <div className="product-grid">
                  {displayedBundles.map((bundle, index) => {
                    const isAvailable = isBundleAvailable(bundle)
                    const key = `b-${bundle.id}`
                    const qty = cart[key]?.quantity ?? 0

                    return (
                      <article
                        className={`product-card bundle-card ${!isAvailable ? 'unavailable' : ''}`}
                        key={key}
                        onClick={() =>
                          openItemDetail({
                            kind: 'bundle',
                            bundle,
                            visualIndex: index + 3,
                          })
                        }
                      >
                        <div className={`product-visual visual-${(index + 3) % 6}`}>
                          <span className="card-badge-paket">PAKET</span>
                          {!isAvailable && <span className="card-badge-soldout">STOK HABIS</span>}
                          {bundle.image_path ? (
                            <img
                              src={resolveMediaUrl(bundle.image_path)}
                              alt={bundle.name}
                              onError={(e) => {
                                const img = e.currentTarget as HTMLImageElement
                                img.style.display = 'none'
                                const icon = img.nextElementSibling as HTMLElement | null
                                if (icon) icon.style.display = 'flex'
                              }}
                            />
                          ) : null}
                          <div
                            className="product-visual-icon"
                            aria-hidden="true"
                            style={{ display: bundle.image_path ? 'none' : 'flex' }}
                          >
                            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                              <polyline points="20 12 20 22 4 22 4 12" />
                              <rect x="2" y="7" width="20" height="5" />
                              <line x1="12" y1="22" x2="12" y2="7" />
                              <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" />
                              <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
                            </svg>
                          </div>
                        </div>
                        <div className="product-info">
                          <h3>{bundle.name}</h3>
                          <div className="product-buy">
                            <strong>{rupiah(bundle.price)}</strong>
                            {isViewOnly ? (
                              <button
                                type="button"
                                className="order-cta-btn"
                                disabled={!isAvailable}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onStartOrder?.()
                                }}
                              >
                                {isAvailable ? 'Pesan ↗' : 'Stok Habis'}
                              </button>
                            ) : !isAvailable ? (
                              <button type="button" className="add-button" disabled>
                                Stok Habis
                              </button>
                            ) : qty > 0 ? (
                              <div
                                className="inline-stepper"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    dispatch({ type: 'quantity', key, quantity: qty - 1 })
                                  }
                                  aria-label={`Kurangi ${bundle.name}`}
                                >
                                  −
                                </button>
                                <span>{qty}</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    dispatch({ type: 'quantity', key, quantity: qty + 1 })
                                    onAddToCart?.({
                                      name: bundle.name,
                                      price: Number(bundle.price),
                                      image_path: bundle.image_path,
                                    })
                                  }}
                                  aria-label={`Tambah ${bundle.name}`}
                                >
                                  +
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="add-button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  dispatch({ type: 'add_bundle', bundle })
                                  onAddToCart?.({
                                    name: bundle.name,
                                    price: Number(bundle.price),
                                    image_path: bundle.image_path,
                                  })
                                }}
                                aria-label={`Tambah ${bundle.name} ke keranjang`}
                              >
                                +
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              </div>
            )}

            {productSections.map((section) => (
              <div className="catalogue-section" key={section.title}>
                <div className="catalogue-section-title">
                  <span>{section.title}</span>
                  <small>{section.items.length} MENU</small>
                </div>
                <div className="product-grid">
                  {section.items.map((product, index) => {
                    const key = `p-${product.id}`
                    const hasCustomization =
                      Boolean(product.option_groups && product.option_groups.length > 0) ||
                      Boolean(product.addons && product.addons.length > 0)
                    const totalQty = productTotalQtyMap.get(product.id) ?? 0
                    const directQty = cart[key]?.quantity ?? 0

                    return (
                      <article
                        className={`product-card ${!product.is_available ? 'unavailable' : ''}`}
                        key={product.id}
                        onClick={() =>
                          openItemDetail({
                            kind: 'product',
                            product,
                            visualIndex: index,
                          })
                        }
                      >
                        <div className={`product-visual visual-${index % 6}`}>
                          {hasCustomization && totalQty > 0 && (
                            <span className="card-qty-badge">{totalQty}×</span>
                          )}
                          {!product.is_available && (
                            <span className="card-badge-soldout">STOK HABIS</span>
                          )}
                          {product.image_path ? (
                            <img
                              src={resolveMediaUrl(product.image_path)}
                              alt={product.name}
                              onError={(e) => {
                                const img = e.currentTarget as HTMLImageElement
                                img.style.display = 'none'
                                const icon = img.nextElementSibling as HTMLElement | null
                                if (icon) icon.style.display = 'flex'
                              }}
                            />
                          ) : null}
                          <div
                            className="product-visual-icon"
                            aria-hidden="true"
                            style={{ display: product.image_path ? 'none' : 'flex' }}
                          >
                            {product.item_type === 'food' ? (
                              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M18 8v6a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8" />
                                <path d="M4 8h16" />
                                <path d="M12 4v4" />
                                <path d="M8 4h8" />
                              </svg>
                            ) : (
                              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M18 8h1a4 4 0 0 1 0 8h-1" />
                                <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" />
                                <line x1="6" y1="1" x2="6" y2="4" />
                                <line x1="10" y1="1" x2="10" y2="4" />
                                <line x1="14" y1="1" x2="14" y2="4" />
                              </svg>
                            )}
                          </div>
                        </div>
                        <div className="product-info">
                          <h3>{product.name}</h3>
                          <div className="product-buy">
                            <strong>{rupiah(product.price)}</strong>
                            {isViewOnly ? (
                              <button
                                type="button"
                                className="order-cta-btn"
                                disabled={!product.is_available}
                                onClick={(e) => {
                                  e.stopPropagation()
                                  onStartOrder?.()
                                }}
                              >
                                {product.is_available ? 'Pesan ↗' : 'Stok Habis'}
                              </button>
                            ) : !product.is_available ? (
                              <button type="button" className="add-button" disabled>
                                Stok Habis
                              </button>
                            ) : hasCustomization ? (
                              <button
                                type="button"
                                className="add-button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  openItemDetail({
                                    kind: 'product',
                                    product,
                                    visualIndex: index,
                                  })
                                }}
                                aria-label={`Pilih pesanan ${product.name}`}
                              >
                                +
                              </button>
                            ) : directQty > 0 ? (
                              <div
                                className="inline-stepper"
                                onClick={(e) => e.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    dispatch({ type: 'quantity', key, quantity: directQty - 1 })
                                  }
                                  aria-label={`Kurangi ${product.name}`}
                                >
                                  −
                                </button>
                                <span>{directQty}</span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    dispatch({ type: 'quantity', key, quantity: directQty + 1 })
                                    onAddToCart?.({
                                      name: product.name,
                                      price: Number(product.price),
                                      image_path: product.image_path,
                                    })
                                  }}
                                  aria-label={`Tambah ${product.name}`}
                                >
                                  +
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                className="add-button"
                                onClick={(e) => {
                                  e.stopPropagation()
                                  dispatch({ type: 'add', product })
                                  onAddToCart?.({
                                    name: product.name,
                                    price: Number(product.price),
                                    image_path: product.image_path,
                                  })
                                }}
                                aria-label={`Tambah ${product.name} ke keranjang`}
                              >
                                +
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="notice">Menu belum tersedia di kategori ini.</div>
        )}

        <p className="menu-footnote">
          Harga dan ketersediaan divalidasi kembali sebelum pesanan dibuat.
        </p>
      </section>

      <ProductDetailModal
        selected={liveSelectedItem}
        existingQuantity={selectedCartLine?.quantity ?? 0}
        isAvailable={selectedAvailable}
        onClose={closeItemDetail}
        onConfirm={(qty, selectedOptions, selectedAddons) => {
          if (!liveSelectedItem || !selectedAvailable) return
          if (liveSelectedItem.kind === 'bundle') {
            dispatch({
              type: 'upsert',
              bundle: liveSelectedItem.bundle,
              quantity: qty,
            })
            onAddToCart?.({
              name: liveSelectedItem.bundle.name,
              price: Number(liveSelectedItem.bundle.price),
              image_path: liveSelectedItem.bundle.image_path,
            })
          } else if (
            (selectedOptions && Object.keys(selectedOptions).length > 0) ||
            (selectedAddons && selectedAddons.length > 0) ||
            (liveSelectedItem.product.option_groups && liveSelectedItem.product.option_groups.length > 0) ||
            (liveSelectedItem.product.addons && liveSelectedItem.product.addons.length > 0)
          ) {
            const extraSum = (selectedAddons ?? []).reduce(
              (sum, a) => sum + (Number(a.price) || 0),
              0,
            )
            dispatch({
              type: 'add',
              product: liveSelectedItem.product,
              quantity: qty,
              selected_options: selectedOptions,
              addons: selectedAddons,
            })
            onAddToCart?.({
              name: liveSelectedItem.product.name,
              price: Number(liveSelectedItem.product.price) + extraSum,
              image_path: liveSelectedItem.product.image_path,
            })
          } else {
            dispatch({
              type: 'upsert',
              product: liveSelectedItem.product,
              quantity: qty,
            })
            onAddToCart?.({
              name: liveSelectedItem.product.name,
              price: Number(liveSelectedItem.product.price),
              image_path: liveSelectedItem.product.image_path,
            })
          }
          closeItemDetail()
        }}
      />
    </section>
  )
}
