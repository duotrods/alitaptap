import { useEffect, useState } from 'react'
import {
  ArrowRight, BarChart3, Bell, ChevronLeft, ChevronRight,
  CircleUserRound, Eye, EyeOff, LayoutDashboard, LockKeyhole,
  LogOut, Mail, Minus, Plus, ShoppingBag, Sparkles,
  Table2, UtensilsCrossed, WalletCards, X, Zap,
} from 'lucide-react'
import { peso } from './data'
import { loadMenu, menuImageUrl, MenuError, type MenuItem, type StoreMenu } from './lib/menu'
import { go } from './lib/navigate'
import { getSupabase } from './lib/supabase'
import { useSession, useRedirectIfSignedIn } from './lib/session'
import { getStoreSetupCounts, type OwnedStore } from './lib/store'
import { confirmPayment, loadOrders, NEXT_STATUS, placeOrder, qrFileToDataUrl, setOrderStatus, type Order, type OrderStatus } from './lib/orders'
import logoColor from './assets/logocolor.svg'
import logoWhite from './assets/logowhite.svg'
import Landing from './Landing'
import Signup from './Signup'
import Admin from './Admin'
import Onboarding from './Onboarding'
import { MenuPage, OverviewPage, ReportsPage, TablesPage } from './DashboardPages'

type Cart = Record<string, number>

const DEMO_EMAIL = 'staff@kapenijuan.ph'
const DEMO_PASSWORD = 'tapcard123'

function Logo({ light = false, compact = false }: { light?: boolean; compact?: boolean }) {
  return <button className={`logo ${light ? 'logo-light' : ''} ${compact ? 'logo-compact' : ''}`} onClick={() => go('/')} aria-label="AliTapTap home">
    <span className="brand-mark">
      <img className="brand-logo" src={light ? logoWhite : logoColor} alt="" />
    </span>
    <span className="brand-name">AliTapTap</span>
  </button>
}

function LoginPage() {
  const session = useSession()
  useRedirectIfSignedIn(session)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    setSubmitting(true)
    setError('')
    const { error: signInError } = await getSupabase().auth.signInWithPassword({ email, password })
    setSubmitting(false)
    if (signInError) setError('That email or password doesn’t match an account.')
  }

  return <main className="login-page">
    <section className="login-story">
      <div className="login-logo"><Logo light /></div>
      <div className="story-copy">
        <span className="story-label"><Sparkles size={14} /> STAFF WORKSPACE</span>
        <h1>Every order,<br /><em>right on cue.</em></h1>
        <p>Stay in sync from the first tap to the final serve. Simple, clear, and ready for the rush.</p>
      </div>
      <p className="story-footer">TapCard for small food businesses</p>
    </section>
    <section className="login-form-side">
      <button className="login-back" onClick={() => go('/')}><ChevronLeft /> Back to TapCard</button>
      <form className="login-form" onSubmit={submit}>
        <div className="mobile-login-logo"><Logo /></div>
        <p className="form-kicker">WELCOME BACK</p>
        <h2>Sign in to your workspace</h2>
        <p className="form-intro">Manage orders, update your menu, and keep service moving.</p>
        <label>Email address<div className="field"><Mail /><input value={email} onChange={e => { setEmail(e.target.value); setError('') }} type="email" autoComplete="email" required /></div></label>
        <label>Password<div className="field"><LockKeyhole /><input value={password} onChange={e => { setPassword(e.target.value); setError('') }} type={showPassword ? 'text' : 'password'} autoComplete="current-password" required /><button type="button" onClick={() => setShowPassword(value => !value)} aria-label={showPassword ? 'Hide password' : 'Show password'}>{showPassword ? <EyeOff /> : <Eye />}</button></div></label>
        {error && <p className="login-error">{error}</p>}
        <button className="sign-in" type="submit" disabled={submitting}>{submitting ? 'Signing in…' : <>Sign in <ArrowRight /></>}</button>
        <div className="demo-access"><span><LockKeyhole /></span><div><b>Demo staff access</b><p>Email: {DEMO_EMAIL}<br />Password: {DEMO_PASSWORD}</p></div></div>
      </form>
      <p className="login-help">Don’t have a store yet? <button type="button" onClick={() => go('/signup')}>Sign up</button></p>
    </section>
  </main>
}

