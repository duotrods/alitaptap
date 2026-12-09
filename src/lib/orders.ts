import type { SupabaseClient } from '@supabase/supabase-js'

export type OrderStatus = 'new' | 'preparing' | 'ready' | 'completed'
export type Order = {
  id: string
  table_label: string
  status: OrderStatus
  total: number
  created_at: string
  payment_method: 'counter' | 'qr'
  payment_status: 'unpaid' | 'pending' | 'paid'
  payment_ref: string | null
  order_items: { name: string; quantity: number }[]
}

export const NEXT_STATUS: Record<OrderStatus, { to: OrderStatus; label: string } | null> = {
  new: { to: 'preparing', label: 'Start preparing' },
  preparing: { to: 'ready', label: 'Mark ready' },
  ready: { to: 'completed', label: 'Complete' },
  completed: null,
}

export async function placeOrder(client: SupabaseClient, slug: string, table: string, cart: Record<string, number>, method: 'counter' | 'qr' = 'counter', ref = '') {
  const lines = Object.entries(cart).filter(([, quantity]) => quantity > 0).map(([id, quantity]) => ({ id, quantity }))
  const { data, error } = await client.rpc('place_order', { store_slug: slug, table_code: table, order_lines: lines, payment_method: method, payment_ref: method === 'qr' ? ref : null })
  if (error) throw new Error(error.message)
  return data as string
}

export async function loadOrders(client: SupabaseClient, storeId: string): Promise<Order[]> {
  const { data, error } = await client.from('orders')
    .select('id,table_label,status,total,created_at,payment_method,payment_status,payment_ref,order_items(name,quantity)')
    .eq('store_id', storeId).order('created_at', { ascending: false }).limit(100)
  if (error) throw error
  return (data ?? []).map(order => ({ ...order, total: Number(order.total) })) as Order[]
}

export async function setOrderStatus(client: SupabaseClient, id: string, status: OrderStatus) {
  const { error } = await client.from('orders').update({ status }).eq('id', id)
  if (error) throw error
}

export async function confirmPayment(client: SupabaseClient, id: string) {
  const { error } = await client.from('orders').update({ payment_status: 'paid' }).eq('id', id)
  if (error) throw error
}

// Shrinks the uploaded QR to a small PNG data URL (matches the database size limit).
export async function qrFileToDataUrl(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

// Resizes a photo to a small JPEG (fits the storage bucket's 512 KB limit).
export async function imageToJpeg(file: File, maxSide = 800): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(bitmap.width * scale)
  canvas.height = Math.round(bitmap.height * scale)
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error('Could not read that image')), 'image/jpeg', 0.8))
}
