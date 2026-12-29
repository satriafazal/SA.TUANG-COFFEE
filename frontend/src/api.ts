import type { OrderReceipt, Product, ProductAddon, ProductOptionGroup, Category, TrackedOrder, CustomerBundle, CustomerProfile, CustomerOrderRecord } from './types'

const API_ROOT = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1')
  .trim()
  .replace(/\/+$/, '')

function notifyAuthExpired(scope: 'staff' | 'customer') {
  if (scope === 'staff') {
    localStorage.removeItem('satuang-token')
    localStorage.removeItem('satuang-staff')
  } else {
    localStorage.removeItem('satuang-customer-token')
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('satuang:auth-expired', { detail: { scope } }))
  }
}

function sanitizeErrorMessage(rawMessage: unknown, fallback: string): string {
  if (!rawMessage || typeof rawMessage !== 'string') return fallback
  const trimmed = rawMessage.trim()
  if (!trimmed) return fallback

  if (trimmed.includes('No query results for model')) {
    if (trimmed.includes('Order')) return 'Data pesanan tidak ditemukan.'
    if (trimmed.includes('Product')) return 'Data menu tidak ditemukan.'
    if (trimmed.includes('Category')) return 'Data kategori tidak ditemukan.'
    if (trimmed.includes('Promotion')) return 'Data promo tidak ditemukan.'
    if (trimmed.includes('Bundle')) return 'Data paket menu tidak ditemukan.'
    if (trimmed.includes('Banner')) return 'Data banner tidak ditemukan.'
    if (trimmed.includes('User')) return 'Data pengguna atau staf tidak ditemukan.'
    return 'Data yang diminta tidak ditemukan.'
  }

  const lower = trimmed.toLowerCase()
  if (lower === 'unauthenticated.' || lower.includes('unauthenticated')) {
    return 'Sesi masuk Anda telah berakhir. Silakan masuk kembali.'
  }
  if (lower.includes('this action is unauthorized')) {
    return 'Anda tidak memiliki izin untuk melakukan tindakan ini.'
  }
  if (lower.includes('too many attempts')) {
    return 'Terlalu banyak percobaan dalam waktu singkat. Tunggu sebentar lalu coba lagi.'
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed') ||
    lower.includes('network request failed')
  ) {
    return 'Tidak dapat terhubung ke layanan. Periksa koneksi internet Anda lalu coba lagi.'
  }
  if (
    lower.includes('sqlstate') ||
    lower.includes('syntax error') ||
    lower.includes('unexpected token') ||
    lower.includes('curl error') ||
    lower.includes('connection refused') ||
    lower.includes('internal server error') ||
    lower === 'server error' ||
    lower.includes('csrf token mismatch') ||
    lower.includes('call to ') ||
    lower.includes('undefined ') ||
    lower.includes('cannot read propert') ||
    lower.includes('stack trace') ||
    lower.includes('exception')
  ) {
    return fallback
  }

  return trimmed
}

function friendlyHttpFallback(status: number, defaultFallback: string): string {
  if (status === 401) return 'Sesi masuk Anda telah berakhir. Silakan masuk kembali.'
  if (status === 403) return 'Anda tidak memiliki izin untuk melakukan tindakan ini.'
  if (status === 404) return 'Data yang diminta tidak ditemukan.'
  if (status === 413) return 'Ukuran berkas terlalu besar. Gunakan gambar dengan ukuran lebih kecil.'
  if (status === 429) return 'Terlalu banyak percobaan dalam waktu singkat. Tunggu sebentar lalu coba lagi.'
  if (status === 502 || status === 503 || status === 504) {
    return 'Layanan sedang sibuk atau dalam pemeliharaan. Silakan coba beberapa saat lagi.'
  }
  if (status >= 500) {
    return 'Terjadi gangguan sementara pada sistem. Silakan coba beberapa saat lagi.'
  }
  return defaultFallback
}

function friendlyNetworkErrorMessage(): string {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return 'Koneksi internet sedang terputus. Periksa jaringan Anda lalu coba lagi.'
  }
  return 'Tidak dapat terhubung ke layanan. Periksa koneksi internet Anda lalu coba lagi.'
}

