import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Activity, Bell, ChevronRight, Eye, EyeOff, Plane, Plus, Upload, Wallet } from 'lucide-react'
import { account, activePlan, availableBalance, chartMonths, dateLabel, mask, money, ruleAmount, salaryEstimate, salaryInfo, walletBalance } from './demo.js'
import { Dialog, Empty, Next, PageTitle, Status, useCustomerSession, useDemo } from './shared.jsx'
import { walletColors } from './AllocationFields.jsx'
import { SalarySetup } from './SalarySetup.jsx'
import { Ledger, StatementExport } from './Transactions.jsx'
import { ApiCollectionStatus } from './Destinations.jsx'
import { useApiCollection, useApiWallets } from './useApiWallets.js'
import { useVerification } from './VerificationState.jsx'
import { demoModeEnabled, listNotifications, listTransactionHistory, paydayApi, providerApi, splitRuleApi, walletApiMode } from './walletApi.js'
import { nextExpectedPayday } from './payday.js'

const alerts = [
  ['Your salary split plan is ready for review.', '/rules'],
  ['See recent demo salary allocations in your transaction history.', '/transactions'],
  ['Track progress toward your savings targets in Wallets.', '/destinations']
]
export function DestinationIcon({ category, color }) {
  const Icon = { Vacation: Plane, Emergency: Activity, Investment: Wallet }[category] ?? Wallet
  return <span className={'destination-icon ' + category.toLowerCase()} style={color ? { backgroundColor: color } : undefined}><Icon size={21}/></span>
}
const confirmedSalary = row => row.destinationType === 'salary' && row.name === 'Salary credit' && row.posted
const settledAllocation = row => row.posted && row.name !== 'Ledger reversal' && ['wallet', 'beneficiary'].includes(row.destinationType)
const amountFor = (rows, filter) => rows.filter(filter).reduce((sum, row) => sum + row.amount, 0)

function CashFlow({ state, history, linked = false }) {
  const [range, setRange] = useState(9)
  const [selected, setSelected] = useState(null)
  const today = new Date()
  const chartPeriod = history ? Array.from({ length: 9 }, (_, index) => {
    const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 8 + index, 1))
    return { key: date.toISOString().slice(0, 7), label: date.toLocaleDateString('en-NG', { month: 'short', timeZone: 'UTC' }) }
  }) : chartMonths
  const entries = history ?? state.ledger
  const months = chartPeriod.slice(-range).map(month => {
    const totals = { wallet: 0, beneficiary: 0 }
    entries.forEach(row => {
      if (!(history ? settledAllocation(row) : row.status === 'Successful') || !row.date.startsWith(month.key)) return
      const type = history ? row.destinationType : state.destinations.find(item => item.id === row.destinationId)?.type
      if (type) totals[type] += row.amount
    })
    return { ...month, ...totals }
  })
  const max = Math.max(100000, ...months.flatMap(month => [month.wallet, month.beneficiary]))
  const selectedMonth = months.find(month => month.key === (selected ?? (history ? months.at(-1)?.key : '2026-11')))
  return <section className="cash-flow"><h2>{linked ? <Link to="/analytics">Salary Allocation &amp; Split Cash Flow</Link> : 'Salary Allocation & Split Cash Flow'}</h2>
    <div className="between chart-head"><strong className="amount">{money(history ? amountFor(history, row => settledAllocation(row) && months.some(month => row.date.startsWith(month.key))) : salaryEstimate(state))}</strong><div className="actions"><span className="chart-key">Wallets</span><span className="chart-key black">Beneficiaries</span><select aria-label="Cash flow date range" value={range} onChange={event => { setRange(Number(event.target.value)); setSelected(null) }}><option value={9}>{history ? 'Last 9 months' : 'Apr – Dec 2026'}</option><option value={3}>{history ? 'Last 3 months' : 'Oct – Dec 2026'}</option></select></div></div>
    <div className="chart"><div className="chart-axis" aria-hidden="true"><span>{money(max)}</span><span>{money(max / 2)}</span><span>₦0</span><span>−{money(max / 2)}</span><span>−{money(max)}</span></div>
      <div className="chart-bars" style={{ '--columns': months.length }}>{months.map(month => <button type="button" key={month.key} className={'chart-bar ' + (selectedMonth?.key === month.key ? 'selected' : '')} aria-pressed={selectedMonth?.key === month.key} aria-label={month.label + ' ' + month.key.slice(0, 4) + ', wallets ' + money(month.wallet) + ', beneficiaries ' + money(month.beneficiary)} onClick={() => setSelected(month.key)}>
        {month.wallet > 0 && <span className="bar up" style={{ height: month.wallet / max * 49 + '%' }}/>} {month.beneficiary > 0 && <span className="bar down" style={{ height: month.beneficiary / max * 49 + '%' }}/>}<span className="bar-label">{month.label} {month.key.slice(2, 4)}</span>
      </button>)}</div>
    </div>
    {selectedMonth && <div className="chart-selection" aria-live="polite"><span>{selectedMonth.label} {selectedMonth.key.slice(0, 4)}</span><span className="chart-key">{money(selectedMonth.wallet)}</span><span className="chart-key black">{money(selectedMonth.beneficiary)}</span></div>}
  </section>
}
function SalaryPartition({ state }) {
  const salary = salaryEstimate(state)
  const plan = activePlan(state)
  const allocation = plan.reduce((sum, rule) => sum + ruleAmount(rule, salary), 0)
  const walletIds = new Set(state.destinations.filter(item => item.type === 'wallet').map(item => item.id))
  const walletAllocation = plan.filter(rule => walletIds.has(rule.destinationId)).reduce((sum, rule) => sum + ruleAmount(rule, salary), 0)
  return <Partition salary={salary} allocation={allocation} walletAllocation={walletAllocation}/>
}

