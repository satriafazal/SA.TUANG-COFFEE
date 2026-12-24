import { useEffect, useRef, useState, type PointerEvent, type WheelEvent } from 'react'
import { importAdminImageUrl } from '../../../api'
import { isExternalUrl } from '../../../utils/formatters'
import { resolveMediaUrl } from '../../../utils/media'

interface ImageAdjustModalProps {
  isOpen: boolean
  imageSrc: string
  aspectRatio?: '1:1' | '4:3'
  onClose: () => void
  onApply: (adjustedFile: File, previewUrl: string) => Promise<void> | void
  onSourceImported?: (newSrc: string) => void
}

export function ImageAdjustModal({
  isOpen,
  imageSrc,
  aspectRatio = '1:1',
  onClose,
  onApply,
  onSourceImported,
}: ImageAdjustModalProps) {
  const canvasWidth = 800
  const canvasHeight = aspectRatio === '4:3' ? 600 : 800
  const previewWidth = 400
  const previewHeight = aspectRatio === '4:3' ? 300 : 400
  const [currentSrc, setCurrentSrc] = useState(imageSrc)
  const [isImporting, setIsImporting] = useState(false)
  const [zoom, setZoom] = useState(1)
  const [rotation, setRotation] = useState(0) // 0, 90, 180, 270
  const [brightness, setBrightness] = useState(100)
  const [contrast, setContrast] = useState(100)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [isDragging, setIsDragging] = useState(false)
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 })
  const [saving, setSaving] = useState(false)
  const [imageLoaded, setImageLoaded] = useState(false)
  const [loadError, setLoadError] = useState('')

  const imgRef = useRef<HTMLImageElement | null>(null)
  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null)

  // Load image when currentSrc changes
  useEffect(() => {
    if (!isOpen || !currentSrc) return

    let cancelled = false
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      if (cancelled) return
      imgRef.current = img
      setImageLoaded(true)
      setLoadError('')
    }
    img.onerror = () => {
      if (cancelled) return
      setLoadError(
        'Gambar dari tautan luar tidak dapat langsung diedit karena dibatasi oleh situs asalnya. Simpan gambar ke sistem terlebih dahulu agar bisa diedit.',
      )
    }
    img.src = resolveMediaUrl(currentSrc)

    return () => {
      cancelled = true
    }
  }, [isOpen, currentSrc])

  async function handleImportExternal() {
    setIsImporting(true)
    setLoadError('')
    try {
      const res = await importAdminImageUrl(currentSrc)
      setCurrentSrc(res.path)
      onSourceImported?.(res.path)
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Gagal mengimpor gambar ke server.')
    } finally {
      setIsImporting(false)
    }
  }