function OrderPage() {
  const [category, setCategory] = useState('')
  const [cart, setCart] = useState<Cart>({})
  const [cartOpen, setCartOpen] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<
    { status: 'loading' } | { status: 'ready'; menu: StoreMenu } | { status: 'error'; error: MenuError }
  >({ status: 'loading' })
  const slug = location.pathname.slice('/order/'.length)
  const tableCode = new URLSearchParams(location.search).get('table')

  useEffect(() => {
    let current = true
    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), 15000)
    setState({ status: 'loading' })

    async function fetchMenu() {
      try {
        const { getSupabase } = await import('./lib/supabase')
        const menu = await loadMenu(getSupabase(), slug, tableCode, controller.signal)
        if (current) setState({ status: 'ready', menu })
      } catch (error) {
        if (current) setState({
          status: 'error',
          error: error instanceof MenuError ? error : new MenuError(
            'connection', 'We couldn’t load the menu. Please try again or ask a staff member for help.',
          ),
        })
      } finally {
        window.clearTimeout(timeout)
      }
    }

    void fetchMenu()
    return () => {
      current = false
      window.clearTimeout(timeout)
      controller.abort()
    }
  }, [slug, tableCode, attempt])

  const menu = state.status === 'ready' ? state.menu : null
  const items = menu?.items ?? []
  const list = category ? items.filter(item => item.category_id === category) : items
  const count = Object.values(cart).reduce((a, b) => a + b, 0)
  const total = items.reduce((sum, item) => sum + Math.round(item.price * 100) * (cart[item.id] || 0), 0) / 100
  const update = (id: string, delta: number) => setCart(old => ({ ...old, [id]: Math.max(0, Math.min(20, (old[id] || 0) + delta)) }))
  const initials = menu?.store.name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join('')

  return <main className="order-page">
    <header className="order-header"><div className="order-shell"><button className="back" onClick={() => go('/')}><ChevronLeft /> Back</button><Logo /><button className="cart-button" disabled={!menu} onClick={() => setCartOpen(true)} aria-label="Open cart"><ShoppingBag size={19} />{count > 0 && <span>{count}</span>}</button></div></header>
    {state.status === 'loading' && <section className="menu-message order-shell" role="status"><h1>Loading the menu…</h1><p>Finding something good for your table.</p></section>}
    {state.status === 'error' && <section className="menu-message order-shell" role="alert">
      <h1>{state.error.kind === 'table' ? 'Check your table link' : state.error.kind === 'store' ? 'Menu unavailable' : 'Unable to load the menu'}</h1>
      <p>{state.error.message}</p>
      <button onClick={() => setAttempt(value => value + 1)}>Try again</button>
    </section>}
    {menu && <>
      <section className="store-hero"><div className="order-shell"><div className="store-monogram">{initials}</div><div><p className="open-now">OUR MENU</p><h1>{menu.store.name}</h1><p>{menu.store.description}</p></div><div className="table-chip"><Table2 size={17} /><span>Ordering for<small>{menu.table.label}</small></span></div></div></section>
      <section className="menu-section order-shell"><div className="menu-intro"><div><h2>What are you craving?</h2><p>Freshly made, just for you.</p></div></div>
        <div className="categories" aria-label="Menu categories">
          <button className={!category ? 'active' : ''} aria-pressed={!category} onClick={() => setCategory('')}>All</button>
          {menu.categories.map(item => <button className={category === item.id ? 'active' : ''} aria-pressed={category === item.id} onClick={() => setCategory(item.id)} key={item.id}>{item.name}</button>)}
        </div>
        <div className="menu-grid">{list.map(item => <MenuCard key={item.id} item={item} category={menu.categories.find(value => value.id === item.category_id)?.name ?? 'Menu'} quantity={cart[item.id] || 0} update={update} />)}</div>
        {!list.length && <div className="menu-message" role="status"><h2>No items available right now</h2><p>{category ? 'Try another category.' : 'Please check with a staff member.'}</p></div>}
      </section>
      {count > 0 && <button className="floating-cart" onClick={() => setCartOpen(true)}><span><ShoppingBag size={18} /> {count} {count === 1 ? 'item' : 'items'}</span><b>View order · {peso(total)}</b></button>}
      {cartOpen && <CartPanel items={items} tableLabel={menu.table.label} slug={slug} tableCode={menu.table.code} qr={menu.store.payment_qr} cart={cart} update={update} total={total} close={() => setCartOpen(false)} onPlaced={() => setCart({})} />}
    </>}
  </main>
}

