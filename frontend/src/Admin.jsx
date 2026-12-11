import { useState } from 'react'
import { Link, NavLink, Outlet, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Bell, CircleUserRound, Search } from 'lucide-react'
import { account, activePlan, adminSalaryPayments, adminUsers as users, dateLabel, initialState, mask, money } from './demo.js'
import { Brand, Dialog, Empty, Next, PageTitle, Status, useDemo } from './shared.jsx'
import { BeneficiaryTable, WalletCards } from './Destinations.jsx'
import { RulesTable } from './Rules.jsx'

const adminState = initialState
const personPath = '/admin/users/'
function demoUsers(state) {
  return users.map(user => ({ ...user, status: state.adminReviews?.[user.id] ?? user.status }))
}
export function AdminLayout() {
  const [notifications, setNotifications] = useState(false)
  const [name] = useState(() => sessionStorage.getItem('paysplit-admin-name') ?? 'Marcus Vance')
  return <><a className="skip" href="#content">Skip to content</a><header className="topbar admin-topbar"><Brand to="/admin"/><nav aria-label="Admin navigation"><NavLink to="/admin" end>Overview</NavLink><NavLink to="/admin/users">Manage Users</NavLink><NavLink to="/admin/settings">Settings</NavLink></nav><div className="actions admin-actions"><Link to="/admin/users?search=1" className="icon-button admin-search" aria-label="Search employees"><Search size={19}/></Link><button className="icon-button" aria-label="Admin notifications" onClick={() => setNotifications(true)}><Bell size={19}/></button><Link className="icon-button profile-link" to="/admin/settings"><CircleUserRound size={19}/> {name.split(' ')[0]}</Link></div></header><main id="content"><p className="wallet-api-mode-note">Demo admin workspace · fictional users and payment data</p><Outlet/></main>
    {notifications && <Dialog title="Admin Notifications" onClose={() => setNotifications(false)}><p>Review pending requests in the demo user list.</p><Link className="button primary" to="/admin/users?status=Pending" onClick={() => setNotifications(false)}>View Pending Users <Next/></Link></Dialog>}
  </>
}
function Metrics({ items }) {
  return <div className="admin-metrics">{items.map(([label, value, note, to]) => to ? <Link to={to} className="metric" key={label}><span>{label}<Next/></span><strong>{value}</strong><small>{note}</small></Link> : <div className="metric" key={label}><span>{label}</span><strong>{value}</strong><small>{note}</small></div>)}</div>
}
function UserTable({ items, compact = false }) {
  return items.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label="Employees"><table><thead><tr><th>Employee</th>{!compact && <th>Country</th>}<th>Date Joined</th><th>KYC Verification</th>{!compact && <><th>Salary Source</th><th>Salary Amount</th><th>Payday</th></>}<th>Action</th></tr></thead>
    <tbody>{items.map(user => <tr key={user.id}><td>{user.name}</td>{!compact && <td>Nigeria</td>}<td>{dateLabel(user.joined)}</td><td><Status>{user.status}</Status></td>{!compact && <><td>Demo Lagos Studio</td><td>{money(user.salary)}</td><td>25th</td></>}<td><Link className="button" to={personPath + user.id}>View Details <span className="sr-only">for {user.name}</span></Link></td></tr>)}</tbody></table></div> : <Empty title="No matching users">Change the status filter or search term.</Empty>
}
function AdminLedger({ rows, title }) {
  return <section className="panel"><div className="panel-heading"><h2>{title}</h2></div>{rows.length ? <div className="table-wrap"><table><thead><tr><th>Reference</th><th>Destination / Rule</th><th>Status</th><th>Amount</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}><td>{row.id}</td><td>{row.name}</td><td><Status>{row.status}</Status></td><td className="blue">{money(row.amount)}</td></tr>)}</tbody></table></div> : <Empty title="No activity">This demo user has no matching transactions.</Empty>}</section>
}
export function AdminOverview() {
  const { state } = useDemo()
  const users = demoUsers(state)
  const total = adminSalaryPayments.reduce((sum, row) => sum + (row.status === 'Successful' ? row.amount : 0), 0)
  return <div className="page"><PageTitle title="Good Afternoon, Marcus!" description="Wednesday, December 9th, 2026 · Demo admin"/><Metrics items={[
    ['Total Users', users.length, 'Enrolled Employees', '/admin/users'], ['Verified Users', users.filter(user => user.status === 'Verified').length, 'KYC verification rate', '/admin/users'],
    ['Pending Verification', users.filter(user => user.status === 'Pending').length, 'Pending demo review', '/admin/users'], ['Total Salary Paid', money(total), 'Demo salary volume', '/admin/users']
  ]}/><div className="admin-overview"><section className="panel"><div className="panel-heading"><h2>Recent Users</h2></div><UserTable items={users} compact/><div className="panel-footer"><Link to="/admin/users">View Full List <Next/></Link></div></section><AdminLedger title="Recent Salary Payment" rows={adminSalaryPayments}/></div></div>
}
export function AdminUsers() {
  const { state } = useDemo()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const filter = params.get('status') ?? 'All'
  const users = demoUsers(state)
  const matches = users.filter(user => user.name.toLowerCase().includes(query.trim().toLowerCase()) && (filter === 'All' || user.status === filter))
  return <div className="page"><PageTitle title="Users"/><p className="crumb"><Link to="/admin">Overview</Link> / Manage Users</p>
    <Metrics items={ [['Total Users', users.length, 'Enrolled Employees'], ['Verified Users', users.filter(user => user.status === 'Verified').length, 'Completed verification'], ['Pending Verification', users.filter(user => user.status === 'Pending').length, 'Pending review']] }/>
    <section className="panel"><div className="between panel-heading"><h2>All Employees</h2><div className="actions"><label className="search"><Search size={17}/><span className="sr-only">Search employees</span><input autoFocus={params.has('search')} type="search" placeholder="Search" value={query} onChange={event => setQuery(event.target.value)}/></label><div className="segments" aria-label="Verification filter">{['All', 'Verified', 'Pending', 'Unverified'].map(value => <button key={value} aria-pressed={filter === value} onClick={() => setParams(value === 'All' ? {} : { status: value })}>{value}</button>)}</div></div></div><UserTable items={matches}/><div className="panel-footer">{matches.length} users</div></section>
  </div>
}
export function AdminUser() {
  const { id } = useParams()
  const [tab, setTab] = useState('Transactions')
  const [review, setReview] = useState(false)
  const { state, update } = useDemo()
  const user = demoUsers(state).find(item => item.id === id)
  if (!user) return <div className="page"><Empty title="User unavailable"><Link to="/admin/users">Back to Manage Users</Link></Empty></div>
  const sample = id === 'samuel'
  const wallets = sample ? adminState.destinations.filter(item => item.type === 'wallet') : []
  const beneficiaries = sample ? adminState.destinations.filter(item => item.type === 'beneficiary') : []
  const ledger = sample ? adminState.ledger : []
  const rules = sample ? activePlan(adminState) : []
  return <div className="page"><PageTitle title="Users"><button onClick={() => setReview(true)}>Review Demo KYC</button></PageTitle><p className="crumb"><Link to="/admin">Overview</Link> / <Link to="/admin/users">Manage Users</Link> / {user.name}</p>
    <section className="panel admin-person actions"><CircleUserRound size={38}/><div><h2>{user.name} <Status>{user.status}</Status></h2><p className="muted">Fictional employee · Nigeria</p></div></section>
    <Metrics items={ [['Active Wallet', wallets.length, 'Demo wallets'], ['Saved Beneficiaries', beneficiaries.length, 'Demo beneficiaries'], ['Active Split Rule', rules.length, 'Demo rules'], ['Expected Salary Date', '25th of month', money(user.salary)]] }/>
    <div className="segments admin-tabs" aria-label="User details">{['Transactions', 'Split Rules', 'Wallets', 'Beneficiary', 'Profile & Verification'].map(value => <button key={value} aria-pressed={tab === value} onClick={() => setTab(value)}>{value}</button>)}</div>
    {tab === 'Transactions' && <AdminLedger rows={ledger} title="Financial Activity"/>}
    {tab === 'Split Rules' && <section className="panel"><div className="panel-heading"><h2>All Split Rules</h2></div><RulesTable rules={rules} destinations={adminState.destinations}/></section>}
    {tab === 'Wallets' && <><section className="panel destination-panel">{wallets.length ? <WalletCards items={wallets} state={adminState} admin/> : <Empty title="No wallets">This demo user has no wallets.</Empty>}</section><AdminLedger title="All Wallet Activity" rows={ledger.filter(row => wallets.some(item => item.id === row.destinationId))}/></>}
    {tab === 'Beneficiary' && <section className="panel"><div className="panel-heading"><h2>All Beneficiary</h2></div><BeneficiaryTable items={beneficiaries} admin/></section>}
    {review && <Dialog title="Review Demo Verification" onClose={() => setReview(false)}>
      <p>Set a fictional verification status for {user.name}.</p>
      <form onSubmit={event => { event.preventDefault(); const status = new FormData(event.currentTarget).get('status'); update(previous => ({ ...previous, adminReviews: { ...previous.adminReviews, [id]: status } })); setReview(false) }}>
        <label>Demo KYC Status<select name="status" defaultValue={user.status}>{['Pending', 'Verified', 'Unverified'].map(status => <option key={status}>{status}</option>)}</select></label><button className="primary">Save Demo Review</button>
      </form>
    </Dialog>}
    {tab === 'Profile & Verification' && <div className="admin-overview"><section className="panel settings-section"><h2>Account Details</h2><p>{user.name}</p>{sample && <p>{account.bank} · {mask(account.lastFour)}</p>}</section><section className="panel settings-section"><h2>Identity Verification</h2><p className="between">Demo identity and liveness check <Status>{user.status}</Status></p></section></div>}
  </div>
}
export function AdminSettings() {
  const { update } = useDemo()
  const navigate = useNavigate()
  const [name, setName] = useState(() => sessionStorage.getItem('paysplit-admin-name') ?? 'Marcus Vance')
  const [status, setStatus] = useState('')
  return <div className="page"><PageTitle title="Setting"/><p className="crumb"><Link to="/admin">Overview</Link> / Setting</p>
    <div className="panel settings-grid"><aside className="settings-section pale"><CircleUserRound size={39}/><h2>{name}</h2><p>Demo administrator</p><button onClick={() => { update(previous => ({ ...previous, adminSignedIn: false })); navigate('/admin/signin', { replace: true }) }}>Sign Out</button></aside><div>
      <form className="settings-section" onSubmit={event => { event.preventDefault(); if (!name.trim()) return setStatus('Enter a fictional display name.'); sessionStorage.setItem('paysplit-admin-name', name.trim()); setStatus('Demo admin profile saved.') }}><h2>Personal Details</h2><label>Display Name<input required maxLength={45} value={name} onChange={event => setName(event.target.value)}/></label><button className="primary">Save Profile</button></form>
      <form className="settings-section" onSubmit={event => { event.preventDefault(); const data = new FormData(event.currentTarget); if (data.get('password') !== data.get('confirm')) return setStatus('Demo passwords must match.'); event.currentTarget.reset(); setStatus('Demo password change simulated.') }}><h2>Security</h2><label>New Demo Password<input name="password" type="password" required minLength={8} autoComplete="new-password"/></label><label>Confirm Demo Password<input name="confirm" type="password" required minLength={8} autoComplete="new-password"/></label><button>Simulate Password Change</button></form><p role="status">{status}</p>
    </div></div>
  </div>
}