function Partition({ salary, allocation, walletAllocation }) {
  const walletArc = salary ? Math.min(100, walletAllocation / salary * 100) : 0
  const splitArc = salary ? Math.min(100, allocation / salary * 100) : 0
  const remainder = salary - allocation
  return <section className="panel partition"><div className="between panel-heading"><h2>Salary Partition</h2><Link to="/rules">See rules <Next/></Link></div>
          <div className="partition-inner"><div className="donut" style={{ '--wallet': walletArc + '%', '--split': splitArc + '%' }}><div><span>Salary Remaining</span><strong>{money(remainder)}</strong><small>{Math.round(salary ? remainder / salary * 100 : 0)}% Left</small></div></div>
          <div className="partition-values"><Link to="/destinations"><span><strong>{money(walletAllocation)}</strong><small>Wallets</small></span><ChevronRight size={17}/></Link><Link to="/destinations?tab=beneficiaries"><span><strong>{money(allocation - walletAllocation)}</strong><small>Beneficiaries</small></span><ChevronRight size={17}/></Link></div></div>
        </section>
}
export function Dashboard({ setup = false }) {
  return walletApiMode ? <ApiDashboard setup={setup}/> : <DemoDashboard setup={setup}/>
}

function SalarySummary({ children }) {
  const track = useRef(null)
  const [selected, setSelected] = useState(0)
  const labels = ['Salary Account Balance', 'Split Allocation', 'Total in Wallets', 'Next Expected Salary']
  const cardOffset = index => {
    const cards = track.current.querySelectorAll('.salary-card, .metric')
    return cards[index].offsetLeft - cards[0].offsetLeft
  }
  function update(event) {
    const left = event.currentTarget.scrollLeft
    const nearest = labels.reduce((best, _, index) => Math.abs(cardOffset(index) - left) < Math.abs(cardOffset(best) - left) ? index : best, 0)
    setSelected(nearest)
  }
  return <><section className="summary-grid" aria-label="Salary summary" ref={track} onScroll={update}>{children}</section>
    <div className="metric-pager" aria-label="Salary metrics">{labels.map((name, index) => <button key={name} type="button" aria-label={'Show ' + name} aria-pressed={selected === index} onClick={() => track.current.scrollTo({ left: cardOffset(index), behavior: 'auto' })}/>)}</div></>
}

function PaydayMetric({ day, loading, error }) {
  const next = nextExpectedPayday(day)
  return <Link className="metric" to="/settings/account"><span>Next Expected Salary <Next/></span>
    <strong>{next ? dateLabel(next) : loading ? 'Checking…' : error ? 'Unavailable' : 'Set payday'}</strong>
    <small>Estimate · Africa/Lagos</small>
  </Link>
}

