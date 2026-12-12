import { useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { RuleAllocationFields } from './AllocationFields.jsx'
import { ArrowLeft, Play, Plus, Search } from 'lucide-react'
import { activePlan, availableBalance, money, reviewRun, ruleAmount, runSplit, salary, salaryEstimate } from './demo.js'
import { Dialog, Empty, Next, PageTitle, Status, useDemo } from './shared.jsx'
import { ApiCollectionStatus } from './Destinations.jsx'
import { useApiCollection } from './useApiWallets.js'
import { demoModeEnabled, listDestinations, splitRuleApi, splitRunApi, walletApiMode } from './walletApi.js'
import { useVerification } from './VerificationState.jsx'

async function loadRules(signal) {
  const [rules, destinations] = await Promise.all([splitRuleApi.list(signal), listDestinations(signal)])
  return { rules, destinations }
}

const ruleValue = (rule, estimate) => rule.status && rule.method === 'percentage'
  ? rule.value + '% of salary'
  : money(ruleAmount(rule, estimate))
const ruleStatus = rule => rule.status === 'draft' ? 'Draft' : rule.status === 'active' || rule.active ? 'Active' : 'Paused'

const palette = ['#30a5ee', '#16191a', '#19496b', '#072664', '#2189c8']
export function RulesTable({ rules, destinations, onToggle, estimate = salary, readOnly = false }) {
  const linked = !readOnly && (onToggle || rules.some(rule => rule.status))
  return rules.length ? <><div className="table-wrap rules-table" tabIndex={0} role="region" aria-label="Salary rules"><table><thead><tr><th>Rule Name</th><th>Destination</th><th>Method</th><th>Priority</th><th>Amount Per Split</th><th>Status</th>{linked && <th>Actions</th>}</tr></thead>
    <tbody>{rules.map(rule => <tr key={rule.id}><td>{linked ? <Link to={'/rules/' + rule.id}>{rule.name}</Link> : rule.name}</td><td>{destinations.find(item => item.id === rule.destinationId)?.name}</td><td>{rule.method === 'percentage' ? rule.value + '%' : 'Fixed amount'}</td><td>{rule.priority}</td><td>{ruleValue(rule, estimate)}</td><td><Status>{ruleStatus(rule)}</Status></td>{linked && <td><div className="actions"><Link to={'/rules/' + rule.id + '/edit'}>Edit<span className="sr-only"> {rule.name}</span></Link>{onToggle && <button onClick={() => onToggle(rule.id)}>{rule.active ? 'Pause' : 'Resume'}<span className="sr-only"> {rule.name}</span></button>}</div></td>}</tr>)}</tbody></table></div>{linked && <ul className="rule-cards">{rules.map(rule => <li key={rule.id}><Link to={'/rules/' + rule.id}><span><strong>{rule.name}</strong><small>{destinations.find(item => item.id === rule.destinationId)?.name}</small></span><span><strong>{ruleValue(rule, estimate)}</strong><Status>{ruleStatus(rule)}</Status></span><Next/></Link></li>)}</ul>}</> : <Empty title="No matching split rules">Create a split rule or change the filters.</Empty>
}
export function Rules({ apiResult } = {}) {
  const { state, update } = useDemo()
  const salary = salaryEstimate(state)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('All')
  const ownResult = useApiCollection(walletApiMode && !apiResult, loadRules)
  const credits = useApiCollection(walletApiMode, splitRunApi.listSalaryCredits)
  const remote = apiResult ?? ownResult
  if (walletApiMode) {
    const workspace = remote.items
    const latest = credits.items?.find(credit => !credit.reversed)
    const baseline = latest ? latest.salary_kobo / 100 : null
    const active = workspace?.rules.filter(rule => rule.status === 'active') ?? []
    const allocated = baseline === null ? null : active.reduce((sum, rule) => sum + ruleAmount(rule, baseline), 0)
    return <div className="page"><PageTitle title="Split Rules"><Link className="button" to="/rules/run">Preview Split</Link><Link className="button" to="/rules/execute"><Play size={16}/> Run Now</Link><Link className="button primary" to="/rules/new"><Plus size={17}/> Add New Rule</Link></PageTitle>
      <p className="crumb"><Link to="/dashboard">Dashboard</Link> / Split Rules</p>
      <section className="panel"><div className="allocation-overview"><div className="between"><div><small>Monthly Salary Baseline</small><strong className="amount">{baseline === null ? '—' : money(baseline)}</strong></div><div><small>Total Allocated</small><strong>{allocated === null ? '—' : money(allocated)}</strong></div><div><small>Current Amount Remaining</small><strong className="green">{baseline === null ? '—' : money(baseline - allocated)}</strong></div></div>
        <p>Allocation Progress{baseline ? ` (${Math.round(allocated / baseline * 100)}% of Salary)` : ''}</p><div className="allocation-bar" aria-hidden="true">{baseline > 0 && active.map((rule, index) => <span key={rule.id} style={{ width: ruleAmount(rule, baseline) / Math.max(baseline, allocated) * 100 + '%', background: palette[index % palette.length] }}/>)}</div>
        {credits.error ? <ApiCollectionStatus result={credits} label="salary baseline"/> : !credits.loading && baseline === null && <p className="muted">No confirmed salary credit yet.</p>}
        </div>
        <div className="between panel-heading"><h2>All Salary Rules</h2><div className="actions"><label className="search"><Search size={17}/><span className="sr-only">Search split rules</span><input type="search" placeholder="Search" value={query} onChange={event => setQuery(event.target.value)}/></label><div className="segments" aria-label="Rule status">{['All', 'Active', 'Draft'].map(value => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value}</button>)}</div></div></div>
        {workspace ? <RulesTable rules={workspace.rules.filter(rule => rule.name.toLowerCase().includes(query.trim().toLowerCase()) && (filter === 'All' || ruleStatus(rule) === filter))} destinations={workspace.destinations}/> : <ApiCollectionStatus result={remote} label="split rules"/>}
      </section>
    </div>
  }
  const plan = activePlan(state)
  const total = plan.reduce((sum, item) => sum + ruleAmount(item, salary), 0)
  const matches = [...state.rules].sort((a, b) => a.priority - b.priority).filter(rule => rule.name.toLowerCase().includes(query.trim().toLowerCase()) && (filter === 'All' || rule.active === (filter === 'Active')))
  const toggle = id => update(previous => ({ ...previous, rules: previous.rules.map(rule => rule.id === id ? { ...rule, active: !rule.active } : rule) }))
  return <div className="page"><PageTitle title="Split Rules"><Link className="button" to="/rules/run"><Play size={16}/> Run Now</Link><Link className="button primary" to="/rules/new"><Plus size={17}/> Add Split Rule</Link></PageTitle>
    <p className="crumb"><Link to="/dashboard">Dashboard</Link> / Split Rules</p>
    <section className="panel"><div className="allocation-overview"><div className="between"><div><small>Monthly Salary Estimate</small><strong className="amount">{money(salary)}</strong></div><div><small>Total Allocated</small><strong>{money(total)}</strong></div><div><small>Current Amount Remaining</small><strong className={total <= salary ? 'green' : 'error'}>{money(salary - total)}</strong></div></div>
      <p>Allocated Progress ({Math.round(salary ? total / salary * 100 : 0)}% of Salary)</p><div className="allocation-bar" aria-hidden="true">{plan.map((rule, index) => <span key={rule.id} style={{ width: ruleAmount(rule, salary) / Math.max(total, salary, 1) * 100 + '%', background: palette[index % palette.length] }}/>)}</div>
      <div className="actions allocation-legend">{plan.map((rule, index) => <span key={rule.id}><i style={{ background: palette[index % palette.length] }}/>{rule.name} · {money(ruleAmount(rule, salary))}</span>)}</div>
      {total > salary && <p className="error">Active allocations exceed the salary estimate. Rules without available funds will be skipped in priority order.</p>}</div>
      <div className="between panel-heading"><h2>All Salary Rules</h2><div className="actions"><label className="search"><Search size={17}/><span className="sr-only">Search split rules</span><input type="search" placeholder="Search" value={query} onChange={event => setQuery(event.target.value)}/></label>
        <div className="segments" aria-label="Rule status">{['All', 'Active', 'Paused'].map(value => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value}</button>)}</div></div></div>
      <RulesTable rules={matches} destinations={state.destinations} onToggle={toggle} estimate={salary}/>
      <div className="panel-footer">{matches.length} {matches.length === 1 ? 'rule' : 'rules'}</div>
    </section>
  </div>
}
export function RuleForm({ edit = false }) {
  const { id } = useParams()
  const { state, update } = useDemo()
  const remote = useApiCollection(walletApiMode, loadRules)
  const navigate = useNavigate()
  const workspace = walletApiMode ? remote.items : state
  const current = edit ? workspace?.rules.find(rule => rule.id === id) : null

  async function save(draft) {
    if (walletApiMode) {
      await splitRuleApi.save(draft, workspace.destinations.find(item => item.id === draft.destinationId))
    } else {
      const item = { ...draft, id: current?.id ?? crypto.randomUUID(), name: draft.name.trim(), value: Number(draft.value), priority: Number(draft.priority) }
      update(previous => ({ ...previous, rules: edit ? previous.rules.map(rule => rule.id === id ? item : rule) : [...previous.rules, item] }))
    }
    navigate('/rules')
  }

  return <><Rules apiResult={walletApiMode ? remote : undefined}/><Dialog title={edit ? 'Edit Split Rule' : 'Add Split Rule'} onClose={() => navigate('/rules')} className="destination-dialog">
    {!workspace ? <ApiCollectionStatus result={remote} label="split rules"/> :
      edit && !current ? <Empty title="Rule unavailable">This split rule could not be found.</Empty> :
      !workspace.destinations.length ? <Empty title="Add a destination first"><Link to="/destinations">Go to destinations</Link></Empty> :
      <RuleEditor current={current} destinations={workspace.destinations} nextPriority={Math.max(0, ...workspace.rules.map(rule => rule.priority)) + 1} estimate={salaryEstimate(state)} onSave={save}/>}
  </Dialog></>
}