function MenuCard({ item, category, quantity, update }: { item: MenuItem; category: string; quantity: number; update: (id: string, delta: number) => void }) {
  return <article className="menu-card"><div className="food-art" style={{ background: item.color }}>{item.image_path ? <img className="food-photo" src={menuImageUrl(item.image_path)} alt={item.name} loading="lazy" /> : <span>{item.emoji}</span>}{item.popular && <b>POPULAR</b>}</div><div className="food-copy"><small>{category}</small><h3>{item.name}</h3><p>{item.description}</p><div><strong>{peso(item.price)}</strong>{quantity === 0 ? <button onClick={() => update(item.id, 1)} aria-label={`Add ${item.name}`}><Plus /></button> : <div className="quantity"><button onClick={() => update(item.id, -1)} aria-label={`Remove one ${item.name}`}><Minus /></button><b>{quantity}</b><button onClick={() => update(item.id, 1)} disabled={quantity >= 99} aria-label={`Add one ${item.name}`}><Plus /></button></div>}</div></div></article>
}

function CartPanel({ items, tableLabel, slug, tableCode, qr, cart, update, total, close, onPlaced }: { items: MenuItem[]; tableLabel: string; slug: string; tableCode: string; qr: string | null; cart: Cart; update: (id: string, delta: number) => void; total: number; close: () => void; onPlaced: () => void }) {
  const selected = items.filter(item => cart[item.id] > 0)
  const [placing, setPlacing] = useState(false)
  const [error, setError] = useState('')
  const [placedId, setPlacedId] = useState('')
  const [method, setMethod] = useState<'counter' | 'qr'>('counter')
  const [reference, setReference] = useState('')

  const submit = async () => {
    setPlacing(true)
    setError('')
    try {
      const id = await placeOrder(getSupabase(), slug, tableCode, cart, method, reference)
      setPlacedId(id)
      onPlaced()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'We couldn’t send your order. Please try again.')
    } finally {
      setPlacing(false)
    }
  }

  if (placedId) return <div className="overlay" onMouseDown={e => e.target === e.currentTarget && close()}><aside className="cart-panel" role="dialog" aria-modal="true" aria-labelledby="cart-title">
    <div className="panel-head"><div><small>{tableLabel}</small><h2 id="cart-title">Order sent!</h2></div><button onClick={close} aria-label="Close"><X /></button></div>
    <div className="cart-lines"><p>Thank you! Your order <b>#{placedId.slice(0, 4).toUpperCase()}</b> is with the kitchen. {method === 'qr' ? 'Staff will confirm your payment shortly and bring your order to the table.' : 'A staff member will bring it to your table, and you can pay at the counter.'}</p></div>
    <button className="place-order" onClick={close}>Back to menu <ArrowRight /></button>
  </aside></div>

  return <div className="overlay" onMouseDown={e => e.target === e.currentTarget && close()}><aside className="cart-panel" role="dialog" aria-modal="true" aria-labelledby="cart-title">
    <div className="panel-head"><div><small>{tableLabel}</small><h2 id="cart-title">Your order</h2></div><button onClick={close} aria-label="Close cart"><X /></button></div>
    <div className="cart-lines">{selected.map(item => <div className="cart-line" key={item.id}><div className="line-art" style={{ background: item.color }}>{item.emoji}</div><div><b>{item.name}</b><span>{peso(item.price)}</span></div><div className="quantity"><button onClick={() => update(item.id, -1)} aria-label={`Remove one ${item.name}`}><Minus /></button><b>{cart[item.id]}</b><button onClick={() => update(item.id, 1)} disabled={cart[item.id] >= 20} aria-label={`Add one ${item.name}`}><Plus /></button></div></div>)}{!selected.length && <p>Your cart is empty. Add something from the menu.</p>}</div>
    <div className="pay-choice" role="radiogroup" aria-label="Payment method">
      <button type="button" role="radio" aria-checked={method === 'counter'} className={method === 'counter' ? 'active' : ''} onClick={() => setMethod('counter')}>Cash</button>
      {qr ? <button type="button" role="radio" aria-checked={method === 'qr'} className={method === 'qr' ? 'active' : ''} onClick={() => setMethod('qr')}>GCash / QR Ph</button>
        : <button type="button" role="radio" aria-checked="false" disabled title="This store hasn’t set up QR payments">GCash / QR Ph<small>Not available</small></button>}
    </div>
    {qr && method === 'qr' && <div className="pay-qr"><img src={qr} alt="Payment QR code" /><p>Scan with GCash or your banking app and pay exactly <b>{peso(total)}</b>. Then enter the reference number from your receipt.</p><input value={reference} onChange={e => setReference(e.target.value)} placeholder="Reference number" inputMode="text" autoComplete="off" maxLength={40} aria-label="Payment reference number" /></div>}
    <div className="cart-total"><span>Subtotal</span><b>{peso(total)}</b><small>{error || (method === 'qr' ? 'Staff will confirm your payment before preparing your order.' : 'Pay with cash at the counter when you’re done.')}</small></div>
    <button className="place-order" onClick={submit} disabled={placing || !selected.length || (method === 'qr' && reference.replace(/\s/g, '').length < 8)}>{placing ? 'Sending…' : <>Place order <ArrowRight /></>}</button>
  </aside></div>
}

