import { useEffect, useState } from 'react'
import type { CustomerBundle, Product, ProductAddon } from '../../../types'
import { rupiah } from '../../../utils/formatters'
import { resolveMediaUrl } from '../../../utils/media'

export type SelectedMenuItem =
  | { kind: 'product'; product: Product; visualIndex: number }
  | { kind: 'bundle'; bundle: CustomerBundle; visualIndex: number }

interface ProductDetailModalProps {
  selected: SelectedMenuItem | null
  existingQuantity: number
  isAvailable: boolean
  onClose: () => void
  onConfirm: (
    quantity: number,
    selectedOptions?: Record<string, string>,
    selectedAddons?: ProductAddon[],
  ) => void
}

export function ProductDetailModal({
  selected,
  existingQuantity,
  isAvailable,
  onClose,
  onConfirm,
}: ProductDetailModalProps) {
  if (!selected) return null

  const modalKey =
    selected.kind === 'bundle'
      ? `b-${selected.bundle.id}`
      : `p-${selected.product.id}`

  return (
    <ProductDetailModalContent
      key={modalKey}
      selected={selected}
      existingQuantity={existingQuantity}
      isAvailable={isAvailable}
      onClose={onClose}
      onConfirm={onConfirm}
    />
  )
}

function ProductDetailModalContent({
  selected,
  existingQuantity,
  isAvailable,
  onClose,
  onConfirm,
}: Omit<ProductDetailModalProps, 'selected'> & { selected: SelectedMenuItem }) {
  const isBundle = selected.kind === 'bundle'
  const optionGroups = !isBundle ? (selected.product.option_groups ?? []) : []
  const availableAddons = !isBundle ? (selected.product.addons ?? []) : []
  const hasOptionGroups = optionGroups.length > 0
  const hasAddons = availableAddons.length > 0
  const isCustomizable = hasOptionGroups || hasAddons

  const [qty, setQty] = useState(() =>
    !isCustomizable && existingQuantity > 0 ? existingQuantity : 1,
  )
  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>(() => {
    const initial: Record<string, string> = {}
    for (const grp of optionGroups) {
      if (grp.options.length > 0) {
        initial[grp.name] = grp.options[0]
      }
    }
    return initial
  })
  const [selectedAddonIds, setSelectedAddonIds] = useState<number[]>([])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const item = isBundle ? selected.bundle : selected.product
  const categoryLabel = isBundle
    ? `PAKET MENU · ${selected.bundle.category?.name ?? 'Paket Hemat'}`
    : selected.product.category?.name ??
      (selected.product.item_type === 'drink' ? 'Minuman' : 'Makanan')
  const description =
    item.description ||
    (isBundle
      ? 'Pilihan paket hemat SA.TUANG.'
      : 'Diracik untuk dinikmati kapan saja.')
  const isFood = !isBundle && selected.product.item_type === 'food'

  const chosenAddons = availableAddons.filter(
    (a) => a.is_available && selectedAddonIds.includes(a.id),
  )
  const addonsUnitExtra = chosenAddons.reduce(
    (sum, a) => sum + (Number(a.price) || 0),
    0,
  )
  const unitPrice = Number(item.price) + addonsUnitExtra
  const totalPrice = unitPrice * qty

  const allOptionsSelected =
    !hasOptionGroups ||
    optionGroups.every(
      (grp) => grp.options.length === 0 || Boolean(selectedOptions[grp.name]),
    )

  function toggleAddon(addonId: number) {
    setSelectedAddonIds((prev) =>
      prev.includes(addonId)
        ? prev.filter((id) => id !== addonId)
        : [...prev, addonId],
    )
  }

  return (
    <div
      className="overlay detail-modal-overlay"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <section
        className="detail-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="product-detail-title"
      >
        <button
          type="button"
          className="close-button detail-modal-close"
          onClick={onClose}
          aria-label="Tutup detail menu"
        >
          ×
        </button>

        <div className="detail-modal-scroll">
          <div className={`detail-modal-visual visual-${selected.visualIndex % 6}`}>
          {isBundle && <span className="card-badge-paket">PAKET</span>}
          {item.image_path ? (
            <img
              src={resolveMediaUrl(item.image_path)}
              alt={item.name}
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
            style={{ display: item.image_path ? 'none' : 'flex' }}
          >
            {isBundle ? (
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="20 12 20 22 4 22 4 12" />
                <rect x="2" y="7" width="20" height="5" />
                <line x1="12" y1="22" x2="12" y2="7" />
                <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7z" />
                <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7z" />
              </svg>
            ) : isFood ? (
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 8v6a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8" />
                <path d="M4 8h16" />
                <path d="M12 4v4" />
                <path d="M8 4h8" />
              </svg>
            ) : (
              <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 8h1a4 4 0 0 1 0 8h-1" />
                <path d="M2 8h16v9a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4V8z" />
                <line x1="6" y1="1" x2="6" y2="4" />
                <line x1="10" y1="1" x2="10" y2="4" />
                <line x1="14" y1="1" x2="14" y2="4" />
              </svg>
            )}
          </div>
        </div>

        <div className="detail-modal-body">
          <span className="detail-modal-cat">{categoryLabel}</span>
          <h2 id="product-detail-title">{item.name}</h2>
          <p className="detail-modal-desc">{description}</p>

          {isBundle && selected.bundle.components && selected.bundle.components.length > 0 && (
            <div className="detail-bundle-list">
              {selected.bundle.components.map((c) => (
                <span key={c.id} className="detail-bundle-chip">
                  {c.quantity}× {c.product?.name ?? 'Menu'}
                </span>
              ))}
            </div>
          )}

          <div className="detail-modal-price">
            {rupiah(unitPrice)}
            {addonsUnitExtra > 0 && (
              <small style={{ fontSize: '11px', color: '#6b7068', marginLeft: '6px', fontWeight: 600 }}>
                (termasuk tambahan +{rupiah(addonsUnitExtra)})
              </small>
            )}
          </div>

          {hasOptionGroups && (
            <div className="detail-modal-options">
              {optionGroups.map((group) => (
                <div className="detail-option-group" key={group.name}>
                  <span className="detail-option-label">{group.name}</span>
                  <div className="detail-option-chips" role="radiogroup" aria-label={group.name}>
                    {group.options.map((opt) => {
                      const active = selectedOptions[group.name] === opt
                      return (
                        <button
                          key={opt}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          className={`detail-option-chip ${active ? 'active' : ''}`}
                          onClick={() =>
                            setSelectedOptions((prev) => ({
                              ...prev,
                              [group.name]: opt,
                            }))
                          }
                        >
                          {opt}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
          )}

          {hasAddons && (
            <div className="detail-modal-addons">
              <span className="detail-option-label">Tambahan / Extra (Opsional)</span>
              <div className="detail-addon-list">
                {availableAddons.map((addon) => {
                  const selectedNow = addon.is_available && selectedAddonIds.includes(addon.id)
                  return (
                    <label
                      key={addon.id}
                      className={`detail-addon-item ${selectedNow ? 'selected' : ''} ${!addon.is_available ? 'disabled' : ''}`}
                    >
                      <input
                        type="checkbox"
                        disabled={!addon.is_available}
                        checked={selectedNow}
                        onChange={() => toggleAddon(addon.id)}
                      />
                      <span className="detail-addon-name">{addon.name}</span>
                      <strong className="detail-addon-price">
                        {addon.is_available ? `+ ${rupiah(addon.price)}` : 'Habis'}
                      </strong>
                    </label>
                  )
                })}
              </div>
            </div>
          )}

          <div className="detail-modal-footer">
            <div className="detail-modal-qty" aria-label="Atur jumlah">
              <button
                type="button"
                onClick={() => setQty((prev) => Math.max(1, prev - 1))}
                disabled={!isAvailable || qty <= 1}
                aria-label="Kurangi jumlah"
              >
                −
              </button>
              <span>{qty}</span>
              <button
                type="button"
                onClick={() => setQty((prev) => prev + 1)}
                disabled={!isAvailable}
                aria-label="Tambah jumlah"
              >
                +
              </button>
            </div>

            <button
              type="button"
              className="button button-accent detail-modal-submit"
              disabled={!isAvailable || !allOptionsSelected}
              onClick={() =>
                onConfirm(
                  qty,
                  hasOptionGroups ? selectedOptions : undefined,
                  chosenAddons.length > 0 ? chosenAddons : undefined,
                )
              }
            >
              {!isAvailable
                ? 'Stok Habis'
                : !isCustomizable && existingQuantity > 0
                ? `Simpan · ${rupiah(totalPrice)}`
                : `Tambah · ${rupiah(totalPrice)}`}
            </button>
          </div>
          </div>
        </div>
      </section>
    </div>
  )
}