async function request<T>(path: string, options?: RequestInit): Promise<T> {
  const staffToken = localStorage.getItem('satuang-token')
  const customerToken = localStorage.getItem('satuang-customer-token')
  const isStaffPath =
    path.startsWith('/admin') ||
    path.startsWith('/cashier') ||
    path.startsWith('/auth')
  const isPublicPromoPath = path === '/promotions/validate'
  const token = isStaffPath ? staffToken : isPublicPromoPath ? null : customerToken

  let response: Response
  try {
    response = await fetch(`${API_ROOT}${path}`, {
      ...options,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options?.headers,
      },
    })
  } catch {
    throw new Error(friendlyNetworkErrorMessage())
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  const isJsonResponse = contentType.includes('application/json') || contentType.includes('+json')
  const rawText = await response.text().catch(() => '')

  let body: Record<string, unknown> = {}
  if (rawText) {
    try {
      body = JSON.parse(rawText) as Record<string, unknown>
    } catch {
      if (response.ok && !isJsonResponse) {
        throw new Error(
          'Layanan aplikasi belum terhubung dengan benar. Silakan muat ulang halaman atau hubungi admin toko.',
        )
      }
      body = {}
    }
  } else if (response.ok && !isJsonResponse && response.status !== 204) {
    throw new Error(
      'Layanan aplikasi belum terhubung dengan benar. Silakan muat ulang halaman atau hubungi admin toko.',
    )
  }

  if (!response.ok) {
    if (
      response.status === 401 &&
      token &&
      !path.includes('/login') &&
      !path.includes('/register')
    ) {
      notifyAuthExpired(isStaffPath ? 'staff' : 'customer')
    }
    const errorsObj = (body.errors && typeof body.errors === 'object' ? body.errors : {}) as Record<string, unknown>
    const firstError = Object.values(errorsObj).flat()[0]
    const raw = firstError?.toString() ?? (typeof body.message === 'string' ? body.message : undefined)
    const fallback = friendlyHttpFallback(response.status, 'Terjadi kesalahan. Silakan coba lagi.')
    throw new Error(sanitizeErrorMessage(raw, fallback))
  }
  return body as T
}

export type CustomerBanner = {
  id: number
  title: string
  subtitle: string | null
  image_path: string | null
  link_url: string | null
}

export async function getMenu() {
  return request<{
    categories: Category[]
    products: Product[]
    bundles?: CustomerBundle[]
    banners?: CustomerBanner[]
    featured_product_ids?: number[]
  }>('/menu')
}

export function createCashOrder(input: {
  customer_name: string
  customer_phone?: string
  guest_device_token?: string
  payment_method: 'cash' | 'midtrans' | 'qris' | 'va'
  promo_code?: string
  points_redeemed?: number
  items: Array<{ product_id?: number; bundle_id?: number; quantity: number; special_instructions?: string; selected_options?: Record<string, string>; addon_ids?: number[] }>
}, idempotencyKey: string) {
  return request<OrderReceipt>('/orders', {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(input),
  })
}

export function getMyOrders(deviceToken?: string) {
  const query = deviceToken ? `?device_token=${encodeURIComponent(deviceToken)}` : ''
  return request<{ orders: CustomerOrderRecord[] }>(`/orders/my-orders${query}`)
}