function SetupBanner({ menuItemCount, tableCount }: { menuItemCount: number; tableCount: number }) {
  if (menuItemCount > 0 && tableCount > 0) return null
  const missing = menuItemCount === 0 && tableCount === 0 ? 'menu items or tables' : menuItemCount === 0 ? 'menu items' : 'tables'
  return <div className="setup-banner">
    <span>Your store has no {missing} yet — finish setting up to start taking orders.</span>
    <button onClick={() => go('/onboarding')}>Finish setup</button>
  </div>
}

function PaymentQrCard({ storeId }: { storeId: string }) {
  const [qr, setQr] = useState<string | null | undefined>(undefined)
  const [error, setError] = useState('')

  useEffect(() => {
    let current = true
    getSupabase().from('stores').select('payment_qr').eq('id', storeId).single().then(({ data }) => { if (current) setQr(data?.payment_qr ?? null) })
    return () => { current = false }
  }, [storeId])

  const save = async (value: string | null) => {
    setError('')
    const { error: saveError } = await getSupabase().from('stores').update({ payment_qr: value }).eq('id', storeId)
    if (saveError) setError('Couldn’t save the QR. Try a clearer, smaller image.')
    else setQr(value)
  }
  const upload = async (file: File | undefined) => {
    if (!file) return
    try { await save(await qrFileToDataUrl(file)) } catch { setError('That file isn’t a usable image.') }
  }

  if (qr === undefined) return null
  return <section className="qr-card">
    <div><h2>Payment QR</h2><p>{qr ? 'Guests can pay by scanning this QR. You confirm each payment on the order card.' : 'Upload your GCash or QR Ph code so guests can pay from their phone. Optional: they can always pay at the counter.'}</p>{error && <p className="login-error">{error}</p>}</div>
    {qr && <img src={qr} alt="Your payment QR code" />}
    <div className="qr-actions"><label className="wizard-continue">{qr ? 'Replace' : 'Upload QR'}<input type="file" accept="image/*" hidden onChange={e => { void upload(e.target.files?.[0]); e.target.value = '' }} /></label>{qr && <button onClick={() => save(null)}>Remove</button>}</div>
  </section>
}