function ApiDashboard({ setup }) {
  const { items: verification } = useVerification()
  const { user } = useCustomerSession()
  const balance = useApiCollection(true, providerApi.salaryBalance)
  const account = useApiCollection(true, providerApi.salaryAccount)
  const wallets = useApiWallets(true)
  const history = useApiCollection(true, listTransactionHistory)
  const payday = useApiCollection(true, paydayApi.read)
  const savedRules = useApiCollection(true, splitRuleApi.list)
  const details = account.items?.account
  const [hidden, setHidden] = useState(false)
  const today = new Intl.DateTimeFormat('en-NG', { dateStyle: 'full' }).format(new Date())
  const name = user?.user_metadata?.first_name
  const latestSalary = history.items?.find(confirmedSalary)?.amount ?? 0
  const activeRules = savedRules.items?.filter(rule => rule.status === 'active') ?? []
  const allocation = activeRules.reduce((sum, rule) => sum + ruleAmount(rule, latestSalary), 0)
  const walletIds = new Set(wallets.items?.map(wallet => wallet.id))
  const walletAllocation = activeRules.filter(rule => walletIds.has(rule.destinationId)).reduce((sum, rule) => sum + ruleAmount(rule, latestSalary), 0)
  const notifications = useApiCollection(true, listNotifications)
  const recent = notifications.items?.[0]
  const simulation = demoModeEnabled || history.items?.some(row => row.simulated)
  return <>
    <section className="hero dashboard-hero">
      <div className="greeting"><h1>{name ? `Hello, ${name}!` : 'Dashboard'}</h1><p>{simulation ? 'Ledger includes simulated activity' : today}</p></div>
      <div className="notification-stack"><div className="notification-card"><div className="between"><span className="actions"><Bell size={16}/> Notification</span><Link to="/notifications">View <Next/></Link></div><p>{recent ? recent.name : 'Your latest PaySplit notifications will appear here.'}</p></div></div>
      <div className="actions hero-actions"><StatementExport className="hero-export" disabled={!history.items?.some(row => row.posted)} rows={history.items} testLedger>Export <Upload size={17}/></StatementExport><Link className="button primary" to="/destinations/wallets/new"><Plus size={17}/> Create Wallet</Link></div>
    </section>
    <div className="dashboard-body">
      {verification && !verification.financially_eligible && <section className="onboarding between"><div><strong>Complete Onboarding</strong>
        <p>Verify your account to unlock splitting and get a dedicated account number.</p></div>
        <Link className="button primary" to="/verification">Complete Verification <Next/></Link>
      </section>}
      <SalarySummary>
        <div className="salary-card"><h2>Salary Account Balance</h2>
          {balance.items ? <div className="balance-line"><strong>{hidden ? '₦••••••' : money(balance.items.balance_kobo / 100)}</strong><button className="icon-button bare" aria-label={hidden ? 'Show balance' : 'Hide balance'} onClick={() => setHidden(value => !value)}>{hidden ? <EyeOff/> : <Eye/>}</button></div> :
            <ApiCollectionStatus result={balance} label="salary balance"/>}
          {account.items ? <div className="actions muted">{details && <span>{mask(details.account_number.slice(-4))} · {details.bank_name}</span>}{verification && !verification.financially_eligible
            ? <Link to="/verification">Verify identity</Link>
            : verification && <Link to="/setup">{details ? 'View Account Details' : 'Set up salary account'}</Link>}</div> :
            <ApiCollectionStatus result={account} label="salary account"/>}
        </div>
        <div className="summary-metrics">
          <Link className="metric" to="/rules"><span>Split Allocation <Next/></span><strong>{savedRules.items && latestSalary ? money(allocation) : '—'}</strong><small>{activeRules.length} Split running</small></Link>
          <Link className="metric" to="/destinations"><span>Total in Wallets <Next/></span><strong>{wallets.items ? money(wallets.items.reduce((sum, wallet) => sum + wallet.balance, 0)) : '—'}</strong><small>{wallets.items?.filter(wallet => wallet.target).length ?? 0} Target wallets</small></Link>
          <PaydayMetric day={payday.items?.expected_payday} loading={payday.loading} error={payday.error}/>
        </div>
      </SalarySummary>
      <div className="dashboard-grid">
        {history.items ? <CashFlow history={history.items} linked/> : <section className="panel form-panel"><ApiCollectionStatus result={history} label="cash flow"/></section>}
        <Partition salary={latestSalary} allocation={allocation} walletAllocation={walletAllocation}/>
        {history.items ? <Ledger title="Recent Activity & Splits" rows={history.items} compact testLedger/> :
          <section className="panel form-panel"><ApiCollectionStatus result={history} label="transaction history"/></section>}
        <section className="panel wallet-summary"><div className="between panel-heading"><h2>Wallets</h2><Link to="/destinations" aria-label="View wallets"><Next/></Link></div>
          {wallets.items?.length ? wallets.items.slice(0, 3).map(item => <Link className={'wallet-row ' + item.category.toLowerCase()} key={item.id} to={'/destinations/' + item.id}><DestinationIcon category={item.category} color={walletColors[item.color]}/><span><strong>{item.name}</strong><small>{item.category}</small></span><strong>{money(item.balance)}</strong></Link>) :
            wallets.items ? <Empty title="No wallets yet">Create a wallet to start saving.</Empty> : <ApiCollectionStatus result={wallets} label="wallets"/>}
        </section>
      </div>
    </div>
    {setup && <SalarySetup onReady={account.retry}/>}
  </>
}