function computeBaseDimensions(
  imgW: number,
  imgH: number,
  canvasW: number,
  canvasH: number,
  isRotated90: boolean
) {
  const targetW = isRotated90 ? canvasH : canvasW
  const targetH = isRotated90 ? canvasW : canvasH
  const imgRatio = imgW / imgH
  const targetRatio = targetW / targetH

  let baseW = targetW
  let baseH = targetH

  if (imgRatio > targetRatio) {
    baseH = targetH
    baseW = targetH * imgRatio
  } else {
    baseW = targetW
    baseH = targetW / imgRatio
  }

  return { baseW, baseH }
}

  const getPanBounds = (
    currentZoom: number,
    currentRotation: number,
    canvasW = previewWidth,
    canvasH = previewHeight,
  ) => {
    if (!imgRef.current) return { maxPanX: 0, maxPanY: 0 }
    const isRotated90 = currentRotation % 180 !== 0
    const { baseW, baseH } = computeBaseDimensions(
      imgRef.current.naturalWidth,
      imgRef.current.naturalHeight,
      canvasW,
      canvasH,
      isRotated90
    )
    const extentX = (isRotated90 ? baseH : baseW) * currentZoom
    const extentY = (isRotated90 ? baseW : baseH) * currentZoom
    const maxPanX = Math.max(0, (extentX - canvasW) / 2)
    const maxPanY = Math.max(0, (extentY - canvasH) / 2)
    return { maxPanX, maxPanY }
  }

  const applyZoom = (nextZoom: number) => {
    const clampedZoom = Math.min(3, Math.max(1.0, Number(nextZoom.toFixed(2))))
    setZoom(clampedZoom)
    const { maxPanX, maxPanY } = getPanBounds(clampedZoom, rotation)
    setPan((prev) => ({
      x: Math.max(-maxPanX, Math.min(maxPanX, prev.x)),
      y: Math.max(-maxPanY, Math.min(maxPanY, prev.y)),
    }))
  }

  // Draw real-time preview canvas
  useEffect(() => {
    if (!isOpen || !imageLoaded || !imgRef.current || !previewCanvasRef.current) return

    const canvas = previewCanvasRef.current
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    const img = imgRef.current
    const w = canvas.width
    const h = canvas.height

    ctx.clearRect(0, 0, w, h)
    ctx.save()

    // Filters
    ctx.filter = `brightness(${brightness}%) contrast(${contrast}%)`

    const isRotated90 = rotation % 180 !== 0
    const { baseW, baseH } = computeBaseDimensions(
      img.naturalWidth,
      img.naturalHeight,
      w,
      h,
      isRotated90
    )

    const extentX = (isRotated90 ? baseH : baseW) * zoom
    const extentY = (isRotated90 ? baseW : baseH) * zoom
    const maxPanX = Math.max(0, (extentX - w) / 2)
    const maxPanY = Math.max(0, (extentY - h) / 2)
    const clampedPanX = Math.max(-maxPanX, Math.min(maxPanX, pan.x))
    const clampedPanY = Math.max(-maxPanY, Math.min(maxPanY, pan.y))

    // Center & transform
    ctx.translate(w / 2 + clampedPanX, h / 2 + clampedPanY)
    ctx.rotate((rotation * Math.PI) / 180)
    ctx.scale(zoom, zoom)

    ctx.drawImage(img, -baseW / 2, -baseH / 2, baseW, baseH)
    ctx.restore()
  }, [isOpen, imageLoaded, zoom, rotation, brightness, contrast, pan])

  if (!isOpen) return null

  // Pointer drag events for panning
  const handlePointerDown = (e: PointerEvent<HTMLCanvasElement>) => {
    setIsDragging(true)
    setDragStart({ x: e.clientX - pan.x, y: e.clientY - pan.y })
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const handlePointerMove = (e: PointerEvent<HTMLCanvasElement>) => {
    if (!isDragging) return
    const rawX = e.clientX - dragStart.x
    const rawY = e.clientY - dragStart.y
    const { maxPanX, maxPanY } = getPanBounds(zoom, rotation)
    setPan({
      x: Math.max(-maxPanX, Math.min(maxPanX, rawX)),
      y: Math.max(-maxPanY, Math.min(maxPanY, rawY)),
    })
  }

  const handlePointerUp = (e: PointerEvent<HTMLCanvasElement>) => {
    setIsDragging(false)
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      // ignore
    }
  }

  const handleWheel = (e: WheelEvent<HTMLCanvasElement>) => {
    e.preventDefault()
    const delta = e.deltaY < 0 ? 0.1 : -0.1
    applyZoom(zoom + delta)
  }

  const handleRotate = () => {
    const nextRot = (rotation + 90) % 360
    setRotation(nextRot)
    const { maxPanX, maxPanY } = getPanBounds(zoom, nextRot)
    setPan((prev) => ({
      x: Math.max(-maxPanX, Math.min(maxPanX, prev.x)),
      y: Math.max(-maxPanY, Math.min(maxPanY, prev.y)),
    }))
  }

  const handleReset = () => {
    setZoom(1)
    setRotation(0)
    setBrightness(100)
    setContrast(100)
    setPan({ x: 0, y: 0 })
  }

  const handleSave = async () => {
    if (!imgRef.current) return
    setSaving(true)

    try {
      // Create offscreen canvas for high-quality export
      const exportCanvas = document.createElement('canvas')
      exportCanvas.width = canvasWidth
      exportCanvas.height = canvasHeight
      const ctx = exportCanvas.getContext('2d')

      if (!ctx) throw new Error('Perangkat belum mendukung pengeditan gambar ini.')

      const img = imgRef.current
      const w = canvasWidth
      const h = canvasHeight

      // Scale factor relative to the preview canvas
      const previewW = previewCanvasRef.current?.width || previewWidth
      const scaleMultiplier = canvasWidth / previewW

      const isRotated90 = rotation % 180 !== 0
      const { baseW, baseH } = computeBaseDimensions(
        img.naturalWidth,
        img.naturalHeight,
        w,
        h,
        isRotated90
      )

      const extentX = (isRotated90 ? baseH : baseW) * zoom
      const extentY = (isRotated90 ? baseW : baseH) * zoom
      const maxPanX = Math.max(0, (extentX - w) / 2)
      const maxPanY = Math.max(0, (extentY - h) / 2)
      const clampedPanX = Math.max(-maxPanX, Math.min(maxPanX, pan.x * scaleMultiplier))
      const clampedPanY = Math.max(-maxPanY, Math.min(maxPanY, pan.y * scaleMultiplier))

      ctx.save()
      ctx.filter = `brightness(${brightness}%) contrast(${contrast}%)`
      ctx.translate(w / 2 + clampedPanX, h / 2 + clampedPanY)
      ctx.rotate((rotation * Math.PI) / 180)
      ctx.scale(zoom, zoom)

      ctx.drawImage(img, -baseW / 2, -baseH / 2, baseW, baseH)
      ctx.restore()

      // Export to blob
      exportCanvas.toBlob(
        async (blob) => {
          if (!blob) {
            setSaving(false)
            setLoadError('Gagal memproses gambar.')
            return
          }

          const file = new File([blob], `product-${Date.now()}.webp`, {
            type: 'image/webp',
          })
          const previewUrl = URL.createObjectURL(blob)

          try {
            await onApply(file, previewUrl)
            onClose()
          } catch (err) {
            setLoadError(err instanceof Error ? err.message : 'Gagal menyimpan penyesuaian.')
          } finally {
            setSaving(false)
          }
        },
        'image/webp',
        0.9,
      )
    } catch (err) {
      setLoadError(
        err instanceof Error
          ? err.message
          : 'Gambar gagal diproses. Pastikan berkas atau tautan gambar valid.',
      )
      setSaving(false)
    }
  }

  return (
    <div
      className="admin-modal-backdrop"
      role="presentation"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget && !saving) onClose()
      }}
    >
      <section
        className="admin-modal admin-adjust-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="image-adjust-title"
      >
        <div className="admin-modal-head">
          <div>
            <span className="admin-kicker">EDITOR GAMBAR</span>
            <h2 id="image-adjust-title">Sesuaikan & Potong Gambar</h2>
          </div>
          <button
            type="button"
            className="admin-close"
            disabled={saving}
            onClick={onClose}
            aria-label="Tutup"
          >
            ×
          </button>
        </div>

        <div className="admin-adjust-body">
          {/* Viewport canvas */}
          <div className="admin-crop-viewport-wrapper">
            <div
              className="admin-crop-viewport"
              style={
                aspectRatio === '4:3'
                  ? { aspectRatio: '4 / 3', maxWidth: '440px' }
                  : { aspectRatio: '1 / 1', maxWidth: '360px' }
              }
            >
              <canvas
                ref={previewCanvasRef}
                width={previewWidth}
                height={previewHeight}
                className="admin-crop-canvas"
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerUp}
                onWheel={handleWheel}
              />
              <div className="admin-crop-grid" aria-hidden="true">
                <span className="grid-h1" />
                <span className="grid-h2" />
                <span className="grid-v1" />
                <span className="grid-v2" />
              </div>
            </div>
            <div className="admin-crop-hint">
              <span>💡 Geser / Drag untuk atur posisi · Scroll untuk perbesar</span>
            </div>
          </div>

          {loadError && (
            <div className="admin-adjust-error-card" style={{ marginBottom: '14px', background: '#fff5f5', border: '1px solid #fed7d7', padding: '12px', borderRadius: '4px' }}>
              <p className="admin-alert error" role="alert" style={{ margin: '0 0 8px', fontSize: '11px', color: '#c53030' }}>
                {loadError}
              </p>
              {isExternalUrl(currentSrc) && (
                <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
                  <button
                    type="button"
                    className="admin-button primary compact"
                    disabled={isImporting}
                    onClick={handleImportExternal}
                    style={{ alignSelf: 'flex-start' }}
                  >
                    {isImporting ? 'Mengunduh ke Server…' : '📥 Impor Otomatis ke Server Lokal (Bebas CORS)'}
                  </button>
                  <small style={{ color: '#4a5568', fontSize: '10px' }}>
                    Sistem akan mengunduh gambar ini ke penyimpanan server lokal toko sehingga dapat diedit secara bebas.
                  </small>
                </div>
              )}
            </div>
          )}

          {/* Controls */}
          <div className="admin-crop-controls">
            <div className="admin-control-row">
              <label>
                <span>🔍 Perbesar (Zoom): {zoom.toFixed(1)}x</span>
                <input
                  type="range"
                  min="1"
                  max="3"
                  step="0.05"
                  value={zoom}
                  onChange={(e) => applyZoom(Number(e.target.value))}
                />
              </label>

              <label>
                <span>☀️ Kecerahan: {brightness}%</span>
                <input
                  type="range"
                  min="70"
                  max="140"
                  step="5"
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                />
              </label>

              <label>
                <span>🌓 Kontras: {contrast}%</span>
                <input
                  type="range"
                  min="70"
                  max="140"
                  step="5"
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                />
              </label>
            </div>

            <div className="admin-control-tools">
              <button
                type="button"
                className="admin-button quiet"
                onClick={handleRotate}
                title="Putar 90 derajat searah jarum jam"
              >
                <span>↺</span> Putar 90° ({rotation}°)
              </button>
              <button
                type="button"
                className="admin-button quiet"
                onClick={handleReset}
                title="Kembalikan ke posisi awal"
              >
                <span>⟲</span> Reset
              </button>
            </div>
          </div>
        </div>

        <div className="admin-modal-actions">
          <button
            type="button"
            className="admin-button quiet"
            disabled={saving}
            onClick={onClose}
          >
            Batal
          </button>
          <button
            type="button"
            className="admin-button primary"
            disabled={saving || !imageLoaded}
            onClick={handleSave}
          >
            {saving ? 'Memproses & Menyimpan…' : 'Terapkan Penyesuaian'}
          </button>
        </div>
      </section>
    </div>
  )
}