export function registerMember(input: {
  name: string
  email: string
  phone: string
  password: string
  password_confirmation: string
}) {
  return request<{
    token: string
    customer: CustomerProfile
    message: string
  }>('/members/register', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function loginMember(input: {
  identifier: string
  password: string
}) {
  return request<{
    token: string
    customer: CustomerProfile
    message: string
  }>('/members/login', {
    method: 'POST',
    body: JSON.stringify(input),
  })
}

export function getMemberMe() {
  return request<{ customer: CustomerProfile }>('/members/me')
}

export function logoutMember() {
  return request<{ message: string }>('/members/logout', { method: 'POST' })
}

export type PromoValidationResult = {
  valid: boolean
  message: string
  promo?: {
    id: number
    code: string
    name: string
    discount_type: 'fixed' | 'percent'
    discount_value: number
    min_spend: number
    max_discount: number | null
  }
  discount_amount?: number
  discount_amount_formatted?: string
}

export function validatePromoCode(code: string, subtotal: number) {
  return request<PromoValidationResult>('/promotions/validate', {
    method: 'POST',
    body: JSON.stringify({ code, subtotal }),
  })
}

export function trackOrder(orderNumber: string, customerName: string) {
  const query = new URLSearchParams({ customer_name: customerName })
  return request<TrackedOrder>(`/orders/${encodeURIComponent(orderNumber)}/status?${query}`)
}

export type RecoveredOrderSummary = {
  order_number: string
  daily_ticket_number?: string | null
  customer_name: string
  order_status: string
  payment_status: string
  total: string
  created_at: string
}

export function recoverOrdersByPhone(phone: string, customerName: string) {
  const query = new URLSearchParams({ phone, customer_name: customerName })
  return request<{ orders: RecoveredOrderSummary[] }>(`/orders/recover?${query}`)
}

export function completeCustomerOrder(orderNumber: string, deviceToken?: string, customerName?: string) {
  return request<{ order: CustomerOrderRecord; message: string }>(`/orders/${encodeURIComponent(orderNumber)}/complete`, {
    method: 'POST',
    headers: {
      ...(deviceToken ? { 'X-Device-Token': deviceToken } : {}),
    },
    body: JSON.stringify({
      device_token: deviceToken,
      customer_name: customerName,
    }),
  })
}

export function cancelCustomerOrder(orderNumber: string, deviceToken?: string) {
  return request<{ order: CustomerOrderRecord; message: string }>(`/orders/${encodeURIComponent(orderNumber)}/cancel`, {
    method: 'POST',
    headers: {
      ...(deviceToken ? { 'X-Device-Token': deviceToken } : {}),
    },
    body: JSON.stringify({
      ...(deviceToken ? { device_token: deviceToken } : {}),
    }),
  })
}

export function syncPaymentStatus(orderNumber: string, deviceToken?: string, customerName?: string) {
  return request<{ order: CustomerOrderRecord; message: string }>(`/orders/${encodeURIComponent(orderNumber)}/sync-payment`, {
    method: 'POST',
    headers: {
      ...(deviceToken ? { 'X-Device-Token': deviceToken } : {}),
    },
    body: JSON.stringify({
      ...(deviceToken ? { device_token: deviceToken } : {}),
      ...(customerName ? { customer_name: customerName } : {}),
    }),
  })
}

export type StaffUser = { id: number; name: string; email: string; role: string; permissions: string[] }
export type StaffOrder = {
  id: number
  user_id?: number | null
  order_number: string
  daily_ticket_number?: string | null
  customer_name: string
  customer_phone: string | null
  order_status: string
  payment_status: string
  payment_method: string
  subtotal: string
  discount_total: string
  points_discount: string
  total: string
  cancellation_type?: 'customer' | 'expired' | 'system' | null
  cancellation_reason?: string | null
  created_at: string
  expires_at?: string | null
  items: Array<{ id: number; product_name_snapshot: string; item_type: string; quantity: number; unit_price: string; line_total: string; special_instructions: string | null; preparation_status: 'MENUNGGU' | 'DIPROSES' | 'SIAP' }>
  payments: Array<{ id?: number; method: string; status: string; amount: string; verified_by?: number | null; verified_at?: string | null }>
}

export function getCurrentStaff() {
  return request<{ user: StaffUser }>('/auth/me').then((result) => result.user)
}

export async function loginStaff(email: string, password: string) {
  const result = await request<{ token: string; user: StaffUser }>('/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) })
  localStorage.setItem('satuang-token', result.token)
  localStorage.setItem('satuang-staff', JSON.stringify(result.user))
  return result.user
}

export function logoutStaff() {
  return request<{ message: string }>('/auth/logout', { method: 'POST' }).finally(() => {
    localStorage.removeItem('satuang-token')
    localStorage.removeItem('satuang-staff')
  })
}

export type AdminCategory = Category & {
  description: string | null
  is_active: boolean
  products_count: number
  children_count?: number
}
export type AdminItemType = 'food' | 'drink' | 'other'
export type AdminProduct = Omit<Product, 'item_type' | 'category'> & {
  item_type: AdminItemType
  is_active: boolean
  category?: Pick<AdminCategory, 'id' | 'parent_id' | 'name' | 'slug' | 'item_type' | 'sort_order'> | null
}
export type AdminDashboard = {
  stats: {
    active_categories: number
    active_products: number
    unavailable_products: number
    active_bundles?: number
    active_promotions?: number
    active_staff?: number
    open_orders: number
    today_revenue?: number
    today_paid_orders?: number
    month_revenue?: number
    month_paid_orders?: number
  }
  recent_orders: Array<{ order_number: string; customer_name: string; order_status: string; payment_status: string; total: string; created_at: string }>
}
export type AdminCategoryInput = {
  parent_id?: number | null
  name: string
  item_type?: 'drink' | 'food'
  slug?: string
  description: string | null
  sort_order?: number
  is_active: boolean
}
export type AdminProductInput = {
  category_id: number | null
  name: string
  slug?: string
  description: string | null
  item_type: AdminItemType
  price: number
  image_path: string | null
  allow_notes: boolean
  option_groups?: ProductOptionGroup[] | null
  addon_ids?: number[]
  is_available: boolean
  is_active: boolean
}

export type AdminAddon = ProductAddon & {
  is_active: boolean
  products_count?: number
}

export type AdminAddonInput = {
  name: string
  price: number
  is_available: boolean
  is_active: boolean
}

export function getAdminDashboard() {
  return request<AdminDashboard>('/admin/dashboard')
}

export function getAdminCategories() {
  return request<{ categories: AdminCategory[] }>('/admin/categories')
}

export function createAdminCategory(input: AdminCategoryInput) {
  return request<{ category: AdminCategory }>('/admin/categories', { method: 'POST', body: JSON.stringify(input) })
}

export function updateAdminCategory(categoryId: number, input: AdminCategoryInput) {
  return request<{ category: AdminCategory }>(`/admin/categories/${categoryId}`, { method: 'PUT', body: JSON.stringify(input) })
}

export function deleteAdminCategory(categoryId: number) {
  return request<void>(`/admin/categories/${categoryId}`, { method: 'DELETE' })
}

export function getAdminProducts() {
  return request<{ products: AdminProduct[] }>('/admin/products')
}

export function createAdminProduct(input: AdminProductInput) {
  return request<{ product: AdminProduct }>('/admin/products', { method: 'POST', body: JSON.stringify(input) })
}

export function updateAdminProduct(productId: number, input: AdminProductInput) {
  return request<{ product: AdminProduct }>(`/admin/products/${productId}`, { method: 'PUT', body: JSON.stringify(input) })
}

export function deleteAdminProduct(productId: number) {
  return request<void>(`/admin/products/${productId}`, { method: 'DELETE' })
}

export function getAdminAddons() {
  return request<{ addons: AdminAddon[] }>('/admin/addons')
}

export function createAdminAddon(input: AdminAddonInput) {
  return request<{ addon: AdminAddon }>('/admin/addons', { method: 'POST', body: JSON.stringify(input) })
}

export function updateAdminAddon(addonId: number, input: AdminAddonInput) {
  return request<{ addon: AdminAddon }>(`/admin/addons/${addonId}`, { method: 'PUT', body: JSON.stringify(input) })
}

export function deleteAdminAddon(addonId: number) {
  return request<void>(`/admin/addons/${addonId}`, { method: 'DELETE' })
}

export type AdminBundle = {
  id: number
  category_id?: number | null
  category?: Pick<AdminCategory, 'id' | 'name' | 'slug' | 'sort_order'> | null
  name: string
  slug: string
  description: string | null
  price: string
  image_path: string | null
  is_active: boolean
  starts_at: string | null
  ends_at: string | null
  products: Array<{ id: number; name: string; price: string; item_type: string; is_available: boolean; pivot: { quantity: number } }>
}
export type AdminBundleInput = {
  category_id?: number | null
  name: string
  slug?: string
  description: string | null
  price: number
  image_path: string | null
  is_active: boolean
  starts_at: string | null
  ends_at: string | null
  components: Array<{ product_id: number; quantity: number }>
}

export function getAdminBundles() {
  return request<{ bundles: AdminBundle[] }>('/admin/bundles')
}

export function createAdminBundle(input: AdminBundleInput) {
  return request<{ bundle: AdminBundle }>('/admin/bundles', { method: 'POST', body: JSON.stringify(input) })
}

export function updateAdminBundle(bundleId: number, input: AdminBundleInput) {
  return request<{ bundle: AdminBundle }>(`/admin/bundles/${bundleId}`, { method: 'PUT', body: JSON.stringify(input) })
}

export function deleteAdminBundle(bundleId: number) {
  return request<void>(`/admin/bundles/${bundleId}`, { method: 'DELETE' })
}

export type AdminPromotion = {
  id: number
  code: string
  name: string
  description: string | null
  discount_type: 'fixed' | 'percent'
  discount_value: string
  min_spend: string
  max_discount: string | null
  is_active: boolean
  starts_at: string | null
  ends_at: string | null
}
export type AdminPromotionInput = {
  code: string
  name: string
  description: string | null
  discount_type: 'fixed' | 'percent'
  discount_value: number
  min_spend: number
  max_discount: number | null
  is_active: boolean
  starts_at: string | null
  ends_at: string | null
}

export function getAdminPromotions() {
  return request<{ promotions: AdminPromotion[] }>('/admin/promotions')
}

export function createAdminPromotion(input: AdminPromotionInput) {
  return request<{ promotion: AdminPromotion }>('/admin/promotions', { method: 'POST', body: JSON.stringify(input) })
}

export function updateAdminPromotion(promotionId: number, input: AdminPromotionInput) {
  return request<{ promotion: AdminPromotion }>(`/admin/promotions/${promotionId}`, { method: 'PUT', body: JSON.stringify(input) })
}

export function deleteAdminPromotion(promotionId: number) {
  return request<void>(`/admin/promotions/${promotionId}`, { method: 'DELETE' })
}

export type AdminBanner = {
  id: number
  title: string
  subtitle: string | null
  image_path: string | null
  link_url: string | null
  sort_order: number
  is_active: boolean
}
export type AdminBannerInput = {
  title: string
  subtitle: string | null
  image_path: string | null
  link_url: string | null
  sort_order: number
  is_active: boolean
}

export function getAdminBanners() {
  return request<{ banners: AdminBanner[] }>('/admin/banners')
}

export function createAdminBanner(input: AdminBannerInput) {
  return request<{ banner: AdminBanner }>('/admin/banners', { method: 'POST', body: JSON.stringify(input) })
}

export function updateAdminBanner(bannerId: number, input: AdminBannerInput) {
  return request<{ banner: AdminBanner }>(`/admin/banners/${bannerId}`, { method: 'PUT', body: JSON.stringify(input) })
}

export function deleteAdminBanner(bannerId: number) {
  return request<void>(`/admin/banners/${bannerId}`, { method: 'DELETE' })
}

export type AdminStaffUser = {
  id: number
  name: string
  email: string
  role: 'admin' | 'cashier'
  is_active: boolean
  created_at: string
}
export type AdminStaffInput = {
  name: string
  email: string
  password?: string
  role: 'admin' | 'cashier'
  is_active?: boolean
}

export function getAdminStaff() {
  return request<{ staff: AdminStaffUser[] }>('/admin/staff')
}

export function createAdminStaff(input: AdminStaffInput) {
  return request<{ staff: AdminStaffUser }>('/admin/staff', { method: 'POST', body: JSON.stringify(input) })
}

export function updateAdminStaff(userId: number, input: AdminStaffInput) {
  return request<{ staff: AdminStaffUser }>(`/admin/staff/${userId}`, { method: 'PUT', body: JSON.stringify(input) })
}

export function toggleAdminStaffStatus(userId: number) {
  return request<{ staff: AdminStaffUser }>(`/admin/staff/${userId}/toggle-status`, { method: 'PATCH' })
}

export type AdminOrderSummary = {
  total_orders: number
  paid_orders: number
  cancelled_orders: number
  total_revenue: number
  total_discount: number
  total_items_sold: number
  avg_order_value: number
  payment_breakdown: Array<{ method: string; count: number; total: number }>
  top_products: Array<{ name: string; item_type: string; quantity: number; revenue: number }>
}

export type AdminOrdersFilter = {
  q?: string
  status?: string
  payment_status?: string
  payment_method?: string
  channel?: '' | 'web' | 'walkin'
  date_from?: string
  date_to?: string
}

export function getAdminOrders(filters: AdminOrdersFilter = {}) {
  const query = new URLSearchParams()
  if (filters.q?.trim()) query.set('q', filters.q.trim())
  if (filters.status?.trim()) query.set('status', filters.status.trim())
  if (filters.payment_status?.trim()) query.set('payment_status', filters.payment_status.trim())
  if (filters.payment_method?.trim()) query.set('payment_method', filters.payment_method.trim())
  if (filters.channel?.trim()) query.set('channel', filters.channel.trim())
  if (filters.date_from?.trim()) query.set('date_from', filters.date_from.trim())
  if (filters.date_to?.trim()) query.set('date_to', filters.date_to.trim())
  return request<{ orders: StaffOrder[]; summary?: AdminOrderSummary }>(`/admin/orders${query.size ? `?${query}` : ''}`)
}

export type AdminAuditLog = {
  id: number
  action: string
  subject_type: string | null
  subject_id: string | null
  before_snapshot: string | null
  after_snapshot: string | null
  ip_address: string | null
  created_at: string
  actor_name: string | null
  actor_email: string | null
}

export function getAdminAuditLogs() {
  return request<{ audit_logs: AdminAuditLog[] }>('/admin/audit-logs')
}

export function getCashierOrders(arg1: boolean | string = '', arg2 = '') {
  const query = new URLSearchParams()
  if (typeof arg1 === 'boolean') {
    if (arg2.trim()) query.set('q', arg2.trim())
    return request<{ orders: StaffOrder[] }>(`/cashier/orders${arg1 ? '/completed' : ''}${query.size ? `?${query}` : ''}`)
  }
  if (arg1.trim()) query.set('q', arg1.trim())
  if (arg2) query.set('date', arg2)
  return request<{ orders: StaffOrder[] }>(`/cashier/orders${query.size ? `?${query}` : ''}`)
}

export type CashierProduct = {
  id: number
  category_id?: number | null
  name: string
  description?: string | null
  item_type: string
  price: string
  allow_notes?: boolean
  option_groups?: ProductOptionGroup[] | null
  addons?: ProductAddon[]
  category?: Category | null
  is_available: boolean
  image_path?: string | null
}

export type CashierAddon = {
  id: number
  name: string
  price: string
  is_available: boolean
}

export function getCashierProducts() {
  return request<{ categories?: Category[]; products: CashierProduct[]; bundles?: CustomerBundle[]; addons?: CashierAddon[] }>('/cashier/products')
}

export function createCashierWalkinOrder(input: {
  customer_name: string
  customer_phone?: string
  payment_method: 'cash' | 'qris' | 'edc'
  confirm_immediately: boolean
  promo_code?: string
  items: Array<{
    product_id?: number
    bundle_id?: number
    quantity: number
    special_instructions?: string
    selected_options?: Record<string, string>
    addon_ids?: number[]
  }>
}, idempotencyKey: string) {
  return request<{ order: StaffOrder; message: string }>('/cashier/orders', {
    method: 'POST',
    headers: { 'Idempotency-Key': idempotencyKey },
    body: JSON.stringify(input),
  })
}

export function updateCashierProductAvailability(productId: number, is_available: boolean) {
  return request<{ product: CashierProduct }>(`/cashier/products/${productId}/availability`, {
    method: 'PATCH',
    body: JSON.stringify({ is_available }),
  })
}

export function updateCashierAddonAvailability(addonId: number, is_available: boolean) {
  return request<{ addon: CashierAddon }>(`/cashier/addons/${addonId}/availability`, {
    method: 'PATCH',
    body: JSON.stringify({ is_available }),
  })
}

export function updateCashierBundleAvailability(bundleId: number, is_active: boolean) {
  return request<{ bundle: CustomerBundle }>(`/cashier/bundles/${bundleId}/availability`, {
    method: 'PATCH',
    body: JSON.stringify({ is_active }),
  })
}

export function confirmCashPayment(orderNumber: string) {
  return request<{ order: StaffOrder }>(`/cashier/orders/${encodeURIComponent(orderNumber)}/confirm-payment`, { method: 'POST' })
}

export function confirmOnlineOrder(orderNumber: string) {
  return request<{ order: StaffOrder }>(`/cashier/orders/${encodeURIComponent(orderNumber)}/confirm-online`, { method: 'POST' })
}

export function updatePreparationGroupStatus(orderNumber: string, itemType: string, status: 'DIPROSES' | 'SIAP') {
  return request<{ item_type: string; order_status: string }>(`/cashier/orders/${encodeURIComponent(orderNumber)}/preparation-groups`, {
    method: 'PATCH',
    body: JSON.stringify({ item_type: itemType, status }),
  })
}

export function completeCashierOrder(orderNumber: string) {
  return request<{ order: StaffOrder }>(`/cashier/orders/${encodeURIComponent(orderNumber)}/complete`, { method: 'POST' })
}

export async function uploadAdminImage(file: File): Promise<{ path: string; url: string; filename: string }> {
  const token = localStorage.getItem('satuang-token')
  const formData = new FormData()
  formData.append('image', file)

  let response: Response
  try {
    response = await fetch(`${API_ROOT}/admin/upload`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: formData,
    })
  } catch {
    throw new Error(friendlyNetworkErrorMessage())
  }

  const contentType = (response.headers.get('content-type') ?? '').toLowerCase()
  const isJsonResponse = contentType.includes('application/json') || contentType.includes('+json')
  const rawText = await response.text().catch(() => '')

  let body: Record<string, unknown> = {}
  if (rawText) {
    try {
      body = JSON.parse(rawText) as Record<string, unknown>
    } catch {
      if (response.ok && !isJsonResponse) {
        throw new Error(
          'Layanan aplikasi belum terhubung dengan benar. Silakan muat ulang halaman atau hubungi admin toko.',
        )
      }
      body = {}
    }
  } else if (response.ok && !isJsonResponse) {
    throw new Error(
      'Layanan aplikasi belum terhubung dengan benar. Silakan muat ulang halaman atau hubungi admin toko.',
    )
  }

  if (!response.ok) {
    if (response.status === 401 && token) {
      notifyAuthExpired('staff')
    }
    const errorsObj = (body.errors && typeof body.errors === 'object' ? body.errors : {}) as Record<string, unknown>
    const firstError = Object.values(errorsObj).flat()[0]
    const raw = firstError?.toString() ?? (typeof body.message === 'string' ? body.message : undefined)
    const fallback = friendlyHttpFallback(response.status, 'Gambar gagal diunggah. Coba lagi.')
    throw new Error(sanitizeErrorMessage(raw, fallback))
  }
  if (typeof body.path !== 'string' || !body.path) {
    throw new Error('Respon unggahan gambar tidak valid. Silakan coba lagi.')
  }
  return body as { path: string; url: string; filename: string }
}

export function importAdminImageUrl(url: string): Promise<{ path: string; url: string; filename: string }> {
  return request<{ path: string; url: string; filename: string }>('/admin/import-url', {
    method: 'POST',
    body: JSON.stringify({ url }),
  })
}

export interface LoyaltySettings {
  is_active: boolean
  earning_threshold: number
  point_value_rupiah: number
  min_redemption_points: number
  max_discount_percentage: number
}

export function getLoyaltySettings() {
  return request<{ settings: LoyaltySettings }>('/loyalty/settings')
}

export function getAdminLoyaltySettings() {
  return request<{ settings: LoyaltySettings }>('/admin/loyalty/settings')
}

export function updateAdminLoyaltySettings(input: LoyaltySettings) {
  return request<{ message: string; settings: LoyaltySettings }>('/admin/loyalty/settings', {
    method: 'PUT',
    body: JSON.stringify(input),
  })
}


