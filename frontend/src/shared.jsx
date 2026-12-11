import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet } from 'react-router-dom'
import { ArrowDownUp, Bell, ChevronRight, CircleUserRound, GitFork, LayoutGrid, Search, Wallet, X } from 'lucide-react'
import { dateLabel, demoStore, money } from './demo.js'
import { listTransactionHistory, walletApiMode, walletAuth } from './walletApi.js'
import { useApiCollection } from './useApiWallets.js'
import { VerificationProvider } from './VerificationState.jsx'

const DemoContext = createContext(null)
export function DemoProvider({ children }) {
  const [state, update] = useState(demoStore.read)
  useEffect(() => demoStore.write(state), [state])
  return <DemoContext.Provider value={{ state, update }}>{children}</DemoContext.Provider>
}
export const useDemo = () => useContext(DemoContext)
const SessionContext = createContext(null)
export function SessionProvider({ children }) {
  const { state } = useDemo()
  const [session, setSession] = useState(null)
  const [loading, setLoading] = useState(Boolean(walletAuth))
  useEffect(() => {
    if (!walletAuth) return
    const { data: { subscription } } = walletAuth.auth.onAuthStateChange((event, current) => {
      setSession(current)
      setLoading(false)
    })
    return () => subscription.unsubscribe()
  }, [])
  return <SessionContext.Provider value={{ loading, signedIn: walletApiMode ? Boolean(session) : state.signedIn, user: session?.user }}>{children}</SessionContext.Provider>
}
export const useCustomerSession = () => useContext(SessionContext)
export const Brand = ({ to = '/' }) => <Link className="brand" to={to}><span className="brand-mark" aria-hidden="true" />Paysplit</Link>
export const Status = ({ children }) => <span className={'status ' + String(children).toLowerCase().replaceAll(' ', '-')}>{children}</span>
export const Empty = ({ title = 'Nothing to show yet', children }) => <div className="empty"><strong>{title}</strong><p>{children}</p></div>
export const Next = () => <ChevronRight size={17} aria-hidden="true" />
export function Dialog({ title, onClose, children, className, hideHeading = false, closeLabel = 'Close dialog', closeIcon = <X size={19}/> }) {
  const ref = useRef()
  const trigger = useRef(null)
  useEffect(() => {
    const dialog = ref.current
    trigger.current = document.activeElement
    dialog.showModal()
    return () => dialog.close()
  }, [])
  function close() {
    ref.current.close()
    trigger.current?.focus()
    onClose()
  }
  return <dialog ref={ref} className={className} aria-label={title} onCancel={event => { event.preventDefault(); close() }}>
    <div className={hideHeading ? 'dialog-close-only' : 'between'}>{!hideHeading && <h2>{title}</h2>}<button className="icon-button" aria-label={closeLabel} onClick={close}>{closeIcon}</button></div>
    {children}
  </dialog>
}
export function PageTitle({ title, children, description }) {
  return <div className="page-title between"><div><h1>{title}</h1>{description && <p className="muted">{description}</p>}</div><div className="actions">{children}</div></div>
}
const navigation = [
  ['/dashboard', 'Dashboard', LayoutGrid], ['/transactions', 'Transactions', ArrowDownUp],
  ['/destinations', 'Destination', Wallet], ['/rules', 'Split Rules', GitFork]
]
export function CustomerLayout() {
  const { state } = useDemo()
  const [notifications, setNotifications] = useState(false)
  const activity = useApiCollection(walletApiMode && notifications, listTransactionHistory)
  const recent = walletApiMode ? activity.items ?? [] : state.ledger
  return <>
    <a className="skip" href="#content">Skip to content</a>
    <header className="topbar customer-topbar"><Brand to="/dashboard"/>
      <nav aria-label="Main navigation">{navigation.map(([path, label, Icon]) => <NavLink key={path} to={path} end={path === '/dashboard'}><Icon size={20}/><span className="desktop-nav-label">{label}</span><span className="mobile-nav-label">{{ '/dashboard': 'Home', '/transactions': 'History', '/destinations': 'Wallet', '/rules': 'Split Rules' }[path]}</span></NavLink>)}</nav>
      <div className="actions">
        <Link className="icon-button search-shortcut" to="/transactions?search=1" aria-label="Search transactions"><Search size={20}/></Link>
        <button className="icon-button" onClick={() => setNotifications(true)} aria-label="Notifications"><Bell size={19}/></button>
        <Link className="icon-button profile-link" to="/settings"><CircleUserRound size={19}/><span>{walletApiMode ? 'Profile' : state.profile.name.split(' ')[0]}</span><span className="sr-only"> settings</span></Link>
      </div>
    </header>
    <main id="content" className="customer-main">{walletApiMode && <p className="wallet-api-mode-note">API mode · Dojah sandbox verification and test payments</p>}<VerificationProvider><Outlet/></VerificationProvider></main>
    {notifications && <Dialog title="Notifications" onClose={() => setNotifications(false)}>
      {activity.loading ? <p role="status">Loading activity…</p> : activity.error ? <p role="alert">{activity.error.message}</p> :
        activity.signIn ? <Link to="/signin" onClick={() => setNotifications(false)}>Sign in to view activity</Link> :
        state.profile.alerts && recent.length > 0 ? <ul className="notification-list">{recent.slice(0, 4).map(row => <li key={row.id}><Link to={'/transactions/' + row.id} onClick={() => setNotifications(false)}><Bell size={18}/><span><strong>{row.name}</strong><small>{dateLabel(row.date)} · {row.status}</small></span><strong>{money(row.amount)}</strong></Link></li>)}</ul> : <p>{state.profile.alerts ? 'No notifications yet.' : 'Split notifications are paused.'}</p>}
      <Link className="button primary" to={state.profile.alerts ? '/transactions' : '/settings'} onClick={() => setNotifications(false)}>{state.profile.alerts ? 'View transactions' : 'Notification settings'} <Next/></Link>
    </Dialog>}
  </>
}