function Dashboard({ store, onLogout }: { store: OwnedStore; onLogout: () => void }) {
  const [counts, setCounts] = useState<{ menuItemCount: number; tableCount: number } | null>(null)
  const statuses = ['New', 'Preparing', 'Ready', 'Completed'] as const
  const initials = store.name.split(/\s+/).filter(Boolean).slice(0, 2).map(word => word[0]).join('')
  const view = location.pathname.split('/')[2] || 'orders'
  const navItems = [['overview', 'Overview', LayoutDashboard], ['orders', 'Orders', ShoppingBag], ['menu', 'Menu', UtensilsCrossed], ['tables', 'Tables', Table2], ['reports', 'Reports', BarChart3]] as const

  const [orders, setOrders] = useState<Order[]>([])
  const [orderError, setOrderError] = useState('')

  useEffect(() => {
    const supabase = getSupabase()
    let current = true
    const refresh = () => loadOrders(supabase, store.id).then(value => { if (current) { setOrders(value); setOrderError('') } }).catch(() => { if (current) setOrderError('Couldn’t refresh orders.') })
    void refresh()
    const channel = supabase.channel(`orders-${store.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders', filter: `store_id=eq.${store.id}` }, () => void refresh())
      .subscribe()
    const poll = window.setInterval(refresh, 30000) // safety net if the live connection drops
    return () => { current = false; window.clearInterval(poll); void supabase.removeChannel(channel) }
  }, [store.id])

  const advance = async (order: Order, to: OrderStatus) => {
    setOrders(list => list.map(item => item.id === order.id ? { ...item, status: to } : item))
    try { await setOrderStatus(getSupabase(), order.id, to) } catch { setOrderError('Couldn’t update that order.') }
  }
  const pay = async (id: string) => {
    setOrders(list => list.map(item => item.id === id ? { ...item, payment_status: 'paid' } : item))
    try { await confirmPayment(getSupabase(), id) } catch { setOrderError('Couldn’t confirm that payment.') }
  }
  const startOfToday = new Date(); startOfToday.setHours(0, 0, 0, 0)
  const today = orders.filter(order => new Date(order.created_at) >= startOfToday)
  const todaySales = today.reduce((sum, order) => sum + Math.round(order.total * 100), 0) / 100
  const newCount = orders.filter(order => order.status === 'new').length

  useEffect(() => {
    let current = true
    getStoreSetupCounts(getSupabase(), store.id).then(value => { if (current) setCounts(value) })
    return () => { current = false }
  }, [store.id])

  return <main className="dashboard">
    <aside className="sidebar"><Logo light compact /><nav>{navItems.map(([key, label, Icon]) => <button key={key} className={view === key ? 'active' : ''} onClick={() => go(`/dashboard/${key}`)}><Icon />{label}</button>)}</nav><div className="side-profile"><div>{initials}</div><span><b>{store.name}</b><small>Owner account</small></span><button className="logout-button" title="Sign out" onClick={async () => { await getSupabase().auth.signOut(); onLogout() }}><LogOut /></button></div></aside>
    <section className="dash-main">
      <header><div><h1>{store.name}</h1></div><div className="dash-actions"><button><Bell /></button><button><CircleUserRound /> {initials} <ChevronRight /></button></div></header>
      {view === 'overview' && <><OverviewPage store={store} /><PaymentQrCard storeId={store.id} /></>}
      {view === 'menu' && <MenuPage store={store} />}
      {view === 'tables' && <TablesPage store={store} />}
      {view === 'reports' && <ReportsPage store={store} />}
      {view === 'orders' && <>
      {counts && <SetupBanner menuItemCount={counts.menuItemCount} tableCount={counts.tableCount} />}
      <div className="stats">
        <article><span className="stat-icon peach"><ShoppingBag /></span><div><small>TODAY’S ORDERS</small><b>{today.length}</b><em>{today.length ? 'Since midnight' : 'No orders yet'}</em></div></article>
        <article><span className="stat-icon mint"><WalletCards /></span><div><small>TODAY’S SALES</small><b>{peso(todaySales)}</b><em>{today.length ? 'Before payment at the counter' : 'No orders yet'}</em></div></article>
        <article><span className="stat-icon butter"><Zap /></span><div><small>NEW ORDERS</small><b>{newCount}</b><em>{newCount ? 'Needs your attention' : 'All caught up'}</em></div></article>
      </div>
      <div className="board-head"><div><h2>Live orders</h2><span><i /> Live updates</span></div><p>{orderError || 'New orders appear here the moment a customer sends them.'}</p></div>
      <div className="order-board">{statuses.map(label => {
        const key = label.toLowerCase() as OrderStatus
        const column = orders.filter(order => order.status === key)
        return <section className="order-column" key={label}><header><span className={`status-dot ${key}`} />{label}<b>{column.length}</b></header><div className="column-body">
          {column.map(order => { const next = NEXT_STATUS[order.status]; return <article className="order-card" key={order.id}>
            <div><b>{order.table_label}</b><small>#{order.id.slice(0, 4).toUpperCase()} · {new Date(order.created_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</small></div>
            <ul>{order.order_items.map(line => <li key={line.name}>{line.quantity}× {line.name}</li>)}</ul>
            <div className="order-pay"><span className={`pay-badge ${order.payment_status}`}>{order.payment_status === 'paid' ? 'Paid' : order.payment_status === 'pending' ? 'QR · awaiting confirmation' : 'Cash'}</span>{order.payment_status === 'pending' && <button onClick={() => pay(order.id)}>Confirm paid</button>}</div>
            {order.payment_ref && <div className="order-ref"><small>REFERENCE NO.</small><code>{order.payment_ref}</code></div>}
            <div className="order-card-foot"><b>{peso(order.total)}</b>{next && <button onClick={() => advance(order, next.to)}>{next.label}</button>}</div>
          </article> })}
          {!column.length && <div className="empty-column">No orders yet</div>}
        </div></section>
      })}</div>
      </>}
    </section>
  </main>
}

function DashboardGate() {
  const session = useSession()
  useEffect(() => {
    if (session.status === 'signed-out') go('/login')
    else if (session.status === 'signed-in' && !session.store) go('/onboarding')
  }, [session])
  if (session.status !== 'signed-in' || !session.store) return <main className="dashboard" />
  return <Dashboard store={session.store} onLogout={() => go('/login')} />
}

export default function App() {
  const [, render] = useState(0)
  useEffect(() => {
    const onPopState = () => render(value => value + 1)
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])
  const path = location.pathname
  if (path.startsWith('/order/')) return <OrderPage key={path + location.search} />
  if (path === '/signup') return <Signup />
  if (path === '/admin') return <Admin />
  if (path === '/onboarding') return <Onboarding />
  if (path === '/login') return <LoginPage />
  if (path.startsWith('/dashboard')) return <DashboardGate />
  return <Landing onNavigate={go} />
}
