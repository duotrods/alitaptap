import { useCallback, useEffect, useState } from 'react'
import QRCode from 'qrcode'
import { Copy, ImagePlus, Plus, ShoppingBag, Trash2, WalletCards } from 'lucide-react'
import { getSupabase } from './lib/supabase'
import { getStoreSetupCounts, type OwnedStore } from './lib/store'
import { peso } from './data'
import { imageToJpeg } from './lib/orders'
import { menuImageUrl } from './lib/menu'

type Category = { id: string; name: string }
type Item = { id: string; name: string; description: string; price: number; available: boolean; category_id: string | null; image_path: string | null }
type TableRow = { id: string; code: string; label: string; active: boolean }

// Unique per upload so a replaced photo is never served from cache.
const photoPath = (storeId: string, itemId: string) => `${storeId}/${itemId}-${Date.now()}.jpg`

const orderLink = (store: OwnedStore, code: string) => `${location.origin}/order/${store.slug}?table=${encodeURIComponent(code)}`

function CopyButton({ text, label = 'Copy link' }: { text: string; label?: string }) {
  const [done, setDone] = useState(false)
  return <button className="mini-button" onClick={async () => { await navigator.clipboard.writeText(text); setDone(true); setTimeout(() => setDone(false), 1500) }}><Copy size={13} /> {done ? 'Copied' : label}</button>
}

function TableQr({ link, name }: { link: string; name: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    let current = true
    QRCode.toDataURL(link, { width: 512, margin: 2 }).then(url => { if (current) setSrc(url) })
    return () => { current = false }
  }, [link])
  if (!src) return null
  return <div className="table-qr"><img src={src} alt={`QR code for ${name}`} /><a className="mini-button" href={src} download={`${name.replace(/\s+/g, '-')}-qr.png`}>Download QR</a></div>
}

