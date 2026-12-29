import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type FormEvent,
  type ReactNode,
} from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import {
  cancelCustomerOrder,
  completeCustomerOrder,
  createCashOrder,
  getLoyaltySettings,
  getMemberMe,
  getMenu,
  getMyOrders,
  loginMember,
  logoutMember,
  recoverOrdersByPhone,
  registerMember,
  trackOrder,
  validatePromoCode,
  type CustomerBanner,
  type LoyaltySettings,
  type PromoValidationResult,
  type RecoveredOrderSummary,
} from '../../../api'
import type {
  Category,
  CustomerBundle,
  CustomerOrderRecord,
  CustomerProfile,
  Product,
  ProductAddon,
  TrackedOrder,
} from '../../../types'
import { rupiah } from '../../../utils/formatters'
import {
  forceResetDeviceSession,
  getOrCreateDeviceToken,
  getTodayDateString,
} from '../../../utils/deviceToken'
import { generateUUID } from '../../../utils/uuid'
import { ensureSnapLoaded } from '../../../utils/midtrans'
import type { CartAction, CartLine, StockAlertModalState } from '../components/CartDrawer'
import type { CustomerMode, Screen } from '../components/CustomerHeader'
import type { CartToastItem } from '../components/CartToastCard'

export const SCREEN_TO_PATH: Record<Screen, string> = {
  landing: '/',
  identity: '/pilih-akses',
  'order-menu': '/menu',
  login: '/masuk',
  register: '/daftar',
  orders: '/pesanan',
  tracking: '/lacak',
  recovery: '/lupa-kode',
  'member-home': '/member',
  'member-points': '/member/poin',
}

export function pathToScreen(pathname: string): Screen {
  if (pathname === '/pilih-akses' || pathname === '/identity') return 'identity'
  if (pathname === '/menu' || pathname === '/order-menu') return 'order-menu'
  if (pathname === '/masuk' || pathname === '/login') return 'login'
  if (pathname === '/daftar' || pathname === '/register') return 'register'
  if (pathname === '/pesanan' || pathname === '/orders') return 'orders'
  if (pathname === '/lacak' || pathname === '/tracking') return 'tracking'
  if (pathname === '/lupa-kode' || pathname === '/recovery') return 'recovery'
  if (pathname === '/member/poin') return 'member-points'
  if (pathname === '/member' || pathname.startsWith('/member/')) return 'member-home'
  return 'landing'
}

function normalizeSelectedOptions(
  selectedOptions?: Record<string, string>,
): Record<string, string> | undefined {
  if (!selectedOptions) return undefined
  const entries = Object.entries(selectedOptions)
    .map(([k, v]) => [k.trim(), String(v).trim()] as const)
    .filter(([k, v]) => k !== '' && v !== '')
  if (entries.length === 0) return undefined
  return Object.fromEntries(entries)
}

function normalizeAddons(addons?: ProductAddon[]): ProductAddon[] {
  if (!addons || addons.length === 0) return []
  const seen = new Set<number>()
  return addons
    .filter((a) => {
      if (seen.has(a.id)) return false
      seen.add(a.id)
      return true
    })
    .sort((a, b) => a.id - b.id)
}

function formatLineInstructions(
  selectedOptions?: Record<string, string>,
  addons?: ProductAddon[],
): string {
  const lines: string[] = []
  const normalized = normalizeSelectedOptions(selectedOptions)
  if (normalized) {
    lines.push(...Object.values(normalized))
  }
  for (const addon of normalizeAddons(addons)) {
    lines.push(`+ ${addon.name} (+${rupiah(addon.price)})`)
  }
  return lines.join('\n')
}

function computeProductUnitPrice(basePrice: string, addons?: ProductAddon[]): string {
  const base = Number(basePrice) || 0
  const extra = normalizeAddons(addons).reduce((sum, a) => sum + (Number(a.price) || 0), 0)
  return String(base + extra)
}

function buildProductCartKey(
  productId: number,
  selectedOptions?: Record<string, string>,
  addons?: ProductAddon[],
): string {
  const normalized = normalizeSelectedOptions(selectedOptions)
  const sortedAddons = normalizeAddons(addons)
  if (!normalized && sortedAddons.length === 0) return `p-${productId}`
  const optSuffix = normalized
    ? Object.entries(normalized)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => `${k}=${v}`)
        .join('|')
    : ''
  const addonSuffix = sortedAddons.length > 0
    ? `addons=${sortedAddons.map((a) => a.id).join(',')}`
    : ''
  return `p-${productId}::${[optSuffix, addonSuffix].filter(Boolean).join(';')}`
}

function readCart(): Record<string, CartLine> {
  try {
    const raw = JSON.parse(
      localStorage.getItem('satuang-cart') ?? '{}',
    ) as Record<string, any>
    const normalized: Record<string, CartLine> = {}
    for (const [k, v] of Object.entries(raw)) {
      if (!v) continue
      const selectedOptions = normalizeSelectedOptions(v.selected_options)
      const addons = Array.isArray(v.addons) ? normalizeAddons(v.addons) : []
      const addonIds = addons.map((a) => a.id)
      const key =
        v.key ||
        (v.product
          ? buildProductCartKey(v.product.id, selectedOptions, addons)
          : k)
      const computedPrice = v.product
        ? computeProductUnitPrice(v.product.price, addons)
        : (v.price || '0')
      normalized[key] = {
        key,
        item_type: v.item_type || v.product?.item_type || 'drink',
        product_id: v.product_id ?? v.product?.id,
        bundle_id: v.bundle_id,
        name: v.name || v.product?.name || 'Item',
        price: computedPrice,
        image_path: v.image_path ?? v.product?.image_path ?? v.bundle?.image_path ?? null,
        allow_notes: false,
        quantity: v.quantity || 1,
        note: '',
        selected_options: selectedOptions,
        addon_ids: addonIds.length > 0 ? addonIds : undefined,
        addons: addons.length > 0 ? addons : undefined,
        option_summary: v.option_summary || formatLineInstructions(selectedOptions, addons),
        bundle_components: v.bundle_components,
        product: v.product,
        bundle: v.bundle,
      }
    }
    return normalized
  } catch {
    return {}
  }
}