function DemoDashboard({ setup }) {
  const { state } = useDemo()
  const [hide, setHide] = useState(false)
  const [accountOpen, setAccountOpen] = useState(false)
  const [alert, setAlert] = useState(0)
  const salary = salaryEstimate(state)
  const demoAccount = state.salaryAccount ?? account
  const plan = activePlan(state)
  const wallets = state.destinations.filter(item => item.type === 'wallet')
  const walletTotal = wallets.reduce((sum, item) => sum + walletBalance(state, item.id), 0)
  const allocation = plan.reduce((sum, rule) => sum + ruleAmount(rule, salary), 0)
  return <>
    <section className="hero dashboard-hero">
      <div className="greeting"><h1>Good Afternoon, {state.profile.name.split(' ')[0]}!</h1><p><strong>Wednesday,</strong> December 9th, 2026</p></div>
      <div className="notification-stack"><div className="notification-card"><div className="between"><span className="actions"><Bell size={16}/> Notification</span><Link to={state.profile.alerts ? alerts[alert][1] : '/settings'}>View <Next/></Link></div><p>{state.profile.alerts ? alerts[alert][0] : 'Split notifications are paused.'}</p><div className="dots">{state.profile.alerts && alerts.map(([label], index) => <button key={label} aria-label={'Show notification ' + (index + 1)} aria-pressed={alert === index} onClick={() => setAlert(index)}/>)}</div></div></div>
      <div className="actions hero-actions"><StatementExport className="hero-export" rows={state.ledger}>Export <Upload size={17}/></StatementExport><Link className="button primary" to="/destinations/wallets/new"><Plus size={17}/> Create Wallet</Link></div>
    </section>
    <div className="dashboard-body">
      {(!state.profile.verified || state.setupComplete === false) && <section className="onboarding between"><div><strong>Complete Onboarding</strong><p>{state.profile.verified ? 'Configure your salary, destinations, and first split rule.' : 'Verify your account to unlock splitting and get a dedicated account number.'}</p></div><Link className="button primary" to={state.profile.verified ? '/setup' : '/verification'}>{state.profile.verified ? 'Setup Checklist' : 'Complete Onboarding'} <Next/></Link></section>}
      <SalarySummary>
        <div className="salary-card"><h2>Salary Account Balance</h2><div className="balance-line"><strong>{hide ? '₦••••••' : money(availableBalance(state))}</strong><button className="icon-button bare" aria-label={hide ? 'Show balance' : 'Hide balance'} onClick={() => setHide(!hide)}>{hide ? <EyeOff/> : <Eye/>}</button></div><div className="actions muted">{mask(demoAccount.lastFour)} {state.profile.name}<button className="link-button" onClick={() => setAccountOpen(true)}>View Account Details</button></div></div>
        <div className="summary-metrics">
        <Link className="metric" to="/rules"><span>Split Allocation <Next/></span><strong>{money(allocation)}</strong><small>{plan.length} Split running <em>{Math.round(salary ? allocation / salary * 100 : 0)}% of Salary</em></small></Link>
        <Link className="metric" to="/destinations"><span>Total in Wallets <Next/></span><strong>{money(walletTotal)}</strong><small>{wallets.length} Active wallets <b>{wallets.filter(item => item.target).length} Target wallets</b></small></Link>
        <PaydayMetric day={salaryInfo(state).payday}/>
        </div>
      </SalarySummary>
      <div className="dashboard-grid">
        <CashFlow state={state} linked/>
        <SalaryPartition state={state}/>
        <Ledger title="Recent Activity & Splits" rows={state.ledger} compact/>
        <section className="panel wallet-summary"><div className="between panel-heading"><h2>Wallets</h2><Link to="/destinations" aria-label="View wallets"><Next/></Link></div>
          {wallets.length ? wallets.slice(0, 3).map(item => <Link className={'wallet-row ' + item.category.toLowerCase()} key={item.id} to={'/destinations/' + item.id}><DestinationIcon category={item.category} color={walletColors[item.color]}/><span><strong>{item.name}</strong><small>{item.category}</small></span><strong>{money(walletBalance(state, item.id))}</strong></Link>) : <Empty title="No wallets yet">Create a wallet to start saving.</Empty>}
        </section>
      </div>
    </div>
    {setup && <SalarySetup/>}
    {accountOpen && <Dialog title="Salary Account Details" onClose={() => setAccountOpen(false)}><p className="muted">Fictional demo account</p><dl><div className="between"><dt>Account holder</dt><dd>{state.profile.name}</dd></div><div className="between"><dt>Bank</dt><dd>{demoAccount.bank}</dd></div><div className="between"><dt>Account number</dt><dd>{mask(demoAccount.lastFour)}</dd></div></dl><div className="actions"><Link className="button" to="/settings/account">Account Details</Link><Link className="button primary" to="/setup" onClick={() => setAccountOpen(false)}>Configure</Link></div></Dialog>}
  </>
}