export function MenuPage({ store }: { store: OwnedStore }) {
  const supabase = getSupabase()
  const [categories, setCategories] = useState<Category[]>([])
  const [items, setItems] = useState<Item[]>([])
  const [error, setError] = useState('')
  const [form, setForm] = useState({ name: '', category: '', price: '', description: '' })

  const load = useCallback(async () => {
    const [cats, rows] = await Promise.all([
      supabase.from('categories').select('id,name').eq('store_id', store.id).order('sort_order').order('name'),
      supabase.from('menu_items').select('id,name,description,price,available,category_id,image_path').eq('store_id', store.id).order('sort_order').order('name'),
    ])
    if (cats.error || rows.error) { setError('Couldn’t load your menu.'); return }
    setCategories(cats.data)
    setItems(rows.data.map(row => ({ ...row, price: Number(row.price) })))
  }, [supabase, store.id])

  useEffect(() => { void load() }, [load])

  const add = async (event: React.FormEvent) => {
    event.preventDefault()
    setError('')
    const price = Number(form.price)
    const categoryName = form.category.trim()
    if (!form.name.trim() || !categoryName || !(price >= 0 && price < 100000)) { setError('Add a name, a category, and a valid price.'); return }
    let category = categories.find(value => value.name.toLowerCase() === categoryName.toLowerCase())
    if (!category) {
      const created = await supabase.from('categories').insert({ store_id: store.id, name: categoryName }).select('id,name').single()
      if (created.error) { setError(created.error.message); return }
      category = created.data
    }
    const inserted = await supabase.from('menu_items').insert({ store_id: store.id, category_id: category.id, name: form.name.trim(), price, description: form.description.trim() })
    if (inserted.error) { setError(inserted.error.message); return }
    setForm({ name: '', category: '', price: '', description: '' })
    await load()
  }

  const save = async (id: string, patch: Partial<Pick<Item, 'name' | 'price' | 'available'>>) => {
    setError('')
    const { error: updateError } = await supabase.from('menu_items').update(patch).eq('id', id)
    if (updateError) { setError(updateError.message); await load(); return }
    setItems(list => list.map(item => item.id === id ? { ...item, ...patch } : item))
  }

  const setPhoto = async (item: Item, file: File | undefined) => {
    if (!file) return
    setError('')
    try {
      const path = photoPath(store.id, item.id)
      const { error: uploadError } = await supabase.storage.from('menu-images').upload(path, await imageToJpeg(file), { contentType: 'image/jpeg' })
      if (uploadError) throw uploadError
      const { error: saveError } = await supabase.from('menu_items').update({ image_path: path }).eq('id', item.id)
      if (saveError) throw saveError
      if (item.image_path) void supabase.storage.from('menu-images').remove([item.image_path])
      setItems(list => list.map(value => value.id === item.id ? { ...value, image_path: path } : value))
    } catch {
      setError('Couldn’t upload that photo. Try a different image.')
    }
  }

  const removePhoto = async (item: Item) => {
    if (!item.image_path) return
    const { error: saveError } = await supabase.from('menu_items').update({ image_path: null }).eq('id', item.id)
    if (saveError) { setError(saveError.message); return }
    void supabase.storage.from('menu-images').remove([item.image_path])
    setItems(list => list.map(value => value.id === item.id ? { ...value, image_path: null } : value))
  }

  const remove = async (item: Item) => {
    if (!confirm(`Delete “${item.name}”? Past orders keep their history.`)) return
    const { error: deleteError } = await supabase.from('menu_items').delete().eq('id', item.id)
    if (deleteError) setError(deleteError.message)
    else {
      if (item.image_path) void supabase.storage.from('menu-images').remove([item.image_path])
      setItems(list => list.filter(value => value.id !== item.id))
    }
  }

  const groups = [...categories.map(category => ({ id: category.id, name: category.name })), { id: '', name: 'No category' }]
    .map(group => ({ ...group, items: items.filter(item => (item.category_id ?? '') === group.id) }))
    .filter(group => group.items.length)

  return <div className="page-stack">
    <section className="dash-panel"><h2>Add an item</h2>
      <form className="add-form wide" onSubmit={add}>
        <input placeholder="Item name" value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} />
        <input placeholder="Category (e.g. Coffee)" list="category-list" value={form.category} onChange={e => setForm({ ...form, category: e.target.value })} />
        <datalist id="category-list">{categories.map(category => <option key={category.id} value={category.name} />)}</datalist>
        <input placeholder="Price" type="number" min="0" step="0.01" value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} />
        <input placeholder="Description (optional)" value={form.description} onChange={e => setForm({ ...form, description: e.target.value })} />
        <button type="submit"><Plus size={14} /> Add</button>
      </form>
      {error && <p className="login-error">{error}</p>}
    </section>
    {groups.map(group => <section className="dash-panel" key={group.id || 'none'}><h2>{group.name}</h2>
      <div className="row-list">{group.items.map(item => <div className="row-item has-photo" key={item.id}>
        <div className="photo-cell">{item.image_path ? <img src={menuImageUrl(item.image_path)} alt="" /> : <span className="photo-empty"><ImagePlus size={16} /></span>}
          <label className="mini-button">{item.image_path ? 'Change' : 'Add photo'}<input type="file" accept="image/*" hidden onChange={e => { void setPhoto(item, e.target.files?.[0]); e.target.value = '' }} /></label>
          {item.image_path && <button className="mini-button" onClick={() => void removePhoto(item)}>Remove</button>}</div>
        <input aria-label="Item name" defaultValue={item.name} onBlur={e => { const value = e.target.value.trim(); if (value && value !== item.name) void save(item.id, { name: value }); else e.target.value = item.name }} />
        <span className="price-field">₱<input aria-label="Price" type="number" min="0" step="0.01" defaultValue={item.price} onBlur={e => { const value = Number(e.target.value); if (value >= 0 && value < 100000 && value !== item.price) void save(item.id, { price: value }); else e.target.value = String(item.price) }} /></span>
        <label className="switch"><input type="checkbox" checked={item.available} onChange={e => void save(item.id, { available: e.target.checked })} /> {item.available ? 'Available' : 'Sold out'}</label>
        <button className="icon-button" onClick={() => void remove(item)} aria-label={`Delete ${item.name}`}><Trash2 size={15} /></button>
      </div>)}</div>
    </section>)}
    {!groups.length && <section className="dash-panel"><p className="muted">No menu items yet. Add your first one above.</p></section>}
  </div>
}