function cartReducer(state: Record<string, CartLine>, action: CartAction): Record<string, CartLine> {
  if (action.type === 'clear') return {}
  if (action.type === 'add') {
    const selectedOptions = normalizeSelectedOptions(action.selected_options)
    const addons = normalizeAddons(action.addons)
    const key = buildProductCartKey(action.product.id, selectedOptions, addons)
    const previous = state[key]
    const addQty = Math.max(1, action.quantity ?? 1)
    return {
      ...state,
      [key]: {
        key,
        item_type: action.product.item_type,
        product_id: action.product.id,
        name: action.product.name,
        price: computeProductUnitPrice(action.product.price, addons),
        image_path: action.product.image_path ?? null,
        allow_notes: false,
        quantity: (previous?.quantity ?? 0) + addQty,
        note: '',
        selected_options: selectedOptions,
        addon_ids: addons.length > 0 ? addons.map((a) => a.id) : undefined,
        addons: addons.length > 0 ? addons : undefined,
        option_summary: formatLineInstructions(selectedOptions, addons),
        product: action.product,
      },
    }
  }
  if (action.type === 'add_bundle') {
    const key = `b-${action.bundle.id}`
    const previous = state[key]
    return {
      ...state,
      [key]: {
        key,
        item_type: 'bundle',
        bundle_id: action.bundle.id,
        name: action.bundle.name,
        price: action.bundle.price,
        image_path: action.bundle.image_path ?? null,
        allow_notes: false,
        quantity: (previous?.quantity ?? 0) + 1,
        note: '',
        bundle_components: action.bundle.components?.map((c) => ({
          name: c.product?.name || 'Menu',
          quantity: c.quantity,
        })),
        bundle: action.bundle,
      },
    }
  }
  if (action.type === 'upsert') {
    if (action.product) {
      const selectedOptions = normalizeSelectedOptions(action.selected_options)
      const addons = normalizeAddons(action.addons)
      const key = buildProductCartKey(action.product.id, selectedOptions, addons)
      if (action.quantity < 1) {
        const next = { ...state }
        delete next[key]
        return next
      }
      return {
        ...state,
        [key]: {
          key,
          item_type: action.product.item_type,
          product_id: action.product.id,
          name: action.product.name,
          price: computeProductUnitPrice(action.product.price, addons),
          image_path: action.product.image_path ?? null,
          allow_notes: false,
          quantity: action.quantity,
          note: '',
          selected_options: selectedOptions,
          addon_ids: addons.length > 0 ? addons.map((a) => a.id) : undefined,
          addons: addons.length > 0 ? addons : undefined,
          option_summary: formatLineInstructions(selectedOptions, addons),
          product: action.product,
        },
      }
    }
    if (action.bundle) {
      const key = `b-${action.bundle.id}`
      if (action.quantity < 1) {
        const next = { ...state }
        delete next[key]
        return next
      }
      return {
        ...state,
        [key]: {
          key,
          item_type: 'bundle',
          bundle_id: action.bundle.id,
          name: action.bundle.name,
          price: action.bundle.price,
          image_path: action.bundle.image_path ?? null,
          allow_notes: false,
          quantity: action.quantity,
          note: '',
          bundle_components: action.bundle.components?.map((c) => ({
            name: c.product?.name || 'Menu',
            quantity: c.quantity,
          })),
          bundle: action.bundle,
        },
      }
    }
    return state
  }
  if (action.type === 'quantity') {
    if (action.quantity < 1) {
      const next = { ...state }
      delete next[action.key]
      return next
    }
    return {
      ...state,
      [action.key]: { ...state[action.key], quantity: action.quantity },
    }
  }
  if (action.type === 'note') {
    if (!state[action.key]) return state
    return { ...state, [action.key]: { ...state[action.key], note: action.note } }
  }
  if (action.type === 'remove_keys') {
    const next = { ...state }
    for (const k of action.keys) {
      delete next[k]
    }
    return next
  }
  return state
}

interface CustomerContextType {
  // Navigation
  screen: Screen
  moveTo: (screen: Screen) => void

  // Session & Auth
  deviceToken: string
  guestName: string
  setGuestName: (val: string) => void
  member: CustomerProfile | null
  isMember: boolean
  sessionMode: CustomerMode
  isOrderingSession: boolean
  activeOrderingSession: boolean
  hasEntered: boolean
  signOutMember: () => Promise<void>
  handleConfirmGuestName: (name: string) => void
  resetGuestSession: () => void
  handleResetGuestSession: () => void
  startOrdering: () => void
  chooseMember: () => void
  openMemberAuthFromCart: () => void

  // Auth Form Fields
  authName: string
  setAuthName: (val: string) => void
  authEmail: string
  setAuthEmail: (val: string) => void
  authPhone: string
  setAuthPhone: (val: string) => void
  authPassword: string
  setAuthPassword: (val: string) => void
  authConfirm: string
  setAuthConfirm: (val: string) => void
  authError: string
  setAuthError: (val: string) => void
  authNotice: string
  setAuthNotice: (val: string) => void
  authBusy: boolean
  submitLogin: (event: FormEvent<HTMLFormElement>) => Promise<void>
  submitRegister: (event: FormEvent<HTMLFormElement>) => Promise<void>
  passwordResetNotice: () => void

  // Catalog
  menu: Product[]
  featuredProductIds: number[]
  bundles: CustomerBundle[]
  categories: Category[]
  banners: CustomerBanner[]
  loading: boolean
  loadError: string
  category: string
  setCategory: (val: string) => void
  query: string
  setQuery: (val: string) => void
  filtered: Product[]

  // Cart
  cart: Record<string, CartLine>
  lines: CartLine[]
  itemCount: number
  subtotal: number
  finalTotal: number
  dispatch: Dispatch<CartAction>
  cartOpen: boolean
  setCartOpen: (open: boolean) => void
  detailModalOpen: boolean
  setDetailModalOpen: (open: boolean) => void
  closeCartAndNavigate: (screenName: Screen) => void
  cartToast: CartToastItem | null
  setCartToast: (toast: CartToastItem | null) => void
  showCartToast: (item: { name: string; price: number; image_path?: string | null }) => void

  // Checkout
  checkoutName: string
  setCheckoutName: (val: string) => void
  checkoutPhone: string
  setCheckoutPhone: (val: string) => void
  checkoutError: string
  setCheckoutError: (val: string) => void
  unavailableCartReasons: Record<string, string>
  stockAlertModal: StockAlertModalState | null
  setStockAlertModal: (val: StockAlertModalState | null) => void
  removeUnavailableCartItems: () => void
  submitting: boolean
  paymentMethod: 'cash' | 'midtrans'
  setPaymentMethod: (val: 'cash' | 'midtrans') => void
  submitOrder: (event: FormEvent<HTMLFormElement>) => Promise<void>

  // Promo
  promoCode: string
  setPromoCode: (val: string) => void
  appliedPromo: PromoValidationResult['promo'] | null
  promoDiscount: number
  promoMessage: string
  checkingPromo: boolean
  handleApplyPromo: () => Promise<void>
  handleRemovePromo: () => void

  // Loyalty Points
  loyaltySettings: LoyaltySettings | null
  usePoints: boolean
  pointsToRedeem: number
  setPointsToRedeem: (pts: number) => void
  pointsDiscount: number
  handleToggleUsePoints: (enable: boolean) => void

  // Orders
  orders: CustomerOrderRecord[]
  ordersError: string
  isRefreshingOrders: boolean
  fetchOrders: (tokenArg?: unknown) => Promise<void>
  completingOrderNumber: string | null
  handleCompleteOrder: (orderNumber: string, customerName?: string) => Promise<void>
  cancellingOrderNumber: string | null
  handleCancelOrder: (orderNumber: string) => Promise<boolean>
  triggerSnapPayment: (snapToken: string, snapRedirectUrl?: string | null) => void
  copyOrderNumber: (num: string) => void

  // Modals
  guestOfferOpen: boolean
  setGuestOfferOpen: (val: boolean) => void

