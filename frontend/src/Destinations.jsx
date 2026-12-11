import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, Eye, Plus, Search, Trash2 } from 'lucide-react'
import { categories, fictionalAccounts, mask, money, walletBalance } from './demo.js'
import { DestinationIcon } from './Dashboard.jsx'
import { Dialog, Empty, Next, PageTitle, Status, useDemo } from './shared.jsx'
import { Ledger } from './Transactions.jsx'
import { WalletTargetFields, walletColors } from './AllocationFields.jsx'
import { beneficiaryApi, listDestinations, providerApi, splitRuleApi, walletApi, walletApiMode } from './walletApi.js'
import { useApiCollection } from './useApiWallets.js'

export function WalletCards({ items, state, admin = false }) {
  return <div className="wallet-cards">{items.map(item => {
    const balance = item.balance ?? walletBalance(state, item.id)
    const progress = item.target ? Math.round(balance / item.target * 100) : 0
    const card = <><div className="wallet-card-heading"><DestinationIcon category={item.category} color={walletColors[item.color]}/><span><strong>{item.name}</strong><small>{item.category}</small></span><strong>{money(balance)}</strong></div>
      {item.target ? <><div className="between"><span>Progress</span><span>{progress}%</span></div><progress max={item.target} value={Math.min(balance, item.target)} aria-label={item.name + ' target progress'}/><small className="muted">Target {money(item.target)}</small></> : <small className="muted">Flexible wallet</small>}</>
    return admin ? <article key={item.id} className={'wallet-card ' + item.category.toLowerCase()}>{card}</article> : <Link key={item.id} className={'wallet-card ' + item.category.toLowerCase()} to={'/destinations/' + item.id}>{card}</Link>
  })}</div>
}
export function BeneficiaryTable({ items, admin = false, onView }) {
  const entries = items.map(item => ({ ...item, account: item.lastFour ? { bank: item.bankName, lastFour: item.lastFour } : fictionalAccounts.find(entry => entry.id === item.accountId) }))
  return entries.length ? <><div className="table-wrap beneficiary-table" tabIndex={0} role="region" aria-label="Beneficiaries"><table><thead><tr><th>Recipient / Entity</th><th>Bank Name</th><th>Account Number</th><th>Category</th><th>Status</th><th>{admin ? 'Action' : 'Details'}</th></tr></thead>
    <tbody>{entries.map(item => <tr key={item.id}><td>{item.name}</td><td>{item.account?.bank}</td><td>{item.account && mask(item.account.lastFour)}</td><td>{item.category}</td><td><Status>{item.lastFour ? 'Unverified' : item.paused ? 'Paused' : 'Active'}</Status></td><td>{admin ? <div className="actions"><button className="icon-button bare" aria-label={'View ' + item.name} onClick={() => onView(item)}><Eye size={16}/></button><button className="icon-button bare" aria-label="Delete unavailable for demo beneficiary" title="Delete unavailable for demo beneficiary" disabled><Trash2 size={16}/></button></div> : <Link className="icon-button bare" to={'/destinations/' + item.id} aria-label={'View ' + item.name}><Next/></Link>}</td></tr>)}</tbody></table></div>
    {!admin && <ul className="beneficiary-cards rule-cards">{entries.map(item => <li key={item.id}><Link to={'/destinations/' + item.id}><span><strong>{item.name}</strong><small>{item.account?.bank} · {item.account && mask(item.account.lastFour)}</small></span><span><Status>{item.lastFour ? 'Unverified' : item.paused ? 'Paused' : 'Active'}</Status></span><Next/></Link></li>)}</ul>}
    </> : <Empty title="No matching beneficiaries">{admin ? 'This user has no saved beneficiaries.' : 'Add a beneficiary or try another search.'}</Empty>
}
export function ApiCollectionStatus({ result, label = 'wallets' }) {
  if (result.loading) return <p className="panel-heading" role="status">Loading {label}…</p>
  if (result.signIn) return <div className="empty">
    <p role={result.error ? 'alert' : undefined}>{result.error?.message ?? 'Sign in to view ' + label + '.'}</p>
    <Link className="button primary" to="/signin">Sign in</Link>
  </div>
  if (result.error) return <div className="empty">
    <p role="alert">{result.error.message}</p>
    {result.retry && <button onClick={result.retry}>Try again</button>}
  </div>
  return null
}