export function TablesPage({ store }: { store: OwnedStore }) {
  const supabase = getSupabase()
  const [tables, setTables] = useState<TableRow[]>([])
  const [error, setError] = useState('')
  const [form, setForm] = useState({ label: '', code: '' })

  const load = useCallback(async () => {
    const { data, error: loadError } = await supabase.from('tables').select('id,code,label,active').eq('store_id', store.id).order('code')
    if (loadError) setError('Couldn’t load your tables.')
    else setTables(data)
  }, [supabase, store.id])

  useEffect(() => { void load() }, [load])

  const add = async (event: React.FormEvent) => {
    event.preventDefault()
    setError('')
    const code = form.code.trim()
    if (!form.label.trim() || !/^[A-Za-z0-9_-]+$/.test(code)) { setError('Add a label, and a code with letters, numbers, - or _ only.'); return }
    const { error: insertError } = await supabase.from('tables').insert({ store_id: store.id, code, label: form.label.trim() })
    if (insertError) { setError(insertError.code === '23505' ? 'That table code already exists.' : insertError.message); return }
    setForm({ label: '', code: '' })
    await load()
  }

  const save = async (id: string, patch: Partial<Pick<TableRow, 'label' | 'active'>>) => {
    setError('')
    const { error: updateError } = await supabase.from('tables').update(patch).eq('id', id)
    if (updateError) { setError(updateError.message); await load(); return }
    setTables(list => list.map(table => table.id === id ? { ...table, ...patch } : table))
  }

  return <div className="page-stack">
    <section className="dash-panel"><h2>Add a table</h2>
      <p className="muted">Each table gets its own link. Write it to an NFC card or turn it into a QR code. Turning a table off makes its link stop working.</p>
      <form className="add-form wide" onSubmit={add}>
        <input placeholder="Label (e.g. Table 04)" value={form.label} onChange={e => setForm({ ...form, label: e.target.value })} />
        <input placeholder="Code (e.g. T04)" value={form.code} onChange={e => setForm({ ...form, code: e.target.value })} />
        <button type="submit"><Plus size={14} /> Add</button>
      </form>
      {error && <p className="login-error">{error}</p>}
    </section>
    <section className="dash-panel"><h2>Your tables</h2>
      <div className="row-list">{tables.map(table => <div className="row-item" key={table.id}>
        <input aria-label="Table label" defaultValue={table.label} onBlur={e => { const value = e.target.value.trim(); if (value && value !== table.label) void save(table.id, { label: value }); else e.target.value = table.label }} />
        <code className="code-chip">{table.code}</code>
        <label className="switch"><input type="checkbox" checked={table.active} onChange={e => void save(table.id, { active: e.target.checked })} /> {table.active ? 'Active' : 'Off'}</label>
        <CopyButton text={orderLink(store, table.code)} />
        <a className="table-link" href={orderLink(store, table.code)} target="_blank" rel="noreferrer">{orderLink(store, table.code)}</a>
        <TableQr link={orderLink(store, table.code)} name={table.label} />
      </div>)}</div>
      {!tables.length && <p className="muted">No tables yet.</p>}
    </section>
  </div>
}

type Sale = { total: number; created_at: string; payment_method: 'counter' | 'qr'; order_items: { name: string; quantity: number }[] }

function useRecentOrders(storeId: string, days: number) {
  const [orders, setOrders] = useState<Sale[] | null>(null)
  useEffect(() => {
    const since = new Date(); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - (days - 1))
    let current = true
    getSupabase().from('orders').select('total,created_at,payment_method,order_items(name,quantity)')
      .eq('store_id', storeId).gte('created_at', since.toISOString()).order('created_at', { ascending: false }).limit(1000)
      .then(({ data }) => { if (current) setOrders((data ?? []).map(order => ({ ...order, total: Number(order.total) })) as Sale[]) })
    return () => { current = false }
  }, [storeId, days])
  return orders
}