  // Tracking
  lookupOrderNumber: string
  setLookupOrderNumber: (val: string) => void
  lookupName: string
  setLookupName: (val: string) => void
  lookupError: string
  lookupBusy: boolean
  lookupResult: TrackedOrder['order'] | null
  setLookupResult: (val: TrackedOrder['order'] | null) => void
  lookupOrder: (event: FormEvent<HTMLFormElement>) => Promise<void>

  // Recovery
  recoveryName: string
  setRecoveryName: (val: string) => void
  recoveryPhone: string
  setRecoveryPhone: (val: string) => void
  recoveryError: string
  recoveryBusy: boolean
  recoveredOrders: RecoveredOrderSummary[]
  recoverOrder: (event: FormEvent<HTMLFormElement>) => Promise<void>
}

const CustomerContext = createContext<CustomerContextType | null>(null)

export function CustomerProvider({ children }: { children: ReactNode }) {
  const navigate = useNavigate()
  const location = useLocation()
  const screen = useMemo(() => pathToScreen(location.pathname), [location.pathname])

  const [deviceToken, setDeviceToken] = useState<string>(() => getOrCreateDeviceToken())
  const lastActiveDateRef = useRef(getTodayDateString())

  const [menu, setMenu] = useState<Product[]>([])
  const [featuredProductIds, setFeaturedProductIds] = useState<number[]>([])
  const [bundles, setBundles] = useState<CustomerBundle[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [banners, setBanners] = useState<CustomerBanner[]>([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')

  const [cart, dispatch] = useReducer(cartReducer, undefined, readCart)
  const [category, setCategory] = useState('semua')
  const [query, setQuery] = useState('')
  const [cartOpen, setCartOpenState] = useState(false)
  const [detailModalOpen, setDetailModalOpen] = useState(false)
  const [guestOfferOpen, setGuestOfferOpenState] = useState(false)

  // Mobile-first back button handler for CartDrawer & Modal:
  // When cart or modal opens, push a history entry.
  // When user swipes back on phone, intercept popstate to close modal instead of exiting!
  const isClosingModalViaPopstate = useRef(false)

  const setCartOpen = useCallback((open: boolean) => {
    if (open) {
      if (window.history.state?.modal !== 'cart') {
        window.history.pushState({ modal: 'cart' }, '')
      }
      setCartOpenState(true)
    } else {
      if (window.history.state?.modal === 'cart') {
        isClosingModalViaPopstate.current = true
        window.history.back()
      }
      setCartOpenState(false)
    }
  }, [])

  const setGuestOfferOpen = useCallback((open: boolean) => {
    if (open) {
      window.history.pushState({ modal: 'guest-offer' }, '')
      setGuestOfferOpenState(true)
    } else {
      if (window.history.state?.modal === 'guest-offer') {
        isClosingModalViaPopstate.current = true
        window.history.back()
      }
      setGuestOfferOpenState(false)
    }
  }, [])

  useEffect(() => {
    const handlePopState = (event: PopStateEvent) => {
      // If closing via back(), state was already updated
      if (isClosingModalViaPopstate.current) {
        isClosingModalViaPopstate.current = false
        return
      }
      // If user pressed mobile hardware back button while cart or modal was open:
      if (cartOpen) {
        setCartOpenState(false)
        event.stopImmediatePropagation()
      } else if (guestOfferOpen) {
        setGuestOfferOpenState(false)
        event.stopImmediatePropagation()
      }
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [cartOpen, guestOfferOpen])

  const [guestName, setGuestName] = useState(() => {
    return localStorage.getItem('satuang-guest-name') || ''
  })
  const [isOrderingSession, setIsOrderingSession] = useState(() => {
    if (typeof window !== 'undefined') {
      if (localStorage.getItem('satuang-customer-token')) return true
      return sessionStorage.getItem('satuang-ordering-session') === 'true'
    }
    return false
  })
  const [checkoutName, setCheckoutName] = useState(() => {
    return localStorage.getItem('satuang-guest-name') || ''
  })
  const [checkoutPhone, setCheckoutPhone] = useState('')
  const [checkoutError, setCheckoutError] = useState('')
  const [stockAlertModal, setStockAlertModal] = useState<StockAlertModalState | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [paymentMethod, setPaymentMethod] = useState<'cash' | 'midtrans'>('cash')

  const [cartToast, setCartToast] = useState<CartToastItem | null>(null)
  const toastTimeoutRef = useRef<number | null>(null)

  const showCartToast = useCallback((item: {
    name: string
    price: number
    image_path?: string | null
  }) => {
    if (toastTimeoutRef.current) {
      window.clearTimeout(toastTimeoutRef.current)
    }
    const toastItem: CartToastItem = {
      ...item,
      id: Date.now(),
    }
    setCartToast(toastItem)
    toastTimeoutRef.current = window.setTimeout(() => {
      setCartToast(null)
    }, 3500)
  }, [])

  const [promoCode, setPromoCode] = useState('')
  const [appliedPromo, setAppliedPromo] = useState<PromoValidationResult['promo'] | null>(null)
  const [promoDiscount, setPromoDiscount] = useState<number>(0)
  const [promoMessage, setPromoMessage] = useState('')
  const [checkingPromo, setCheckingPromo] = useState(false)

  // Loyalty Settings & Redemption State
  const [loyaltySettings, setLoyaltySettings] = useState<LoyaltySettings | null>(null)
  const [usePoints, setUsePoints] = useState(false)
  const [pointsToRedeem, setPointsToRedeem] = useState(0)
  const loyaltyLoadedRef = useRef(false)

  useEffect(() => {
    const viewingLoyalty = cartOpen || screen === 'member-home' || screen === 'member-points'
    if (loyaltyLoadedRef.current && !viewingLoyalty) {
      return
    }
    let active = true
    getLoyaltySettings()
      .then((res) => {
        if (!active) return
        loyaltyLoadedRef.current = true
        setLoyaltySettings(res.settings)
        if (!res.settings.is_active) {
          setUsePoints(false)
          setPointsToRedeem(0)
        }
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [cartOpen, screen])

  // Real backend member & orders state
  const [member, setMember] = useState<CustomerProfile | null>(null)
  const [orders, setOrders] = useState<CustomerOrderRecord[]>([])
  const [ordersError, setOrdersError] = useState('')
  const [isRefreshingOrders, setIsRefreshingOrders] = useState(false)

  const [lookupOrderNumber, setLookupOrderNumber] = useState('')
  const [lookupName, setLookupName] = useState('')
  const [lookupError, setLookupError] = useState('')
  const [lookupBusy, setLookupBusy] = useState(false)
  const [lookupResult, setLookupResult] = useState<TrackedOrder['order'] | null>(null)

  const [recoveryName, setRecoveryName] = useState(() => localStorage.getItem('satuang-guest-name') || '')
  const [recoveryPhone, setRecoveryPhone] = useState('')
  const [recoveryError, setRecoveryError] = useState('')
  const [recoveryBusy, setRecoveryBusy] = useState(false)
  const [recoveredOrders, setRecoveredOrders] = useState<RecoveredOrderSummary[]>([])

  const [authEmail, setAuthEmail] = useState('')
  const [authPhone, setAuthPhone] = useState('')
  const [authPassword, setAuthPassword] = useState('')
  const [authName, setAuthName] = useState('')
  const [authConfirm, setAuthConfirm] = useState('')
  const [authError, setAuthError] = useState('')
  const [authNotice, setAuthNotice] = useState('')
  const [authBusy, setAuthBusy] = useState(false)
  const idempotencyKey = useRef(generateUUID())
  const submittingRef = useRef(false)

  const isMember = Boolean(member)
  const activeOrderingSession = true
  const sessionMode: CustomerMode = member ? 'member' : 'guest'
  const hasEntered = true
  const returnToCartAfterAuthRef = useRef(false)

  const fetchOrders = useCallback(async (tokenArg?: unknown, silent = false) => {
    const validToken = typeof tokenArg === 'string' && tokenArg.trim() !== ''
      ? tokenArg.trim()
      : deviceToken

    const isMemberLoggedIn = Boolean(localStorage.getItem('satuang-customer-token'))

    if (!silent) {
      setIsRefreshingOrders(true)
    }
    setOrdersError('')
    try {
      const res = await getMyOrders(isMemberLoggedIn ? undefined : validToken)
      setOrders(res.orders)
    } catch (err) {
      if (!silent) {
        setOrdersError(
          err instanceof Error
            ? err.message
            : 'Daftar pesanan belum dapat dimuat. Periksa koneksi internet Anda lalu coba lagi.',
        )
      }
    } finally {
      if (!silent) {
        setIsRefreshingOrders(false)
      }
    }
  }, [deviceToken])

  const refreshMemberProfile = useCallback(async () => {
    if (!localStorage.getItem('satuang-customer-token')) return
    try {
      const res = await getMemberMe()
      setMember(res.customer)
    } catch {
      // Abaikan jika token sedang diperbarui oleh auth handler
    }
  }, [])

  // Auto-reset when date rolls over past midnight (00:00 WIB)
  useEffect(() => {
    function checkMidnightRollover() {
      const today = getTodayDateString()
      if (lastActiveDateRef.current !== today) {
        lastActiveDateRef.current = today
        const hasMemberToken = Boolean(localStorage.getItem('satuang-customer-token'))
        const newToken = getOrCreateDeviceToken()
        setDeviceToken(newToken)
        if (!hasMemberToken) {
          dispatch({ type: 'clear' })
          setGuestName('')
          setCheckoutName('')
        }
        setIsOrderingSession(hasMemberToken)
        void fetchOrders(newToken)
      }
    }

    const intervalId = setInterval(checkMidnightRollover, 30000)
    document.addEventListener('visibilitychange', checkMidnightRollover)
    window.addEventListener('focus', checkMidnightRollover)

    return () => {
      clearInterval(intervalId)
      document.removeEventListener('visibilitychange', checkMidnightRollover)
      window.removeEventListener('focus', checkMidnightRollover)
    }
  }, [deviceToken, fetchOrders])

  const moveTo = useCallback((screenName: Screen) => {
    const targetPath = SCREEN_TO_PATH[screenName] || '/'
    setAuthError('')
    setAuthNotice('')
    if (screenName !== 'login' && screenName !== 'register') {
      returnToCartAfterAuthRef.current = false
    }
    if (screenName === 'orders') {
      fetchOrders()
    }
    navigate(targetPath)
    window.scrollTo(0, 0)
  }, [navigate, fetchOrders])

  const closeCartAndNavigate = useCallback((screenName: Screen) => {
    isClosingModalViaPopstate.current = false
    setCartOpenState(false)
    setAuthError('')
    setAuthNotice('')
    if (screenName !== 'login' && screenName !== 'register') {
      returnToCartAfterAuthRef.current = false
    }
    if (screenName === 'orders') {
      void fetchOrders()
    }
    const targetPath = SCREEN_TO_PATH[screenName] || '/'
    if (window.history.state?.modal === 'cart') {
      navigate(targetPath, { replace: true })
    } else {
      navigate(targetPath)
    }
    window.scrollTo(0, 0)
  }, [navigate, fetchOrders])

  const openMemberAuthFromCart = useCallback(() => {
    returnToCartAfterAuthRef.current = true
    closeCartAndNavigate('login')
  }, [closeCartAndNavigate])

  const handleResetGuestSession = useCallback(() => {
    const newToken = forceResetDeviceSession()
    setDeviceToken(newToken)
    dispatch({ type: 'clear' })
    localStorage.removeItem('satuang-guest-name')
    setGuestName('')
    setCheckoutName('')
    sessionStorage.removeItem('satuang-ordering-session')
    setIsOrderingSession(false)
    setOrders([])
    setAuthNotice('Sesi perangkat diperbarui. Halaman kembali segar.')
    moveTo('landing')
  }, [moveTo])

  // Check existing token on mount and fetch menu + orders
  useEffect(() => {
    const token = localStorage.getItem('satuang-customer-token')
    if (token) {
      getMemberMe()
        .then((res) => {
          setMember(res.customer)
          setIsOrderingSession(true)
          void fetchOrders()
        })
        .catch(() => {
          localStorage.removeItem('satuang-customer-token')
          setMember(null)
          void fetchOrders()
        })
    } else {
      void fetchOrders()
    }
  }, [fetchOrders])

  useEffect(() => {
    const handleAuthExpired = (event: Event) => {
      const detail = (event as CustomEvent<{ scope?: string }>).detail
      if (detail?.scope === 'customer') {
        setMember(null)
        setUsePoints(false)
        setPointsToRedeem(0)
        setAuthNotice('Sesi member Anda telah berakhir. Silakan masuk kembali.')
      }
    }
    window.addEventListener('satuang:auth-expired', handleAuthExpired)
    return () => window.removeEventListener('satuang:auth-expired', handleAuthExpired)
  }, [])

  useEffect(() => {
    if (cartOpen || screen === 'orders') {
      void ensureSnapLoaded()
    }
  }, [cartOpen, screen])

  const triggerSnapPayment = useCallback((snapToken: string, snapRedirectUrl?: string | null) => {
    const redirectToFallback = () => {
      if (snapRedirectUrl) {
        window.location.assign(snapRedirectUrl)
        return true
      }
      return false
    }

    const runPay = () => {
      const win = window as Window & { snap?: { pay?: (token: string, opts: Record<string, unknown>) => void } }
      if (typeof win.snap?.pay === 'function') {
        try {
          win.snap.pay(snapToken, {
            onSuccess: async () => {
              setAuthNotice('Pembayaran berhasil diterima! Pesanan sedang disiapkan.')
              await Promise.all([fetchOrders(), refreshMemberProfile()])
            },
            onPending: async () => {
              setAuthNotice('Menunggu verifikasi pembayaran. Silakan selesaikan transaksi Anda.')
              await fetchOrders()
            },
            onError: async () => {
              setAuthNotice('Pembayaran belum berhasil diproses atau kedaluwarsa.')
              await fetchOrders()
            },
            onClose: async () => {
              await Promise.all([fetchOrders(), refreshMemberProfile()])
            },
          })
          return true
        } catch {
          return redirectToFallback()
        }
      }
      return false
    }

    if (runPay()) return

    void ensureSnapLoaded().then((loaded) => {
      if (loaded && runPay()) return
      if (redirectToFallback()) return
      setAuthNotice('Jendela pembayaran online belum dapat dibuka otomatis. Tekan tombol Bayar Online di bawah.')
    })
  }, [fetchOrders, refreshMemberProfile])

  // Polling realtime saat halaman Pesanan terbuka untuk semua order aktif (menunggu bayar, diterima, diproses, siap diambil)
  useEffect(() => {
    if (screen !== 'orders') return
    const hasActiveOrder = orders.some(
      (o) => !['SELESAI', 'DIBATALKAN'].includes(o.order_status),
    )
    if (!hasActiveOrder) return

    const refreshActiveOrders = () => {
      void fetchOrders(undefined, true)
      if (localStorage.getItem('satuang-customer-token')) {
        void refreshMemberProfile()
      }
    }

    const timer = setInterval(refreshActiveOrders, 4000)
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        refreshActiveOrders()
      }
    }
    window.addEventListener('focus', refreshActiveOrders)
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', refreshActiveOrders)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [screen, orders, fetchOrders, refreshMemberProfile])

  // Polling realtime saat halaman Lacak (/lacak) menampilkan pesanan aktif
  useEffect(() => {
    if (screen !== 'tracking' || !lookupResult) return
    if (['SELESAI', 'DIBATALKAN'].includes(lookupResult.order_status)) return
    const orderNum = lookupResult.order_number
    const name = lookupName.trim()
    if (!orderNum || !name) return

    let active = true
    const syncTrackedOrder = async () => {
      try {
        const result = await trackOrder(orderNum, name)
        if (active) {
          setLookupResult(result.order)
        }
      } catch {
        // Biarkan hasil terakhir tampil jika ada gangguan jaringan sesaat
      }
    }

    const timer = setInterval(() => {
      void syncTrackedOrder()
    }, 4000)
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void syncTrackedOrder()
      }
    }
    window.addEventListener('focus', syncTrackedOrder)
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      active = false
      clearInterval(timer)
      window.removeEventListener('focus', syncTrackedOrder)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [screen, lookupResult, lookupName])

  const lines = useMemo(() => Object.values(cart), [cart])

  const unavailableCartReasons = useMemo(() => {
    const map: Record<string, string> = {}
    if (loading) return map
    for (const line of lines) {
      if (line.bundle_id) {
        const liveBundle = bundles.find((b) => b.id === line.bundle_id)
        const ok =
          liveBundle &&
          liveBundle.is_active &&
          (!liveBundle.components ||
            liveBundle.components.every(
              (c) =>
                Boolean(c.product) &&
                c.product!.is_active !== false &&
                c.product!.is_available !== false &&
                !c.product!.deleted_at,
            ))
        if (!ok) {
          map[line.key] = 'Stok Paket Habis'
        }
      } else if (line.product_id) {
        const liveProduct = menu.find((p) => p.id === line.product_id)
        if (!liveProduct || !liveProduct.is_available) {
          map[line.key] = 'Stok Habis'
        } else if (line.addon_ids && line.addon_ids.length > 0 && liveProduct.addons) {
          const soldoutAddon = liveProduct.addons.find(
            (a) => line.addon_ids!.includes(a.id) && !a.is_available,
          )
          if (soldoutAddon) {
            map[line.key] = `Tambahan "${soldoutAddon.name}" habis`
          }
        }
      }
    }
    return map
  }, [lines, menu, bundles, loading])

  const itemCount = useMemo(() => lines.reduce((sum, line) => sum + line.quantity, 0), [lines])
  const subtotal = useMemo(
    () => lines.reduce((sum, line) => sum + Number(line.price) * line.quantity, 0),
    [lines],
  )

  useEffect(() => {
    if (!appliedPromo) {
      setPromoDiscount(0)
      return
    }
    if (subtotal < appliedPromo.min_spend) {
      setAppliedPromo(null)
      setPromoDiscount(0)
      setPromoMessage(`Promo ${appliedPromo.code} dibatalkan karena subtotal kurang dari minimal belanja.`)
      return
    }
    if (appliedPromo.discount_type === 'percent') {
      let discount = Math.round(subtotal * (appliedPromo.discount_value / 100))
      if (appliedPromo.max_discount && discount > appliedPromo.max_discount) {
        discount = appliedPromo.max_discount
      }
      setPromoDiscount(Math.min(discount, subtotal))
    } else {
      setPromoDiscount(Math.min(appliedPromo.discount_value, subtotal))
    }
  }, [subtotal, appliedPromo])

  const handleApplyPromo = useCallback(async () => {
    if (!promoCode.trim()) {
      setPromoMessage('Masukkan kode promo.')
      return
    }
    setCheckingPromo(true)
    setPromoMessage('')
    try {
      const result = await validatePromoCode(promoCode.trim(), subtotal)
      if (result.valid && result.promo) {
        setAppliedPromo(result.promo)
        setPromoDiscount(result.discount_amount ?? 0)
        setPromoMessage(result.message)
        setUsePoints(false)
        setPointsToRedeem(0)
      } else {
        setAppliedPromo(null)
        setPromoDiscount(0)
        setPromoMessage(result.message || 'Kode promo tidak valid.')
      }
    } catch (err) {
      setAppliedPromo(null)
      setPromoDiscount(0)
      setPromoMessage(err instanceof Error ? err.message : 'Gagal memvalidasi promo.')
    } finally {
      setCheckingPromo(false)
    }
  }, [promoCode, subtotal])

  const handleRemovePromo = useCallback(() => {
    setAppliedPromo(null)
    setPromoDiscount(0)
    setPromoCode('')
    setPromoMessage('')
  }, [])

  const handleToggleUsePoints = useCallback((enable: boolean) => {
    if (enable) {
      handleRemovePromo()
      const minPts = loyaltySettings?.min_redemption_points ?? 5
      const available = member?.points_balance ?? 0
      const capBySubtotal = loyaltySettings?.point_value_rupiah
        ? Math.floor(((loyaltySettings.max_discount_percentage / 100) * subtotal) / loyaltySettings.point_value_rupiah)
        : available
      const maxRedeemable = Math.min(available, capBySubtotal)
      if (maxRedeemable < minPts) {
        setUsePoints(false)
        setPointsToRedeem(0)
        return
      }
      setUsePoints(true)
      setPointsToRedeem(minPts)
    } else {
      setUsePoints(false)
      setPointsToRedeem(0)
    }
  }, [handleRemovePromo, loyaltySettings, member, subtotal])

  const loyaltyBounds = useMemo(() => {
    if (!member || !loyaltySettings?.is_active) {
      return { canRedeem: false, minPts: 0, maxRedeemable: 0 }
    }
    const minPts = loyaltySettings.min_redemption_points
    const capBySubtotal =
      loyaltySettings.point_value_rupiah > 0
        ? Math.floor(
            ((loyaltySettings.max_discount_percentage / 100) * subtotal) /
              loyaltySettings.point_value_rupiah,
          )
        : 0
    const maxRedeemable = Math.min(member.points_balance, capBySubtotal)
    return {
      canRedeem: maxRedeemable >= minPts,
      minPts,
      maxRedeemable,
    }
  }, [member, loyaltySettings, subtotal])

  const effectiveUsePoints = usePoints && loyaltyBounds.canRedeem
  const effectivePointsToRedeem = effectiveUsePoints
    ? Math.min(loyaltyBounds.maxRedeemable, Math.max(loyaltyBounds.minPts, pointsToRedeem))
    : 0
  const displayedPointsToRedeem = effectiveUsePoints
    ? Math.min(loyaltyBounds.maxRedeemable, Math.max(0, pointsToRedeem))
    : 0

  const pointsDiscount = useMemo(() => {
    if (!effectiveUsePoints || !loyaltySettings || effectivePointsToRedeem <= 0) {
      return 0
    }
    const nominal = effectivePointsToRedeem * loyaltySettings.point_value_rupiah
    const maxDiscount = (loyaltySettings.max_discount_percentage / 100) * subtotal
    return Math.min(nominal, maxDiscount, subtotal)
  }, [effectiveUsePoints, loyaltySettings, effectivePointsToRedeem, subtotal])

  const finalTotal = Math.max(0, subtotal - promoDiscount - pointsDiscount)

  useEffect(() => {
    try {
      localStorage.setItem('satuang-cart', JSON.stringify(cart))
    } catch {
      // storage unavailable
    }
  }, [cart])

  const refreshMenu = useCallback(async () => {
    const data = await getMenu()
    setMenu(data.products)
    setFeaturedProductIds(data.featured_product_ids ?? [])
    setBundles(data.bundles ?? [])
    setCategories(data.categories)
    setBanners(data.banners ?? [])
    return data
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    setLoadError('')
    refreshMenu()
      .catch((error) => {
        if (!active) return
        setLoadError(
          error instanceof Error ? error.message : 'Katalog gagal dimuat.',
        )
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [refreshMenu])

  // Sinkronisasi realtime status menu (tersedia / stok habis) saat berada di menu, beranda, atau keranjang terbuka
  useEffect(() => {
    if (screen !== 'order-menu' && screen !== 'landing' && !cartOpen) return
    const syncMenuQuietly = () => {
      void refreshMenu().catch(() => {})
    }
    if (cartOpen) {
      syncMenuQuietly()
    }
    const timer = setInterval(syncMenuQuietly, 5000)
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncMenuQuietly()
      }
    }
    window.addEventListener('focus', syncMenuQuietly)
    document.addEventListener('visibilitychange', handleVisibility)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', syncMenuQuietly)
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [screen, cartOpen, refreshMenu])

  const filtered = useMemo(() => {
    return menu.filter((item) => {
      const matchCategory =
        category === 'semua'
          ? true
          : (item.category?.slug ?? '').toLowerCase() === category.toLowerCase()
      const matchQuery =
        !query.trim() ||
        item.name.toLowerCase().includes(query.trim().toLowerCase())
      return matchCategory && matchQuery
    })
  }, [menu, category, query])

  const startOrdering = useCallback(() => {
    setIsOrderingSession(true)
    sessionStorage.setItem('satuang-ordering-session', 'true')
    moveTo('order-menu')
  }, [moveTo])

  const handleConfirmGuestName = useCallback((name: string) => {
    setGuestName(name)
    setCheckoutName(name)
    localStorage.setItem('satuang-guest-name', name)
    sessionStorage.setItem('satuang-ordering-session', 'true')
    setIsOrderingSession(true)
    moveTo('order-menu')
  }, [moveTo])

  const resetGuestSession = useCallback(() => {
    localStorage.removeItem('satuang-guest-name')
    setGuestName('')
    setCheckoutName('')
  }, [])

  const chooseMember = useCallback(() => {
    if (member) moveTo('member-home')
    else moveTo('login')
  }, [member, moveTo])

  const signOutMember = useCallback(async () => {
    try {
      await logoutMember()
    } catch {
      // ignore
    }
    localStorage.removeItem('satuang-customer-token')
    sessionStorage.removeItem('satuang-ordering-session')
    setMember(null)
    setUsePoints(false)
    setPointsToRedeem(0)
    setIsOrderingSession(false)
    setOrders([])
    await fetchOrders()
    moveTo('landing')
  }, [fetchOrders, moveTo])

  const submitRegister = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setAuthError('')
    const name = authName.trim()
    const email = authEmail.trim().toLowerCase()
    const phone = authPhone.trim()

    if (!name) return setAuthError('Nama lengkap wajib diisi.')
    if (!email.includes('@')) return setAuthError('Masukkan alamat email yang valid.')
    if (!/^08[0-9]{8,12}$/.test(phone)) {
      return setAuthError('Nomor HP/WA tidak valid. Format: 08xxxxxxxxxx (10-14 digit).')
    }
    if (authPassword.length < 8) {
      return setAuthError('Kata sandi minimal 8 karakter.')
    }
    if (authPassword !== authConfirm) {
      return setAuthError('Konfirmasi kata sandi belum cocok.')
    }

    if (authBusy) return
    setAuthBusy(true)
    try {
      const res = await registerMember({
        name,
        email,
        phone,
        password: authPassword,
        password_confirmation: authConfirm,
      })
      localStorage.setItem('satuang-customer-token', res.token)
      sessionStorage.setItem('satuang-ordering-session', 'true')
      setIsOrderingSession(true)
      setOrders([])
      setAuthPassword('')
      setAuthConfirm('')
      setAuthPhone('')
      if (returnToCartAfterAuthRef.current) {
        returnToCartAfterAuthRef.current = false
        navigate('/menu')
        setCartOpen(true)
        setMember(res.customer)
      } else {
        setMember(res.customer)
        moveTo('member-home')
      }
      void fetchOrders()
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Pendaftaran Member gagal.')
    } finally {
      setAuthBusy(false)
    }
  }, [authBusy, authName, authEmail, authPhone, authPassword, authConfirm, fetchOrders, moveTo, navigate, setCartOpen])

  const submitLogin = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (authBusy) return
    setAuthError('')
    const identifier = authEmail.trim()
    if (!identifier || !authPassword) {
      return setAuthError('Masukkan email/nomor HP dan kata sandi.')
    }

    setAuthBusy(true)
    try {
      const res = await loginMember({
        identifier,
        password: authPassword,
      })
      localStorage.setItem('satuang-customer-token', res.token)
      sessionStorage.setItem('satuang-ordering-session', 'true')
      setIsOrderingSession(true)
      setOrders([])
      setAuthPassword('')
      if (returnToCartAfterAuthRef.current) {
        returnToCartAfterAuthRef.current = false
        navigate('/menu')
        setCartOpen(true)
        setMember(res.customer)
      } else {
        setMember(res.customer)
        moveTo('member-home')
      }
      void fetchOrders()
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Email/No. HP atau kata sandi tidak cocok.')
    } finally {
      setAuthBusy(false)
    }
  }, [authBusy, authEmail, authPassword, fetchOrders, moveTo, navigate, setCartOpen])

  const passwordResetNotice = useCallback(() => {
    setAuthNotice('Untuk reset kata sandi, silakan hubungi kasir atau barista di outlet SA.TUANG.')
  }, [])

  const removeUnavailableCartItems = useCallback(() => {
    const keys =
      stockAlertModal?.unavailableKeys.length
        ? stockAlertModal.unavailableKeys
        : Object.keys(unavailableCartReasons)
    if (keys.length > 0) {
      dispatch({ type: 'remove_keys', keys })
    }
    setCheckoutError('')
    setStockAlertModal(null)
  }, [stockAlertModal, unavailableCartReasons])

  const submitOrder = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (submittingRef.current) return

    const unavailableEntries = lines.filter((line) => Boolean(unavailableCartReasons[line.key]))
    if (unavailableEntries.length > 0) {
      const names = unavailableEntries.map((line) => `${line.name} (${unavailableCartReasons[line.key]})`).join(', ')
      const msg = `Menu berikut stoknya sudah habis dan tidak bisa dipesan: ${names}. Hapus item tersebut dari keranjang untuk melanjutkan.`
      setCheckoutError(msg)
      setStockAlertModal({
        title: 'Menu di keranjang sudah habis',
        message: msg,
        unavailableKeys: unavailableEntries.map((l) => l.key),
      })
      return
    }

    const resolvedName = member ? member.name.trim() : checkoutName.trim()
    if (!resolvedName) {
      setCheckoutError('Nama pemesan wajib diisi.')
      return
    }
    const rawGuestPhone = checkoutPhone.trim()
    if (!member && rawGuestPhone) {
      const normalizedGuestPhone = rawGuestPhone.replace(/[^0-9+]/g, '').replace(/^(\+62|62)/, '0')
      if (!/^08[0-9]{8,12}$/.test(normalizedGuestPhone)) {
        setCheckoutError('Format nomor HP tidak valid. Gunakan format Indonesia (contoh: 08123456789).')
        return
      }
    }

    submittingRef.current = true
    setCheckoutError('')
    setSubmitting(true)

    try {
      const res = await createCashOrder(
        {
          customer_name: resolvedName,
          ...(member?.phone
            ? { customer_phone: member.phone }
            : checkoutPhone.trim()
            ? { customer_phone: checkoutPhone.trim() }
            : {}),
          ...(member ? {} : { guest_device_token: deviceToken }),
          payment_method: paymentMethod,
          ...(appliedPromo && promoDiscount > 0 ? { promo_code: appliedPromo.code } : {}),
          ...(member && effectiveUsePoints && effectivePointsToRedeem > 0
            ? { points_redeemed: effectivePointsToRedeem }
            : {}),
          items: lines.map((line) => ({
            ...(line.bundle_id ? { bundle_id: line.bundle_id } : { product_id: line.product_id }),
            quantity: line.quantity,
            ...(line.selected_options && Object.keys(line.selected_options).length > 0
              ? { selected_options: line.selected_options }
              : {}),
            ...(line.addon_ids && line.addon_ids.length > 0
              ? { addon_ids: line.addon_ids }
              : {}),
          })),
        },
        idempotencyKey.current,
      )

      dispatch({ type: 'clear' })
      handleRemovePromo()
      setUsePoints(false)
      setPointsToRedeem(0)
      idempotencyKey.current = generateUUID()
      if (member) {
        setCheckoutName(member.name)
      } else {
        const savedName = checkoutName.trim()
        setGuestName(savedName)
        setCheckoutName(savedName)
        if (savedName) {
          localStorage.setItem('satuang-guest-name', savedName)
        }
      }
      setCheckoutPhone('')
      setCartOpen(false)
      await Promise.all([fetchOrders(), refreshMemberProfile()])
      moveTo('orders')

      if (paymentMethod === 'midtrans') {
        if (res.order.payment_status === 'BERHASIL') {
          setAuthNotice('Pesanan Anda berhasil dikonfirmasi dan segera disiapkan!')
        } else if (res.order.snap_token) {
          triggerSnapPayment(res.order.snap_token, res.order.snap_redirect_url)
        } else if (res.order.snap_redirect_url) {
          window.location.assign(res.order.snap_redirect_url)
        } else {
          setAuthNotice('Pembayaran online belum berhasil dimuat otomatis. Tekan tombol Perbarui status pada pesanan Anda.')
        }
      }
    } catch (error) {
      const errMsg = error instanceof Error ? error.message : 'Pesanan belum dapat dibuat.'
      setCheckoutError(errMsg)
      if (/habis|tidak tersedia|stok|nonaktif/i.test(errMsg)) {
        const fresh = await refreshMenu().catch(() => null)
        const freshProds = fresh?.products ?? menu
        const freshBundles = fresh?.bundles ?? bundles
        const staleKeys = lines
          .filter((l) => {
            if (l.bundle_id) {
              const b = freshBundles.find((x) => x.id === l.bundle_id)
              return (
                !b ||
                !b.is_active ||
                Boolean(
                  b.components?.some(
                    (c) =>
                      !c.product ||
                      c.product.is_active === false ||
                      !c.product.is_available ||
                      c.product.deleted_at,
                  ),
                )
              )
            }
            if (l.product_id) {
              const p = freshProds.find((x) => x.id === l.product_id)
              if (!p || !p.is_available) return true
              if (l.addon_ids?.length && p.addons) {
                return p.addons.some((a) => l.addon_ids!.includes(a.id) && !a.is_available)
              }
            }
            return false
          })
          .map((l) => l.key)
        setStockAlertModal({
          title: 'Maaf, stok menu baru saja habis',
          message: errMsg,
          unavailableKeys: staleKeys,
        })
      }
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }, [
    member,
    checkoutName,
    checkoutPhone,
    deviceToken,
    paymentMethod,
    appliedPromo,
    promoDiscount,
    effectiveUsePoints,
    effectivePointsToRedeem,
    lines,
    menu,
    bundles,
    unavailableCartReasons,
    refreshMenu,
    handleRemovePromo,
    setCartOpen,
    fetchOrders,
    refreshMemberProfile,
    moveTo,
    triggerSnapPayment,
  ])

  const copyOrderNumber = useCallback((num: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard
        .writeText(num)
        .then(() => {
          setAuthNotice(`Kode pesanan ${num} berhasil disalin.`)
        })
        .catch(() => {
          setAuthNotice('Tidak dapat menyalin otomatis. Salin kode pesanan secara manual.')
        })
    }
  }, [])

  const lookupOrder = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setLookupError('')
    setLookupResult(null)
    setLookupBusy(true)
    try {
      const result = await trackOrder(
        lookupOrderNumber.trim(),
        lookupName.trim(),
      )
      setLookupResult(result.order)
    } catch (error) {
      setLookupError(
        error instanceof Error ? error.message : 'Pesanan tidak ditemukan.',
      )
    } finally {
      setLookupBusy(false)
    }
  }, [lookupOrderNumber, lookupName])

  const recoverOrder = useCallback(async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setRecoveryError('')
    setRecoveredOrders([])
    const name = recoveryName.trim()
    const phone = recoveryPhone.trim()
    if (!name) {
      setRecoveryError('Masukkan nama pada pesanan untuk verifikasi.')
      return
    }
    if (!phone) {
      setRecoveryError('Masukkan nomor HP yang digunakan saat memesan.')
      return
    }

    setRecoveryBusy(true)
    try {
      const res = await recoverOrdersByPhone(phone, name)
      setRecoveredOrders(res.orders)
    } catch (error) {
      setRecoveryError(
        error instanceof Error
          ? error.message
          : 'Tidak ditemukan pesanan dengan nama dan nomor HP tersebut.',
      )
    } finally {
      setRecoveryBusy(false)
    }
  }, [recoveryName, recoveryPhone])

  const [completingOrderNumber, setCompletingOrderNumber] = useState<string | null>(null)
  const [cancellingOrderNumber, setCancellingOrderNumber] = useState<string | null>(null)

  const handleCompleteOrder = useCallback(async (orderNumber: string, customerName?: string) => {
    setCompletingOrderNumber(orderNumber)
    try {
      const res = await completeCustomerOrder(orderNumber, deviceToken, customerName)
      setAuthNotice(res.message || 'Pesanan berhasil diselesaikan. Terima kasih!')
      await Promise.all([fetchOrders(), refreshMemberProfile()])
      setLookupResult((prev) => {
        if (prev && prev.order_number === orderNumber) {
          return { ...prev, order_status: 'SELESAI' }
        }
        return prev
      })
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : 'Pesanan belum dapat diselesaikan.')
    } finally {
      setCompletingOrderNumber(null)
    }
  }, [deviceToken, fetchOrders, refreshMemberProfile])

  const handleCancelOrder = useCallback(async (orderNumber: string) => {
    setCancellingOrderNumber(orderNumber)
    try {
      const res = await cancelCustomerOrder(orderNumber, deviceToken)
      setAuthNotice(res.message || `Pesanan ${orderNumber} berhasil dibatalkan.`)
      await Promise.all([fetchOrders(), refreshMemberProfile()])
      return true
    } catch (err) {
      setAuthNotice(err instanceof Error ? err.message : 'Pesanan belum dapat dibatalkan.')
      await Promise.all([fetchOrders(), refreshMemberProfile()])
      return false
    } finally {
      setCancellingOrderNumber(null)
    }
  }, [deviceToken, fetchOrders, refreshMemberProfile])

  const value = useMemo(
    () => ({
      screen,
      moveTo,
      deviceToken,
      guestName,
      setGuestName,
      member,
      isMember,
      sessionMode,
      isOrderingSession,
      activeOrderingSession,
      hasEntered,
      signOutMember,
      handleConfirmGuestName,
      resetGuestSession,
      handleResetGuestSession,
      startOrdering,
      chooseMember,
      openMemberAuthFromCart,
      authName,
      setAuthName,
      authEmail,
      setAuthEmail,
      authPhone,
      setAuthPhone,
      authPassword,
      setAuthPassword,
      authConfirm,
      setAuthConfirm,
      authError,
      setAuthError,
      authNotice,
      setAuthNotice,
      authBusy,
      submitLogin,
      submitRegister,
      passwordResetNotice,
      menu,
      featuredProductIds,
      bundles,
      categories,
      banners,
      loading,
      loadError,
      category,
      setCategory,
      query,
      setQuery,
      filtered,
      cart,
      lines,
      itemCount,
      subtotal,
      finalTotal,
      dispatch,
      cartOpen,
      setCartOpen,
      detailModalOpen,
      setDetailModalOpen,
      closeCartAndNavigate,
      cartToast,
      setCartToast,
      showCartToast,
      checkoutName,
      setCheckoutName,
      checkoutPhone,
      setCheckoutPhone,
      checkoutError,
      setCheckoutError,
      unavailableCartReasons,
      stockAlertModal,
      setStockAlertModal,
      removeUnavailableCartItems,
      submitting,
      paymentMethod,
      setPaymentMethod,
      submitOrder,
      promoCode,
      setPromoCode,
      appliedPromo,
      promoDiscount,
      promoMessage,
      checkingPromo,
      handleApplyPromo,
      handleRemovePromo,
      loyaltySettings,
      usePoints: effectiveUsePoints,
      pointsToRedeem: displayedPointsToRedeem,
      setPointsToRedeem,
      pointsDiscount,
      handleToggleUsePoints,
      orders,
      ordersError,
      isRefreshingOrders,
      fetchOrders,
      completingOrderNumber,
      handleCompleteOrder,
      cancellingOrderNumber,
      handleCancelOrder,
      triggerSnapPayment,
      copyOrderNumber,
      guestOfferOpen,
      setGuestOfferOpen,
      lookupOrderNumber,
      setLookupOrderNumber,
      lookupName,
      setLookupName,
      lookupError,
      lookupBusy,
      lookupResult,
      setLookupResult,
      lookupOrder,
      recoveryName,
      setRecoveryName,
      recoveryPhone,
      setRecoveryPhone,
      recoveryError,
      recoveryBusy,
      recoveredOrders,
      recoverOrder,
    }),
    [
      screen,
      moveTo,
      deviceToken,
      guestName,
      member,
      isMember,
      sessionMode,
      isOrderingSession,
      activeOrderingSession,
      hasEntered,
      signOutMember,
      handleConfirmGuestName,
      resetGuestSession,
      handleResetGuestSession,
      startOrdering,
      chooseMember,
      openMemberAuthFromCart,
      authName,
      authEmail,
      authPhone,
      authPassword,
      authConfirm,
      authError,
      authNotice,
      authBusy,
      submitLogin,
      submitRegister,
      passwordResetNotice,
      menu,
      featuredProductIds,
      bundles,
      categories,
      banners,
      loading,
      loadError,
      category,
      query,
      filtered,
      cart,
      lines,
      itemCount,
      subtotal,
      finalTotal,
      dispatch,
      cartOpen,
      setCartOpen,
      detailModalOpen,
      closeCartAndNavigate,
      cartToast,
      showCartToast,
      checkoutName,
      checkoutPhone,
      checkoutError,
      unavailableCartReasons,
      stockAlertModal,
      removeUnavailableCartItems,
      submitting,
      paymentMethod,
      submitOrder,
      promoCode,
      appliedPromo,
      promoDiscount,
      promoMessage,
      checkingPromo,
      handleApplyPromo,
      handleRemovePromo,
      loyaltySettings,
      effectiveUsePoints,
      displayedPointsToRedeem,
      pointsDiscount,
      handleToggleUsePoints,
      orders,
      ordersError,
      isRefreshingOrders,
      fetchOrders,
      completingOrderNumber,
      handleCompleteOrder,
      cancellingOrderNumber,
      handleCancelOrder,
      triggerSnapPayment,
      copyOrderNumber,
      guestOfferOpen,
      setGuestOfferOpen,
      lookupOrderNumber,
      lookupName,
      lookupError,
      lookupBusy,
      lookupResult,
      setLookupResult,
      lookupOrder,
      recoveryName,
      recoveryPhone,
      recoveryError,
      recoveryBusy,
      recoveredOrders,
      recoverOrder,
    ],
  )

  return <CustomerContext.Provider value={value}>{children}</CustomerContext.Provider>
}

export function useCustomer() {
  const context = useContext(CustomerContext)
  if (!context) {
    throw new Error('useCustomer must be used within a CustomerProvider')
  }
  return context
}
