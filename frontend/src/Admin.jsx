import { useCallback, useState } from 'react'
import { Link, Navigate, NavLink, Outlet, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { Bell, CircleUserRound, Search } from 'lucide-react'
import { account, activePlan, adminSalaryPayments, adminUsers as users, dateLabel, initialState, mask, money } from './demo.js'
import { Brand, Dialog, Empty, Next, PageTitle, Status, useDemo } from './shared.jsx'
import { BeneficiaryTable, WalletCards } from './Destinations.jsx'
import { RulesTable } from './Rules.jsx'
import { useApiCollection } from './useApiWallets.js'
import { adminApi, targetKobo, walletApiMode, walletAuth } from './walletApi.js'

const adminState = initialState
const personPath = '/admin/users/'
function demoUsers(state) {
  return users.map(user => ({ ...user, status: state.adminReviews?.[user.id] ?? user.status }))
}
function AdminStatus({ result, label }) {
  if (result.loading) return <p role="status">Loading {label}…</p>
  return <div className="empty"><p role="alert">{result.error?.message ?? 'Sign in to view ' + label + '.'}</p>
    {result.signIn ? <Link to="/admin/signin">Admin sign-in</Link> :
      result.error?.status !== 403 && result.error?.status !== 404 && <button onClick={result.retry}>Try again</button>}</div>
}
export function RequireAdmin() {
  const { state } = useDemo()
  const { pathname, search } = useLocation()
  const access = useApiCollection(walletApiMode, adminApi.session)
  if (!walletApiMode) return state.adminSignedIn ? <AdminLayout/> : <Navigate to="/admin/signin" replace/>
  if (access.signIn) return <Navigate to="/admin/signin" state={{ next: pathname + search }} replace/>
  return access.items ? <AdminLayout/> : <main className="page"><AdminStatus result={access} label="administrator access"/>
    {access.error?.status === 403 && <Link to="/admin/signin">Sign in with an administrator account</Link>}</main>
}

export function AdminLayout() {
  const [notifications, setNotifications] = useState(false)
  const [name] = useState(() => walletApiMode ? 'Admin' : sessionStorage.getItem('paysplit-admin-name') ?? 'Marcus Vance')
  return <><a className="skip" href="#content">Skip to content</a><header className="topbar admin-topbar"><Brand to="/admin"/><nav aria-label="Admin navigation"><NavLink to="/admin" end>Overview</NavLink><NavLink to="/admin/users">Manage Users</NavLink><NavLink to="/admin/settings">Settings</NavLink></nav><div className="actions admin-actions"><Link to="/admin/users?search=1" className="icon-button admin-search" aria-label="Search employees"><Search size={19}/></Link><button className="icon-button" aria-label="Admin notifications" onClick={() => setNotifications(true)}><Bell size={19}/></button><Link className="icon-button profile-link" to="/admin/settings"><CircleUserRound size={19}/> {name.split(' ')[0]}</Link></div></header><main id="content"><Outlet/></main>
    {notifications && <Dialog title="Admin Notifications" onClose={() => setNotifications(false)}><p>{walletApiMode ? 'View users with pending identity verification.' : 'Review pending requests in the demo user list.'}</p><Link className="button primary" to="/admin/users?status=Pending" onClick={() => setNotifications(false)}>View Pending Users <Next/></Link></Dialog>}
  </>
}
function Metrics({ items }) {
  return <div className="admin-metrics">{items.map(([label, value, note, to]) => to ? <Link to={to} className="metric" key={label}><span>{label}<Next/></span><strong>{value}</strong><small>{note}</small></Link> : <div className="metric" key={label}><span>{label}</span><strong>{value}</strong><small>{note}</small></div>)}</div>
}
function UserTable({ items, compact = false }) {
  return items.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label="Employees"><table><thead><tr><th>Employee</th>{!compact && <th>Country</th>}<th>Date Joined</th><th>KYC Verification</th>{!compact && <><th>Salary Source</th><th>Salary Amount</th><th>Payday</th></>}<th>Action</th></tr></thead>
    <tbody>{items.map(user => <tr key={user.id}><td>{user.name}</td>{!compact && <td>{walletApiMode ? '—' : 'Nigeria'}</td>}<td>{dateLabel(user.joined)}</td><td><Status>{user.status}</Status></td>{!compact && <><td>{walletApiMode ? '—' : 'Demo Lagos Studio'}</td><td>{user.salary === null ? '—' : money(user.salary)}</td><td>{walletApiMode ? '—' : '25th'}</td></>}<td><Link className="button" to={personPath + user.id}>View Details <span className="sr-only">for {user.name}</span></Link></td></tr>)}</tbody></table></div> : <Empty title="No matching users">Change the status filter or search term.</Empty>
}
function AdminLedger({ rows, title }) {
  return <section className="panel"><div className="panel-heading"><h2>{title}</h2></div>{rows.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label={title}><table><thead><tr><th>Reference</th><th>Destination / Rule</th><th>Status</th><th>Amount</th></tr></thead><tbody>{rows.map(row => <tr key={row.id}><td>{row.id}</td><td>{row.name}</td><td><Status>{row.status}</Status></td><td className="blue">{money(row.amount)}</td></tr>)}</tbody></table></div> : <Empty title="No activity">No matching activity has been recorded.</Empty>}</section>
}
function runRow(run) {
  return { id: run.id, name: (run.simulated ? 'Test salary split · ' : 'Salary split · ') + dateLabel(run.pay_cycle), status: 'Completed', amount: run.salary_kobo / 100 }
}
function payinRow(payin) {
  return {
    id: payin.reference,
    name: 'Test pay-in · ' + payin.pay_cycle.slice(0, 7),
    status: { completed: 'Split completed', not_run: 'No split run', reversed: 'Reversed' }[payin.split_status] ?? payin.split_status,
    amount: payin.amount_kobo / 100
  }
}
function lagosMonth() {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-NG', {
    timeZone: 'Africa/Lagos', year: 'numeric', month: '2-digit'
  }).formatToParts(new Date()).map(({ type, value }) => [type, value]))
  return parts.year + '-' + parts.month
}
function PayInDialog({ id, user, onClose }) {
  const [amount, setAmount] = useState(user.expectedSalary ?? user.salary ?? '')
  const [cycle, setCycle] = useState(lagosMonth)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')
  const [result, setResult] = useState(null)
  async function submit(event) {
    event.preventDefault()
    if (submitting) return
    setError('')
    let amountKobo
    try {
      amountKobo = targetKobo(String(amount))
    } catch (cause) {
      setError(cause.message)
      return
    }
    setSubmitting(true)
    try {
      setResult(await adminApi.recordPayIn(id, { amount_kobo: amountKobo, pay_cycle: cycle + '-01' }))
    } catch (cause) {
      setError(cause.message)
    } finally {
      setSubmitting(false)
    }
  }
  return <Dialog title="Simulate Salary Pay-in" className="sheet-dialog" onClose={onClose}>
    <p className="muted">Records a test salary credit and runs active split rules automatically. Beneficiary allocations are simulated.</p>
    <dl>
      <div className="between"><dt>Recipient</dt><dd>{user.name}</dd></div>
      <div className="between"><dt>PaySplit user</dt><dd><code>{id}</code></dd></div>
      <div className="between"><dt>Expected salary</dt><dd>{user.expectedSalary === null || user.expectedSalary === undefined ? 'Not set' : money(user.expectedSalary)}</dd></div>
    </dl>
    {result ? <section>
      <h3>Test pay-in recorded</h3>
      <dl aria-label="Recorded test pay-in">
        <div className="between"><dt>Cycle</dt><dd>{result.pay_cycle.slice(0, 7)}</dd></div>
        <div className="between"><dt>Amount</dt><dd>{money(result.amount_kobo / 100)}</dd></div>
        <div className="between"><dt>Payment reference</dt><dd><code>{result.reference}</code></dd></div>
        <div className="between"><dt>Split outcome</dt><dd><Status>{result.split_status === 'completed' ? 'Split completed' : result.split_status === 'reversed' ? 'Reversed' : 'No split run'}</Status></dd></div>
      </dl>
      {result.run ? <>
        <h4>Automatic split</h4>
        <dl aria-label="Automatic split outcome">
          {result.run.outcomes.map(row => <div className="between" key={row.rule_id}><dt>{row.rule_name}<small>{row.skip_reason ?? row.status}</small></dt><dd>{money(row.allocated_kobo / 100)}</dd></div>)}
          <div className="between"><dt>Unallocated remainder</dt><dd><strong>{money(result.run.remaining_kobo / 100)}</strong></dd></div>
        </dl>
        <Link className="button" to={'/admin/users/' + id}>View split history</Link>
      </> : result.run_error && <p className="error" role="alert">{result.run_error}</p>}
      <div className="actions form-actions"><button className="primary" onClick={onClose}>Done</button></div>
    </section> : <form onSubmit={submit}>
      <label>Recipient<input readOnly value={user.name}/></label>
      <label>Test amount received (₦)<input type="number" min=".01" max="1000000000" step=".01" required value={amount} onChange={event => setAmount(event.target.value)} disabled={submitting}/></label>
      <label>Salary cycle<input type="month" required value={cycle} onChange={event => setCycle(event.target.value)} disabled={submitting}/><small className="muted">Defaults to the current Africa/Lagos pay cycle. Change it to record a different cycle, because an administrator can test a past or future cycle and the clock alone cannot identify it.</small></label>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions form-actions"><button type="button" onClick={onClose} disabled={submitting}>Cancel</button><button className="primary" disabled={submitting}>{submitting ? 'Recording…' : 'Confirm test pay-in'}</button></div>
    </form>}
  </Dialog>
}
function executionLedger(data) {
  return data.executions.flatMap(run => [
    runRow(run),
    ...data.outcomes.filter(row => row.run_id === run.id).map(row => ({
      id: row.id, name: row.rule_name, destinationId: row.destination_id,
      status: row.payout_status ? 'Payout ' + row.payout_status :
        ({ skipped: 'Skipped', wallet_posted: 'Posted', beneficiary_simulated: run.simulated ? 'Simulated allocation' : 'Awaiting payout integration', beneficiary_queued: 'Payout queued' })[row.status],
      amount: row.allocated_kobo / 100
    }))
  ])
}
export function AdminOverview() {
  const { state } = useDemo()
  const directory = useApiCollection(walletApiMode, adminApi.users)
  const history = useApiCollection(walletApiMode, adminApi.executions)
  const users = walletApiMode ? directory.items : demoUsers(state)
  const total = walletApiMode ? history.items?.total_salary_kobo / 100 : adminSalaryPayments.reduce((sum, row) => sum + (row.status === 'Successful' ? row.amount : 0), 0)
  return <div className="page"><PageTitle title={walletApiMode ? 'Admin Overview' : 'Good Afternoon, Marcus!'} description={walletApiMode ? 'Read-only administration' : 'Wednesday, December 9th, 2026 · Demo admin'}/>
    {users ? <Metrics items={[
    ['Total Users', users.length, 'Enrolled Employees', '/admin/users'], ['Verified Users', users.filter(user => user.status === 'Verified').length, 'KYC verification rate', '/admin/users'],
    ['Pending Verification', users.filter(user => user.status === 'Pending').length, 'Pending identity verification', '/admin/users?status=Pending'], [walletApiMode ? 'Total Salary Credited' : 'Total Salary Paid', Number.isFinite(total) ? money(total) : '—', walletApiMode ? 'Confirmed salary volume' : 'Demo salary volume', '/admin/users']
  ]}/> : <AdminStatus result={directory} label="users"/>}
    <div className="admin-overview">{users && <section className="panel"><div className="panel-heading"><h2>Recent Users</h2></div><UserTable items={walletApiMode ? users.slice(0, 5) : users} compact/><div className="panel-footer"><Link to="/admin/users">View Full List <Next/></Link></div></section>}
    {walletApiMode && !history.items ? <AdminStatus result={history} label="execution history"/> :
      <AdminLedger title={walletApiMode ? 'Recent Split Executions' : 'Recent Salary Payment'} rows={walletApiMode ? history.items.executions.map(runRow) : adminSalaryPayments}/>}
    {walletApiMode && history.items && <AdminLedger title="Recent Salary Pay-ins" rows={history.items.payins.map(payinRow)}/>}</div></div>
}
export function AdminUsers() {
  const { state } = useDemo()
  const [params, setParams] = useSearchParams()
  const [query, setQuery] = useState('')
  const filter = params.get('status') ?? 'All'
  const directory = useApiCollection(walletApiMode, adminApi.users)
  const users = walletApiMode ? directory.items : demoUsers(state)
  if (!users) return <div className="page"><PageTitle title="Users"/><AdminStatus result={directory} label="users"/></div>
  const matches = users.filter(user => [user.name, user.id].some(value => value.toLowerCase().includes(query.trim().toLowerCase())) && (filter === 'All' || user.status === filter))
  return <div className="page"><PageTitle title="Users"/><p className="crumb"><Link to="/admin">Overview</Link> / Manage Users</p>
    <Metrics items={ [['Total Users', users.length, 'Enrolled Employees'], ['Verified Users', users.filter(user => user.status === 'Verified').length, 'Completed verification'], ['Pending Verification', users.filter(user => user.status === 'Pending').length, 'Pending review']] }/>
    <section className="panel"><div className="between panel-heading"><h2>All Employees</h2><div className="actions"><label className="search"><Search size={17}/><span className="sr-only">Search employees</span><input autoFocus={params.has('search')} type="search" placeholder="Search" value={query} onChange={event => setQuery(event.target.value)}/></label><div className="segments" aria-label="Verification filter">{['All', 'Verified', 'Pending', 'Unverified'].map(value => <button key={value} aria-pressed={filter === value} onClick={() => setParams(value === 'All' ? {} : { status: value })}>{value}</button>)}</div></div></div><UserTable items={matches}/><div className="panel-footer">{matches.length} users</div></section>
  </div>
}
export function AdminUser() {
  const { id } = useParams()
  const [tab, setTab] = useState('Transactions')
  const [review, setReview] = useState(false)
  const [payInOpen, setPayInOpen] = useState(false)
  const [beneficiaryDetail, setBeneficiaryDetail] = useState(null)
  const { state, update } = useDemo()
  const load = useCallback(signal => adminApi.user(id, signal), [id])
  const result = useApiCollection(walletApiMode, load)
  const data = result.items
  if (walletApiMode && !data) return <div className="page"><PageTitle title="Users"/><AdminStatus result={result} label="user details"/>
    <Link to="/admin/users">Back to Manage Users</Link></div>
  const user = data?.user ?? demoUsers(state).find(item => item.id === id)
  if (!user) return <div className="page"><Empty title="User unavailable"><Link to="/admin/users">Back to Manage Users</Link></Empty></div>
  const sample = id === 'samuel'
  const wallets = data?.wallets ?? (sample ? adminState.destinations.filter(item => item.type === 'wallet') : [])
  const beneficiaries = data?.beneficiaries ?? (sample ? adminState.destinations.filter(item => item.type === 'beneficiary') : [])
  const ledger = data ? executionLedger(data) : sample ? adminState.ledger : []
  const rules = data?.rules ?? (sample ? activePlan(adminState) : [])
  return <div className="page"><PageTitle title="Users">{!walletApiMode && <button onClick={() => setReview(true)}>Review Demo KYC</button>}</PageTitle><p className="crumb"><Link to="/admin">Overview</Link> / <Link to="/admin/users">Manage Users</Link> / {user.name}</p>
    <section className="panel admin-person actions">
      <CircleUserRound size={38}/><div><h2>{user.name} <Status>{user.status}</Status></h2><p className="muted">{walletApiMode ? 'Joined ' + dateLabel(user.joined) : 'Fictional employee · Nigeria'}</p></div>
      {walletApiMode && (data.salary_simulation_enabled
        ? <button className="primary" disabled={user.status !== 'Verified'} onClick={() => setPayInOpen(true)}>Simulate salary pay-in</button>
        : <p className="muted">Salary simulation is disabled for this deployment</p>)}
    </section>
    <Metrics items={ [['Active Wallet', wallets.length, walletApiMode ? 'Saved wallets' : 'Demo wallets'], ['Saved Beneficiaries', beneficiaries.length, walletApiMode ? 'Saved destinations' : 'Demo beneficiaries'], ['Active Split Rule', rules.filter(rule => rule.active).length, walletApiMode ? 'Active rules' : 'Demo rules'], walletApiMode ? ['Latest Salary Credit', user.salary === null ? '—' : money(user.salary), 'Confirmed salary'] : ['Expected Salary Date', '25th of month', money(user.salary)]] }/>
    <div className="segments admin-tabs" aria-label="User details">{['Transactions', 'Pay-ins', 'Split', 'Wallets', 'Beneficiary', 'Profile & Verification'].map(value => <button key={value} aria-pressed={tab === value} onClick={() => setTab(value)}>{value}</button>)}</div>
    {tab === 'Transactions' && <AdminLedger rows={ledger} title={walletApiMode ? 'Split Execution History' : 'Financial Activity'}/>}
    {tab === 'Pay-ins' && <section className="panel"><div className="panel-heading"><h2>Test Salary Pay-ins</h2></div>
      {data?.payins?.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label="Test salary pay-ins"><table><thead><tr><th>Cycle</th><th>Amount</th><th>Payment Reference</th><th>Split Status</th><th>Recorded By</th></tr></thead><tbody>{data.payins.map(payin => <tr key={payin.id}><td>{payin.pay_cycle.slice(0, 7)}</td><td>{money(payin.amount_kobo / 100)}</td><td><code>{payin.reference}</code></td><td><Status>{payin.split_status === 'completed' ? 'Split completed' : payin.split_status === 'reversed' ? 'Reversed' : 'No split run'}</Status></td><td>{payin.recorded_by ? payin.recorded_by.slice(0, 8) : '—'}</td></tr>)}</tbody></table></div> : <Empty title="No test pay-ins">Record a test pay-in to see its payment reference and split outcome here.</Empty>}
    </section>}
    {tab === 'Split' && <section className="panel"><div className="panel-heading"><h2>All Split Rules</h2></div><RulesTable rules={rules} destinations={data ? [...wallets, ...beneficiaries] : adminState.destinations} readOnly={walletApiMode}/></section>}
    {tab === 'Wallets' && <><section className="panel destination-panel">{wallets.length ? <WalletCards items={wallets} state={adminState} admin/> : <Empty title="No wallets">This user has no wallets.</Empty>}</section><AdminLedger title={walletApiMode ? 'Wallet Split Activity' : 'All Wallet Activity'} rows={ledger.filter(row => wallets.some(item => item.id === row.destinationId))}/></>}
    {tab === 'Beneficiary' && <section className="panel"><div className="panel-heading"><h2>All Beneficiary</h2></div><BeneficiaryTable items={beneficiaries} admin onView={setBeneficiaryDetail}/></section>}
    {beneficiaryDetail && <Dialog title="Beneficiary Details" className="sheet-dialog" onClose={() => setBeneficiaryDetail(null)}><p className="muted">{walletApiMode ? 'Read-only beneficiary details' : 'Demo beneficiary'}</p><dl>
      <div className="between"><dt>Recipient</dt><dd>{beneficiaryDetail.name}</dd></div><div className="between"><dt>Bank</dt><dd>{beneficiaryDetail.account?.bank ?? '—'}</dd></div><div className="between"><dt>Account Number</dt><dd>{beneficiaryDetail.account ? mask(beneficiaryDetail.account.lastFour) : '—'}</dd></div>
    </dl></Dialog>}
    {payInOpen && <PayInDialog id={id} user={user} onClose={() => { setPayInOpen(false); result.retry() }}/>}
    {review && <Dialog title="Review Demo Verification" onClose={() => setReview(false)}>
      <p>Set a fictional verification status for {user.name}.</p>
      <form onSubmit={event => { event.preventDefault(); const status = new FormData(event.currentTarget).get('status'); update(previous => ({ ...previous, adminReviews: { ...previous.adminReviews, [id]: status } })); setReview(false) }}>
        <label>Demo KYC Status<select name="status" defaultValue={user.status}>{['Pending', 'Verified', 'Unverified'].map(status => <option key={status}>{status}</option>)}</select></label><button className="primary">Save Demo Review</button>
      </form>
    </Dialog>}
    {tab === 'Profile & Verification' && <div className="admin-overview"><section className="panel settings-section"><h2>Account Details</h2><p>{user.name}</p>
      {data ? data.salary_accounts.length ? data.salary_accounts.map(item => <div key={item.provider}><p>{item.provider === 'hepaid' ? 'HePaid' : 'Paystack'} test salary account <Status>{item.status === 'ready' ? 'Ready' : 'Failed'}</Status></p>{item.account_last_four && <p>{item.bank_name} · {mask(item.account_last_four)}</p>}</div>) :
        <p>No salary account provisioned.</p> : sample && <p>{account.bank} · {mask(account.lastFour)}</p>}
      </section><section className="panel settings-section"><h2>KYC Verification Checklist</h2>
      {data ? <><p className="between">Identity and liveness <Status>{data.kyc_result ?? user.status}</Status></p><p className="between">Financial eligibility <Status>{data.financially_eligible ? 'Eligible' : 'Ineligible'}</Status></p>{data.kyc_updated_at && <p className="muted">Latest attempt · {dateLabel(data.kyc_updated_at)}</p>}</> :
        <><p className="between">Biometric Identity <Status>{user.status}</Status></p><p className="between">Identity Reference <Status>{user.status}</Status></p></>}</section></div>}
  </div>
}
function ApiAdminSettings() {
  const navigate = useNavigate()
  const profile = useApiCollection(true, adminApi.profile)
  const [saving, setSaving] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const details = profile.items

  async function save(event) {
    event.preventDefault()
    if (saving) return
    const fields = new FormData(event.currentTarget)
    setSaving(true)
    setStatus('')
    setError('')
    try {
      await adminApi.updateProfile({
        first_name: fields.get('first_name').trim(),
        last_name: fields.get('last_name').trim(),
        phone: fields.get('phone').trim() || null
      })
      setStatus('Admin profile saved.')
      profile.retry()
    } catch (cause) {
      setError(cause.message)
    } finally {
      setSaving(false)
    }
  }

  async function signOut() {
    setError('')
    try {
      const { error } = await walletAuth.auth.signOut({ scope: 'local' })
      if (error) throw error
      navigate('/admin/signin', { replace: true })
    } catch {
      setError('Could not sign out. Try again.')
    }
  }

  return <div className="page"><PageTitle title="Setting"/><p className="crumb"><Link to="/admin">Overview</Link> / Setting</p>
    <div className="panel settings-grid"><aside className="settings-section pale"><CircleUserRound size={39}/><h2>{details?.first_name || 'Admin'}</h2><button onClick={signOut}>Sign Out</button></aside>
      <section className="settings-section"><h2>Personal Details</h2>
        {details ? <form className="form-grid" onSubmit={save}>
          <div className="form-grid two"><label>First name<input name="first_name" maxLength={45} autoComplete="given-name" required defaultValue={details.first_name} disabled={saving}/></label>
            <label>Last name<input name="last_name" maxLength={45} autoComplete="family-name" required defaultValue={details.last_name} disabled={saving}/></label></div>
          <label>Phone number<input name="phone" type="tel" autoComplete="tel" pattern="\+[1-9][0-9]{7,14}" maxLength={16} defaultValue={details.phone ?? ''} disabled={saving}/></label>
          <p className="muted">Use an international phone number with its country code.</p>
          <div className="actions"><button className="primary" disabled={saving}>{saving ? 'Saving…' : 'Save Profile'}</button></div>
        </form> : <AdminStatus result={profile} label="admin profile"/>}
        {status && <p role="status">{status}</p>}{error && <p role="alert">{error}</p>}
      </section>
    </div>
  </div>
}

export function AdminSettings() {
  return walletApiMode ? <ApiAdminSettings/> : <DemoAdminSettings/>
}

function DemoAdminSettings() {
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