export function Analytics() {
  return walletApiMode ? <TestAnalytics/> : <DemoAnalytics/>
}

function TestAnalytics() {
  const history = useApiCollection(true, listTransactionHistory)
  const wallets = useApiWallets(true)
  const rows = history.items
  const targets = wallets.items?.filter(item => item.target)
  const progress = targets?.length ? Math.round(targets.reduce((total, item) => total + Math.min(item.balance / item.target, 1), 0) / targets.length * 100) : 0
  return <div className="page analytics-page"><PageTitle title="Analytics">{rows?.some(row => row.posted) && <StatementExport rows={rows} testLedger>Export Statement <Upload size={17}/></StatementExport>}</PageTitle>
    <p className="crumb"><Link to="/dashboard">Dashboard</Link> / Analytics</p>
    <p className="muted">Figures use your test ledger and wallet balances.</p>
    {!rows ? <ApiCollectionStatus result={history} label="test analytics"/> : <>
      <div className="admin-metrics">{[
        ['Confirmed Salary Credits', money(amountFor(rows, confirmedSalary)), 'Provider-confirmed test deposits'],
        ['Posted Wallet Allocations', money(amountFor(rows, row => row.destinationType === 'wallet' && settledAllocation(row))), 'Completed allocations to wallets'],
        ['Completed Beneficiary Payouts', money(amountFor(rows, row => row.destinationType === 'beneficiary' && settledAllocation(row))), 'Settled sandbox payouts'],
        ['Wallet Target Attainment', targets ? progress + '%' : '—', targets?.length ? 'Average across targeted wallets' : 'No target data']
      ].map(([label, value, description]) => <div className="metric" key={label}><span>{label}</span><strong>{value}</strong><small>{description}</small></div>)}</div>
      {wallets.error && <ApiCollectionStatus result={wallets} label="wallet targets"/>}
      {rows.length ? <section className="panel test-cash-flow"><CashFlow history={rows}/></section> : <Empty title="No test ledger activity yet">Analytics will show totals when test transactions are posted.</Empty>}
    </>}
  </div>
}

function DemoAnalytics() {
  const { state } = useDemo()
  const successful = state.ledger.filter(row => row.status === 'Successful')
  const completed = successful.reduce((total, row) => total + row.amount, 0)
  const wallets = state.destinations.filter(item => item.type === 'wallet' && item.target)
  const targetProgress = wallets.length ? Math.round(wallets.reduce((total, item) => total + Math.min(1, walletBalance(state, item.id) / item.target), 0) / wallets.length * 100) : 0
  return <div className="page analytics-page"><PageTitle title="Analytics"><StatementExport rows={state.ledger}>Export <Upload size={17}/></StatementExport></PageTitle>
    <p className="crumb"><Link to="/dashboard">Dashboard</Link> / Analytics</p>
    <div className="admin-metrics">{[
      ['Total Confirmed Inflow', money(salaryEstimate(state)), 'Demo salary estimate'],
      ['Total Funds Distributed', money(completed), 'Successful demo allocations'],
      ['Rule Execution Success', (state.ledger.length ? Math.round(successful.length / state.ledger.length * 100) : 0) + '%', 'Completed allocations'],
      ['Monthly Target Attainment', targetProgress + '%', 'Average across targeted wallets']
    ].map(([label, value, description]) => <div className="metric" key={label}><span>{label}</span><strong>{value}</strong><small>{description}</small></div>)}</div>
    <div className="dashboard-grid analytics-chart"><CashFlow state={state}/><SalaryPartition state={state}/></div>
  </div>
}