function RuleEditor({ current, destinations, nextPriority, estimate, onSave }) {
  const [params] = useSearchParams()
  const [draft, setDraft] = useState(() => current ?? {
    name: '', destinationId: destinations.some(item => item.id === params.get('destination')) ? params.get('destination') : '',
    method: 'fixed', value: '', priority: walletApiMode ? Math.min(nextPriority, 10) : nextPriority, active: true
  })
  const [review, setReview] = useState(false)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const field = key => ({ value: draft[key], onChange: event => setDraft({ ...draft, [key]: event.target.value }) })
  function submit(event) {
    event.preventDefault()
    if (!draft.name.trim()) return setError('Enter a name for this split rule.')
    setError('')
    setReview(true)
  }
  async function save() {
    setSaving(true)
    setError('')
    try {
      await onSave(draft)
    } catch (cause) {
      setError(cause.message)
    } finally {
      setSaving(false)
    }
  }
  const allocation = walletApiMode
    ? ruleValue({ ...draft, value: Number(draft.value), status: 'draft' })
    : (draft.method === 'percentage' ? draft.value + '% · ' : '') + money(ruleAmount({ ...draft, value: Number(draft.value) }, estimate))
  return review ?
    <section><h2>Review Split Rule</h2><p className="muted">{walletApiMode ? 'Saving makes this rule a draft that can be used in a split estimate.' : 'This rule is applied when a demo split runs.'}</p>
      <dl>{[['Name', draft.name], ['Destination', destinations.find(item => item.id === draft.destinationId)?.name], ['Allocation', allocation], ['Priority', draft.priority]].map(([label, value]) => <div className="between" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="actions form-actions"><button onClick={() => { setError(''); setReview(false) }} disabled={saving}>Go Back</button><button className="primary" onClick={save} disabled={saving}>{saving ? 'Saving…' : 'Save Split Rule'}</button></div>
    </section> :
    <form onSubmit={submit}><div className="form-grid two">
      <label>Rule Name<input required maxLength={45} {...field('name')}/></label>
      <label>Priority<input required type="number" min="1" max={walletApiMode ? 10 : 999} {...field('priority')}/><small className="muted">Lower numbers run first.</small></label>
      </div><RuleAllocationFields destinations={destinations} draft={draft} setDraft={setDraft} salary={walletApiMode ? 1_000_000_000 : estimate}/>
      {error && <p className="error" role="alert">{error}</p>}<div className="actions form-actions matched-dialog-actions"><Link className="button" to="/rules">Cancel</Link><button className="primary">Review Rule <Next/></button></div>
    </form>
}
export function RuleDetail() {
  const { state, update } = useDemo()
  const { id } = useParams()
  const navigate = useNavigate()
  const remote = useApiCollection(walletApiMode, loadRules)
  const verification = useVerification()
  const [changing, setChanging] = useState(false)
  const [error, setError] = useState('')
  const workspace = walletApiMode ? remote.items : state
  const rule = workspace?.rules.find(item => item.id === id)
  async function changeStatus() {
    if (changing) return
    setChanging(true)
    setError('')
    try {
      await splitRuleApi.updateStatus(id, rule.status === 'active' ? 'draft' : 'active')
      remote.retry()
    } catch (cause) {
      setError(cause.message)
    } finally {
      setChanging(false)
    }
  }
  return <><Rules apiResult={walletApiMode ? remote : undefined}/><Dialog title="Salary Rule Details" className="sheet-dialog" onClose={() => navigate('/rules')}>
    {!workspace ? <ApiCollectionStatus result={remote} label="split rule"/> : rule ? <><h3>{rule.name} <Status>{ruleStatus(rule)}</Status></h3><dl>{[
      ['Destination', workspace.destinations.find(item => item.id === rule.destinationId)?.name],
      ['Allocation', ruleValue(rule, salaryEstimate(state))], ['Method', rule.method === 'percentage' ? rule.value + '%' : 'Fixed amount'], ['Priority', rule.priority]
    ].map(([label, value]) => <div className="between" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl>
    {error && <p className="error" role="alert">{error}</p>}
    {walletApiMode && rule.status !== 'active' && verification.items && !verification.items.financially_eligible && <p><Link to="/verification">Verify your identity</Link> before activating a rule.</p>}
    <div className="actions form-actions">{walletApiMode ? <button disabled={changing || (rule.status !== 'active' && !verification.items?.financially_eligible)} onClick={changeStatus}>{rule.status === 'active' ? 'Move to Draft' : 'Activate Rule'}</button> :
      <button onClick={() => update(previous => ({ ...previous, rules: previous.rules.map(item => item.id === id ? { ...item, active: !item.active } : item) }))}>{rule.active ? 'Pause Rule' : 'Resume Rule'}</button>}
      <Link className="button primary" to={'/rules/' + id + '/edit'}>Edit Rule</Link></div></> : <Empty title="Rule unavailable">This split rule could not be found.</Empty>}
  </Dialog></>
}
export function RunSplit() {
  return walletApiMode ? <ApiSplitPreview/> : <DemoRunSplit/>
}

function ApiSplitPreview() {
  const remote = useApiCollection(true, splitRuleApi.list)
  const [salary, setSalary] = useState('600000')
  const [selected, setSelected] = useState([])
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  async function submit(event) {
    event.preventDefault()
    setError('')
    setResult(null)
    setLoading(true)
    try {
      setResult(await splitRuleApi.preview(salary, selected))
    } catch (cause) {
      setError(cause.message)
    } finally {
      setLoading(false)
    }
  }

  return <div className="page"><PageTitle title="Split Preview"/><Link className="back" to="/rules"><ArrowLeft size={17}/> Split Rules</Link>
    <section className="panel form-panel"><h2>Salary Split Estimate</h2><p className="muted">Use a hypothetical salary and saved draft rules. This preview moves no money.</p>
      {!remote.items ? <ApiCollectionStatus result={remote} label="split rules"/> : !remote.items.length
        ? <Empty title="No saved rules"><Link to="/rules/new">Add a draft rule</Link></Empty> :
        <form onSubmit={submit}>
          <label>Hypothetical salary (₦)<input type="number" min="0" max="1000000000" step=".01" required disabled={loading} value={salary} onChange={event => { setSalary(event.target.value); setResult(null) }}/></label>
          <fieldset className="split-preview-rules" disabled={loading}><legend>Saved rules</legend>
            <button type="button" className="link-button" onClick={() => { setSelected(remote.items.map(rule => rule.id)); setResult(null) }}>Select all</button>
            {remote.items.map(rule => <label className="inline-check" key={rule.id}><input type="checkbox" checked={selected.includes(rule.id)} onChange={event => {
              setSelected(event.target.checked ? [...selected, rule.id] : selected.filter(id => id !== rule.id))
              setResult(null)
            }}/>{rule.name} · Priority {rule.priority} · {ruleStatus(rule)}</label>)}
          </fieldset>
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary" disabled={loading || !selected.length}>{loading ? 'Calculating…' : 'Calculate Estimate'}</button>
        </form>}
      {result && <dl aria-label="Split estimate results">{result.allocations.map(row => <div className="between" key={row.rule_id}><dt>{row.name}<small>Requested {money(row.requested_kobo / 100)}</small></dt><dd>{money(row.projected_kobo / 100)}{row.status === 'skipped' && <small>{outcomeLabels[row.skip_reason] ?? 'Skipped'}</small>}</dd></div>)}<div className="between"><dt>Remaining Salary</dt><dd><strong>{money(result.remaining_kobo / 100)}</strong></dd></div></dl>}
    </section>
  </div>
}

function DemoRunSplit() {
  const { state, update } = useDemo()
  const [result, setResult] = useState(null)
  const { rows, remaining } = result ?? reviewRun(state)
  const ready = state.profile.verified && rows.length > 0 && !result && rows.some(row => row.status === 'Successful')
  const run = () => {
    if (!ready) return
    const next = runSplit(state)
    setResult({ rows: next.ledger.slice(0, rows.length), remaining: availableBalance(next) })
    update(next)
  }
  return <div className="page"><PageTitle title={result ? 'Demo Split Results' : 'Run Now'}/><Link className="back" to="/rules"><ArrowLeft size={17}/> Split Rules</Link>
    <section className="panel form-panel"><h2>{result ? 'Simulated split complete' : 'Review Salary Split'}</h2><p className="muted">Demo only. This updates the fictional ledger and wallet balances in this browser.</p>
      {!state.profile.verified && <p className="error">Complete <Link to="/verification">demo verification</Link> to run a simulated split.</p>}
      {!rows.length ? <Empty title="No active rules">Add or resume a split rule first.</Empty> : <dl>{rows.map((row, index) => <div className="between" key={row.id ?? index}><dt>{state.destinations.find(item => item.id === row.destinationId)?.name}<small>{result ? row.note : row.status === 'Skipped' ? 'Will skip · ' + row.note : 'Will allocate'}</small></dt><dd>{money(row.amount)} {result && <Status>{row.status}</Status>}</dd></div>)}<div className="between"><dt>Salary Remaining</dt><dd><strong>{money(remaining)}</strong></dd></div></dl>}
      {!result && rows.length > 0 && rows.every(row => row.status === 'Skipped') && <p className="error">None of the active rules can run. Review the reasons above.</p>}
      {result ? <Link className="button primary" to="/transactions">View Transaction History</Link> : <button className="primary" disabled={!ready} onClick={run}>Run Demo Split</button>}
    </section>
  </div>
}


const outcomeLabels = {
  wallet_posted: 'Posted to wallet',
  beneficiary_simulated: 'Awaiting payout integration',
  beneficiary_queued: 'Queued for sandbox payout',
  awaiting_payout_integration: 'Awaiting payout integration',
  insufficient_funds: 'Skipped · Insufficient funds',
  rounds_to_zero: 'Skipped · Rounds down to zero',
  recipient_required: 'Skipped · Test payout details required'
}
const payoutLabels = { queued: 'Payout queued', pending: 'Payout pending', succeeded: 'Payout succeeded',
  failed: 'Payout failed · funds released', reversed: 'Payout reversed · funds released' }

export function ApiRunNow() {
  const remote = useApiCollection(walletApiMode, splitRunApi.listSalaryCredits)
  const verification = useVerification()
  const [params] = useSearchParams()
  const [cycle, setCycle] = useState(() => params.get('cycle') ?? '')
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const credit = remote.items?.find(item => item.pay_cycle === cycle)
  async function submit(event) {
    event.preventDefault()
    if (!credit || loading) return
    setError('')
    setResult(null)
    setLoading(true)
    try {
      setResult(credit.run_id ? await splitRunApi.read(credit.run_id) : await splitRunApi.run(cycle))
    } catch (cause) {
      setError(cause.message)
    } finally {
      setLoading(false)
    }
  }
  async function refreshPayouts() {
    setError('')
    setLoading(true)
    try {
      setResult(await splitRunApi.reconcile(result.id))
    } catch (cause) {
      setError(cause.message)
    } finally {
      setLoading(false)
    }
  }
  if (!walletApiMode) return <DemoRunSplit/>
  return <div className="page"><PageTitle title="Run Now"/><Link className="back" to="/rules"><ArrowLeft size={17}/> Split Rules</Link>
    <section className="panel form-panel"><h2>{demoModeEnabled ? 'Simulated Salary Splits' : 'Run a Confirmed Salary Split'}</h2><p className="muted">{demoModeEnabled ? 'This local demo uses simulated salary credits and beneficiary outcomes.' : 'Confirmed salary credits fund wallet allocations and eligible sandbox payouts.'}</p>
      {!remote.items ? <ApiCollectionStatus result={remote} label="confirmed salary credits"/> :
      remote.items.length === 0 ? <Empty title="No confirmed salary credits"><Link to="/rules/run">Preview a split</Link> with a hypothetical salary.</Empty> :
        <form onSubmit={submit}>
          <label>{demoModeEnabled ? 'Demo pay cycle' : 'Confirmed pay cycle'}<select required disabled={loading} value={cycle} onChange={event => { setCycle(event.target.value); setResult(null); setError('') }}>
            <option value="">Choose a pay cycle</option>
            {remote.items.map(item => <option key={item.pay_cycle} value={item.pay_cycle} disabled={item.reversed && !item.run_id}>{item.pay_cycle.slice(0, 7)} · {money(item.salary_kobo / 100)}{item.simulated ? ' · Simulated' : ''}{item.reversed ? ' · Reversed' : item.run_id ? ' · Processed' : ''}</option>)}
          </select></label>
          {credit && !credit.run_id && verification.items && !verification.items.financially_eligible && <p><Link to="/verification">Verify your identity</Link> before running a split.</p>}
          {error && <p className="error" role="alert">{error}</p>}
          <button className="primary" disabled={!credit || loading || Boolean(result) || (!credit.run_id && !verification.items?.financially_eligible)}>{loading ? 'Loading…' : credit?.run_id ? 'View Run' : credit?.simulated ? 'Run Simulated Split' : 'Run Confirmed Split'}</button>
        </form>}
      {result && <dl aria-label={result.simulated ? 'Simulated split results' : 'Confirmed split results'}>
        {result.simulated && <div className="between"><dt>Simulated Salary Credit</dt><dd>{money(result.salary_kobo / 100)}</dd></div>}
        {result.outcomes.map(row => <div className="between" key={row.rule_id}><dt>{row.rule_name}<small>{result.simulated && row.status === 'beneficiary_simulated' ? 'Simulated beneficiary allocation' : payoutLabels[row.payout_status] ?? outcomeLabels[row.skip_reason ?? row.status]} · Requested {money(row.requested_kobo / 100)}</small>{row.payout_reference && <small>{row.payout_reference}</small>}</dt><dd>{money(row.allocated_kobo / 100)}</dd></div>)}
        <div className="between"><dt>Wallet Postings</dt><dd>{money(result.wallet_allocated_kobo / 100)}</dd></div>
        {result.simulated_beneficiary_kobo > 0 && <div className="between"><dt>{result.simulated ? 'Simulated Beneficiary Allocations' : 'Beneficiaries Awaiting Payout Integration'}</dt><dd>{money(result.simulated_beneficiary_kobo / 100)}</dd></div>}
        {result.beneficiary_payout_kobo > 0 && <div className="between"><dt>Beneficiary Payout Allocations</dt><dd>{money(result.beneficiary_payout_kobo / 100)}</dd></div>}
        <div className="between"><dt>Total Allocated by Rules</dt><dd>{money(result.allocated_kobo / 100)}</dd></div>
        <div className="between"><dt>Unallocated Salary</dt><dd><strong>{money(result.remaining_kobo / 100)}</strong></dd></div>
      </dl>}
      {result?.outcomes.some(row => row.payout_status) && <button disabled={loading} onClick={refreshPayouts}>Check Payout Status</button>}
      {result && <Link className="button" to="/transactions">View Transaction History</Link>}
    </section>
  </div>
}
