export type Category = {
  id: number
  parent_id?: number | null
  name: string
  slug: string
  item_type?: 'drink' | 'food'
  sort_order?: number
  description?: string | null
  parent?: Category | null
  children?: Category[]
}

export type BundleComponentItem = {
  id: number
  bundle_id: number
  product_id: number
  quantity: number
  product: {
    id: number
    name: string
    price: string
    item_type: 'food' | 'drink' | 'other'
    is_available: boolean
    is_active?: boolean
    deleted_at?: string | null
  } | null
}

export type CustomerBundle = {
  id: number
  category_id?: number | null
  category?: Category | null
  name: string
  slug: string
  description: string | null
  price: string
  image_path: string | null
  is_active: boolean
  starts_at?: string | null
  ends_at?: string | null
  components?: BundleComponentItem[]
}

export type ProductOptionGroup = {
  name: string
  options: string[]
}

export type ProductAddon = {
  id: number
  name: string
  price: string
  is_available: boolean
  is_active?: boolean
}

export type Product = {
  id: number
  category_id: number | null
  name: string
  slug: string
  description: string | null
  item_type: 'food' | 'drink' | 'other'
  price: string
  image_path: string | null
  allow_notes: boolean
  option_groups?: ProductOptionGroup[] | null
  addons?: ProductAddon[]
  is_available: boolean
  category?: Category | null
}

export type OrderReceipt = {
  order: {
    id: number
    order_number: string
    daily_ticket_number?: string | null
    customer_name: string
    order_status: string
    payment_status: string
    payment_method: string
    total: string
    created_at: string
    expires_at?: string | null
    snap_token?: string | null
    snap_redirect_url?: string | null
  }
  message: string
}

export type TrackedOrder = {
  order: {
    order_number: string
    daily_ticket_number?: string | null
    order_status: string
    payment_status: string
    cancellation_type?: 'customer' | 'expired' | 'system' | null
    cancellation_reason?: string | null
    created_at: string
    items: Array<{
      name: string
      item_type: 'food' | 'drink' | 'other'
      quantity: number
      preparation_status: string
      special_instructions?: string | null
    }>
  }
}

export type CustomerProfile = {
  id: number
  name: string
  email: string
  phone: string
  points_balance: number
}

export type CustomerOrderRecord = {
  id: number
  order_number: string
  daily_ticket_number?: string | null
  customer_name: string
  customer_phone?: string | null
  order_status: string
  payment_status: string
  payment_method: string
  subtotal: string
  discount_total: string
  points_discount?: string
  points_redeemed?: number
  total: string
  cancellation_type?: 'customer' | 'expired' | 'system' | null
  cancellation_reason?: string | null
  created_at: string
  expires_at?: string | null
  snap_token?: string | null
  snap_redirect_url?: string | null
  items: Array<{
    id: number
    product_name_snapshot: string
    item_type: string
    quantity: number
    unit_price: string
    line_total: string
    special_instructions?: string | null
    preparation_status: string
  }>
}

export type CustomerBanner = {
  id: number
  title: string
  subtitle: string | null
  image_path: string | null
  link_url: string | null
}

declare global {
  interface Window {
    snap?: {
      pay: (
        token: string,
        callbacks?: {
          onSuccess?: (result: any) => void
          onPending?: (result: any) => void
          onError?: (result: any) => void
          onClose?: () => void
        }
      ) => void
    }
  }
}