export function Destinations({ showBeneficiaries = false }) {
  const [params, setParams] = useSearchParams()
  const { state } = useDemo()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All')
  const beneficiary = showBeneficiaries || params.get('tab') === 'beneficiaries'
  const remote = useApiCollection(walletApiMode, beneficiary ? beneficiaryApi.list : walletApi.list)
  const items = walletApiMode ? (remote.items ?? []) : state.destinations.filter(item => item.type === (beneficiary ? 'beneficiary' : 'wallet'))
  const create = <Link className="button primary" to={beneficiary ? '/destinations/beneficiaries/new' : '/destinations/wallets/new'}><Plus size={16}/>{beneficiary ? 'Add Beneficiary' : 'Create Wallet'}</Link>
  return <div className="page destinations-page"><PageTitle title="Destination"/><p className="crumb"><Link to="/dashboard">Dashboard</Link> / Destinations</p>
    <section className="panel destination-panel"><div className="between panel-heading destination-toolbar"><div className="segments" aria-label="Destination type">{[['Wallet', false], ['Beneficiary', true]].map(([label, value]) => <button key={label} aria-pressed={beneficiary === value} onClick={() => setParams(value ? { tab: 'beneficiaries' } : {})}>{label}</button>)}</div><div className="destination-create-desktop">{create}</div></div>
    {(remote.loading || remote.signIn || remote.error) ? <ApiCollectionStatus result={remote} label={beneficiary ? 'beneficiaries' : 'wallets'}/> : beneficiary ? <><div className="between panel-heading"><h2>All Beneficiaries</h2><div className="actions"><label className="search"><Search size={16}/><span className="sr-only">Search beneficiaries</span><input type="search" placeholder="Search" value={query} onChange={event => setQuery(event.target.value)}/></label>{!walletApiMode && <div className="segments" aria-label="Beneficiary status">{['All', 'Active', 'Paused'].map(value => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value}</button>)}</div>}</div></div><BeneficiaryTable items={items.filter(item => item.name.toLowerCase().includes(query.trim().toLowerCase()) && (filter === 'All' || walletApiMode || !!item.paused === (filter === 'Paused')))}/></> :
      items.length ? <WalletCards items={items} state={state}/> : <Empty title="No wallets yet">Create a wallet to start saving.</Empty>}
      <div className="destination-create-mobile">{create}</div>
    </section>
    {!beneficiary && !walletApiMode && <Ledger title="All Wallet Activity" rows={state.ledger.filter(row => items.some(item => item.id === row.destinationId))}/>}
  </div>
}
export function DestinationForm({ type, edit = false }) {
  const { state, update } = useDemo()
  const { id } = useParams()
  const remote = useApiCollection(walletApiMode && edit, listDestinations)
  const current = edit ? (walletApiMode ? remote.items : state.destinations)?.find(item => item.id === id) : null
  const wallet = edit ? current?.type === 'wallet' : type === 'wallet'
  const navigate = useNavigate()
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const title = edit ? 'Edit ' + (wallet ? 'Wallet' : 'Beneficiary') : wallet ? 'Create New Wallet' : 'Create New Recipient / Beneficiary'
  const salaryAccount = useApiCollection(walletApiMode && !wallet, providerApi.salaryAccount)
  const hepaid = salaryAccount.items?.provider === 'hepaid'
  const back = wallet ? '/destinations' : '/destinations?tab=beneficiaries'
  async function save(event) {
    event.preventDefault()
    if (saving) return
    const data = new FormData(event.currentTarget)
    const name = data.get('name').trim()
    if (!name) return setError({ message: 'Enter a destination name.' })
    if (walletApiMode) {
      setSaving(true)
      setError(null)
      try {
        let item
        if (wallet) {
          const draft = { name, category: data.get('category'), target: data.get('target'), color: data.get('color') }
          item = edit ? await walletApi.update(id, draft) : await walletApi.create(draft)
        } else {
          item = await beneficiaryApi.save({
            id: current?.id, name, category: data.get('category'), narration: data.get('narration'),
            bankName: data.get('bankName'), accountNumber: data.get('accountNumber'), bankCode: data.get('bankCode')
          })
        }
        navigate('/destinations/' + item.id)
      } catch (cause) {
        setError(cause)
      } finally {
        setSaving(false)
      }
      return
    }
    if (state.destinations.some(item => item.id !== current?.id && item.type === (wallet ? 'wallet' : 'beneficiary') && item.name.toLowerCase() === name.toLowerCase())) return setError({ message: 'A destination with that name already exists.' })
    const item = { ...current, id: current?.id ?? crypto.randomUUID(), name, type: wallet ? 'wallet' : 'beneficiary', category: data.get('category'), ...(wallet ? { target: Number(data.get('target')) || 0, color: data.get('color') } : { accountId: data.get('account'), narration: data.get('narration').trim() }) }
    update(previous => ({ ...previous, destinations: edit ? previous.destinations.map(entry => entry.id === id ? item : entry) : [...previous.destinations, item] }))
    navigate('/destinations/' + item.id)
  }
  if (edit && walletApiMode && (remote.loading || remote.error || remote.signIn)) return <div className="page"><ApiCollectionStatus result={remote} label="destination"/></div>
  if (edit && !current) return <div className="page"><Empty title="Destination unavailable">This destination could not be found.</Empty><Link to={back}>Back to destinations</Link></div>
  return <><Destinations showBeneficiaries={!wallet}/><Dialog title={title} onClose={() => navigate(edit ? '/destinations/' + id : back)} className="destination-dialog">
    <form onSubmit={save}>
      <p className="muted">{wallet ? 'Organise your salary around a savings goal.' : walletApiMode ? 'Use fictional account details. Beneficiaries remain unverified.' : 'Choose a fictional account for this demo beneficiary.'}</p>
      <fieldset className="form-grid two destination-fields"><label>{wallet ? 'Wallet Name' : 'Recipient Name'}<input name="name" required maxLength={45} defaultValue={current?.name} placeholder={wallet ? 'e.g. Holiday Fund' : 'e.g. Family Support'}/></label>
      <label>Select Category<select name="category" defaultValue={current?.category ?? (wallet ? 'Savings' : 'Bills')}>{categories.map(category => <option key={category}>{category}</option>)}</select></label>
      {wallet ? <WalletTargetFields initialTarget={current?.target} initialColor={current?.color}/> :
        <>{walletApiMode ? <>
        <label>Bank Name<input name="bankName" required maxLength={60} defaultValue={current?.bankName}/></label>
        <label>{edit ? 'Replacement Account Number (optional)' : 'Fictional Account Number'}<input name="accountNumber" required={!edit} inputMode="numeric" pattern="[0-9]{10}" maxLength={10} autoComplete="off" placeholder={edit ? mask(current.lastFour) : '10 digits'}/></label>
        {hepaid && <label>Test Bank Code (optional)<input name="bankCode" inputMode="numeric" pattern="[0-9]{3,8}" maxLength={8}/><small className="muted">Enter this with the full test account number to enable sandbox payouts.</small></label>}
        {salaryAccount.error && <p className="muted full-form-row">Payment provider details could not be loaded. You can still save this destination.</p>}
        </> : <label className="full-form-row">Fictional Bank Account<select name="account" required defaultValue={current?.accountId ?? ''}><option value="" disabled>Select a demo account</option>{fictionalAccounts.map(item => <option key={item.id} value={item.id}>{item.name} · {item.bank} · {mask(item.lastFour)}</option>)}</select></label>}
        <label className="full-form-row">Payment Narration / Reference Note (optional)<input name="narration" defaultValue={current?.narration} maxLength={80} placeholder="e.g. payment for rent"/></label></>}
      </fieldset>
      {error && <p role="alert" className="error">{error.message} {error.status === 401 && <Link to="/signin">Sign in</Link>}</p>}
      <div className="actions form-actions matched-dialog-actions"><Link className="button" to={edit ? '/destinations/' + id : back}>Cancel</Link><button className="primary" disabled={saving}>{saving ? 'Saving…' : edit ? 'Save Changes' : wallet ? 'Create Wallet' : walletApiMode ? 'Add Beneficiary' : 'Add Demo Beneficiary'}</button></div>
    </form>
  </Dialog></>
}
export function DestinationDetail() {
  const { id } = useParams()
  const { state, update } = useDemo()
  const remote = useApiCollection(walletApiMode, listDestinations)
  const savedRules = useApiCollection(walletApiMode, splitRuleApi.list)
  const item = (walletApiMode ? remote.items : state.destinations)?.find(entry => entry.id === id)
  if (walletApiMode && (remote.loading || remote.signIn || remote.error)) {
    return <div className="page"><PageTitle title="Destination"/><ApiCollectionStatus result={remote} label="destinations"/><Link to="/destinations">Back to destinations</Link></div>
  }
  if (!item) return <div className="page"><Empty title="Destination unavailable">This destination could not be found.</Empty><Link to="/destinations">Back to destinations</Link></div>
  const wallet = item.type === 'wallet'
  const account = walletApiMode && !wallet ? { name: item.name, bank: item.bankName, lastFour: item.lastFour } : fictionalAccounts.find(entry => entry.id === item.accountId)
  const balance = walletApiMode ? item.balance ?? 0 : walletBalance(state, id)
  const rules = (walletApiMode ? savedRules.items ?? [] : state.rules).filter(rule => rule.destinationId === id)
  const ruleLink = rules.length ? '/rules/' + rules[0].id : '/rules/new?destination=' + id
  return <div className="page"><PageTitle title={item.name}>{!walletApiMode && !wallet && <button onClick={() => update(previous => ({ ...previous, destinations: previous.destinations.map(entry => entry.id === id ? { ...entry, paused: !entry.paused } : entry) }))}>{item.paused ? 'Resume Beneficiary' : 'Pause Beneficiary'}</button>}<Link className="button" to={'/destinations/' + id + '/edit'}>Edit {wallet ? 'Wallet' : 'Beneficiary'}</Link>{(!walletApiMode || savedRules.items) && <Link className="button primary" to={ruleLink}>{rules.length ? 'View Rule' : 'Configure Rule'}</Link>}</PageTitle>
    <Link className="back" to={wallet ? '/destinations' : '/destinations?tab=beneficiaries'}><ArrowLeft size={17}/> Destinations</Link>
    <section className="panel destination-detail"><div className="detail-grid"><div className="metric"><span>{wallet ? 'Available Balance' : walletApiMode ? 'Verification Status' : 'Total Allocated'}</span><strong>{walletApiMode && !wallet ? 'Unverified' : money(balance)}</strong><small>{item.category}</small></div>
      {item.target > 0 && <><div className="metric"><span>Total Amount Needed</span><strong>{money(Math.max(0, item.target - balance))}</strong><small>To reach target</small></div><div className="metric"><span>Goal Progress Target</span><strong>{Math.round(balance / item.target * 100)}%</strong><progress aria-label="Goal progress" max={item.target} value={Math.min(item.target, balance)}/></div></>}
      {account && <div className="metric"><span>Fictional Account Details</span><strong>{mask(account.lastFour)}</strong><small>{account.name} · {account.bank} <Status>{item.lastFour ? 'Unverified' : item.paused ? 'Paused' : 'Active'}</Status></small></div>}</div>
    </section>
    <section className="destination-linked"><h2>Linked Rule</h2>
      {walletApiMode && !savedRules.items ? <ApiCollectionStatus result={savedRules} label="linked rule"/> : rules.length ? rules.map(rule => <article className="panel" key={rule.id}>
        <p className="muted">Allocation Method/Value</p><strong>{rule.method === 'percentage' ? `${rule.value}%` : money(rule.value)}</strong>
        <Link className="button" to={'/rules/' + rule.id + '/edit'}>Reconfigure Rule</Link>
      </article>) : <p className="muted">No split rule linked yet.</p>}
    </section>
    {!wallet && item.narration && <p className="beneficiary-note"><strong>Payment Narration</strong> {item.narration}</p>}
    {walletApiMode ? <section className="panel destination-history"><div className="between"><h2>{wallet ? 'Recent Activity' : 'Transfer History'}</h2><Link to="/transactions">See all</Link></div><p className="muted">Destination-specific history is unavailable.</p></section> : <Ledger title={wallet ? 'Recent Activity' : 'Transfer History'} rows={state.ledger.filter(row => row.destinationId === id)}/>}
  </div>
}