export function OverviewPage({ store }: { store: OwnedStore }) {
  const orders = useRecentOrders(store.id, 1)
  const [setup, setSetup] = useState<{ menuItemCount: number; tableCount: number } | null>(null)
  const [firstTable, setFirstTable] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    getStoreSetupCounts(getSupabase(), store.id).then(value => { if (current) setSetup(value) })
    getSupabase().from('tables').select('code').eq('store_id', store.id).eq('active', true).order('code').limit(1)
      .then(({ data }) => { if (current) setFirstTable(data?.[0]?.code ?? null) })
    return () => { current = false }
  }, [store.id])

  const sales = (orders ?? []).reduce((sum, order) => sum + Math.round(order.total * 100), 0) / 100
  return <div className="page-stack">
    <div className="stats">
      <article><span className="stat-icon peach"><ShoppingBag /></span><div><small>TODAY’S ORDERS</small><b>{orders?.length ?? '–'}</b><em>Since midnight</em></div></article>
      <article><span className="stat-icon mint"><WalletCards /></span><div><small>TODAY’S SALES</small><b>{peso(sales)}</b><em>All orders today</em></div></article>
      <article><span className="stat-icon butter"><ShoppingBag /></span><div><small>MENU ITEMS</small><b>{setup?.menuItemCount ?? '–'}</b><em>{setup?.tableCount ?? '–'} tables set up</em></div></article>
    </div>
    <section className="dash-panel"><h2>Your ordering link</h2>
      <p className="muted">Guests open this from the card on their table. Each table has its own link on the Tables page.</p>
      <div className="link-row"><code>{firstTable ? orderLink(store, firstTable) : `${location.origin}/order/${store.slug}?table=…`}</code>{firstTable && <CopyButton text={orderLink(store, firstTable)} />}</div>
    </section>
  </div>
}

export function ReportsPage({ store }: { store: OwnedStore }) {
  const orders = useRecentOrders(store.id, 7)
  if (!orders) return <div className="page-stack"><p className="muted">Loading…</p></div>

  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(); date.setHours(0, 0, 0, 0); date.setDate(date.getDate() - (6 - index))
    return date
  }).map(date => {
    const next = new Date(date); next.setDate(next.getDate() + 1)
    const list = orders.filter(order => { const at = new Date(order.created_at); return at >= date && at < next })
    return { label: date.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' }), count: list.length, sales: list.reduce((sum, order) => sum + Math.round(order.total * 100), 0) / 100 }
  })
  const best = Math.max(1, ...days.map(day => day.sales))
  const totals = new Map<string, number>()
  orders.forEach(order => order.order_items.forEach(line => totals.set(line.name, (totals.get(line.name) ?? 0) + line.quantity)))
  const top = [...totals.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
  const cash = orders.filter(order => order.payment_method === 'counter').length
  const total7 = days.reduce((sum, day) => sum + Math.round(day.sales * 100), 0) / 100

  return <div className="page-stack">
    <section className="dash-panel"><h2>Last 7 days</h2>
      <p className="muted">{orders.length} orders · {peso(total7)} in sales. Counts every order, including ones not yet paid.</p>
      <div className="bar-list">{days.map(day => <div className="bar-row" key={day.label}><span>{day.label}</span><div><i style={{ width: `${(day.sales / best) * 100}%` }} /></div><b>{peso(day.sales)}</b><small>{day.count} {day.count === 1 ? 'order' : 'orders'}</small></div>)}</div>
    </section>
    <div className="two-col">
      <section className="dash-panel"><h2>Top items</h2>
        {top.length ? <div className="row-list">{top.map(([name, quantity]) => <div className="row-item simple" key={name}><span>{name}</span><b>{quantity} sold</b></div>)}</div> : <p className="muted">No orders in the last 7 days.</p>}
      </section>
      <section className="dash-panel"><h2>How guests paid</h2>
        <div className="row-list"><div className="row-item simple"><span>Cash</span><b>{cash}</b></div><div className="row-item simple"><span>GCash / QR Ph</span><b>{orders.length - cash}</b></div></div>
      </section>
    </div>
  </div>
}
