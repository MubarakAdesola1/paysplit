import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Banknote, Check, GitFork, Landmark, Users, Wallet } from 'lucide-react'
import { categories, fictionalAccounts, mask, money, salaryInfo } from './demo.js'
import { RuleAllocationFields, WalletTargetFields } from './AllocationFields.jsx'
import { Dialog, useDemo } from './shared.jsx'
import { ApiSalarySetup } from './ProviderSetup.jsx'
import { walletApiMode } from './walletApi.js'

const steps = [
  ['Income', 'Salary Income Source', Banknote],
  ['Account', 'Link Account Number', Landmark],
  ['Wallet', 'Create First Wallet', Wallet],
  ['Beneficiary', 'Create First Recipient / Beneficiary', Users],
  ['Split Rule', 'Create First Split Rule', GitFork]
]
const emptyDestination = { name: '', category: '', target: '', accountId: '', color: 'Green', narration: '' }
const progressLabels = [['Income', 'Salary Info', 0], ['Wallets', 'Savings Pocket', 2], ['Recipients', 'Beneficiary', 3], ['Rules', 'Split Strategy', 4]]
export function SalarySetup({ onReady } = {}) {
  const { state } = useDemo()
  const navigate = useNavigate()
  if (walletApiMode) return <ApiSalarySetup onReady={onReady}/>
  if (state.profile.verified) return <DemoSalarySetup/>
  return <Dialog title="Salary Account Setup" className="setup-dialog" onClose={() => navigate('/dashboard')}>
    <p>Complete the demo identity verification to set up a fictional salary account.</p>
    <Link className="button primary" to="/verification">Verify identity</Link>
  </Dialog>
}

function DemoSalarySetup() {
  const { state, update } = useDemo()
  const navigate = useNavigate()
  const [step, setStep] = useState(0)
  const [income, setIncome] = useState(() => salaryInfo(state))
  const [source, setSource] = useState(state.salaryAccount?.id ?? '')
  const [wallet, setWallet] = useState(emptyDestination)
  const [beneficiary, setBeneficiary] = useState(emptyDestination)
  const [rule, setRule] = useState({ name: '', destinationId: '', method: 'fixed', value: '', priority: 1 })
  const [error, setError] = useState('')
  const staged = [
    ...(wallet.name.trim() && wallet.category ? [{ ...wallet, id: 'setup-wallet', type: 'wallet' }] : []),
    ...(beneficiary.name.trim() && beneficiary.accountId ? [{ ...beneficiary, id: 'setup-beneficiary', type: 'beneficiary' }] : [])
  ]
  const options = [...state.destinations, ...staged]
  const close = () => navigate('/dashboard')
  const go = next => { setError(''); setStep(next) }
  const field = (record, setter, key) => ({ value: record[key], onChange: event => setter({ ...record, [key]: event.target.value }) })
  function finish(includeRule) {
    const map = new Map(staged.map(item => [item.id, crypto.randomUUID()]))
    const destinations = staged.map(item => {
      const next = { id: map.get(item.id), name: item.name.trim(), category: item.category, type: item.type }
      return item.type === 'wallet' ? { ...next, target: Number(item.target) || 0, color: item.color } : { ...next, accountId: item.accountId, narration: item.narration.trim() }
    })
    const newRule = { ...rule, id: crypto.randomUUID(), name: rule.name.trim(), destinationId: map.get(rule.destinationId) ?? rule.destinationId, value: Number(rule.value), priority: Number(rule.priority), active: true }
    update(previous => ({ ...previous, salaryInfo: { employer: income.employer.trim(), amount: Number(income.amount), payday: Number(income.payday) },
      salaryAccount: fictionalAccounts.find(item => item.id === source) ?? previous.salaryAccount,
      setupComplete: true, destinations: [...previous.destinations, ...destinations], rules: includeRule ? [...previous.rules, newRule] : previous.rules }))
    close()
  }
  function advance(event) {
    event.preventDefault()
    const names = { 0: income.employer, 2: wallet.name, 3: beneficiary.name, 4: rule.name }
    if (step in names && !names[step].trim()) return setError('Enter a name to continue.')
    if ([2, 3].includes(step)) {
      const item = step === 2 ? wallet : beneficiary
      const type = step === 2 ? 'wallet' : 'beneficiary'
      if (state.destinations.some(existing => existing.type === type && existing.name.toLowerCase() === item.name.trim().toLowerCase())) return setError('That destination name already exists.')
    }
    if (step === 2 && new FormData(event.currentTarget).has('noTarget')) setWallet(previous => ({ ...previous, target: '' }))
    if (step === steps.length - 1) finish(true)
    else go(step + 1)
  }
  const category = (record, setter) => <label>Select Category<select required {...field(record, setter, 'category')}><option value="">Select category</option>{categories.map(value => <option key={value}>{value}</option>)}</select></label>
  const accounts = <><option value="">Select a fictional account</option>{fictionalAccounts.map(option => <option key={option.id} value={option.id}>{option.name} · {mask(option.lastFour)}</option>)}</>
  return <Dialog title="Configure your Salary Partitions" className="setup-dialog" onClose={close}>
    <p className="muted">Setup Checklist · Changes apply to the PaySplit demo.</p>
    <ol className="setup-steps" aria-label="Setup progress">{progressLabels.map(([label, description, index]) => {
      const Icon = steps[index][2]
      const current = index === (step === 1 ? 0 : step)
      const complete = index < step && !current
      return <li key={label} className={complete ? 'complete' : ''} aria-current={current ? 'step' : undefined}><span>{complete ? <Check size={16}/> : <Icon size={18}/>}</span>{label}<small>{description}</small></li>
    })}</ol>
    <form onSubmit={advance}>
      <h3>{steps[step][1]}</h3>
      {step === 0 && <><label>Employer<input maxLength="60" required {...field(income, setIncome, 'employer')}/></label><div className="form-grid two"><label>Monthly Salary Amount<input required type="number" min="1" max="1000000000" step=".01" {...field(income, setIncome, 'amount')}/></label><label>Expected Payday Day of Month<input required type="number" min="1" max="31" {...field(income, setIncome, 'payday')}/></label></div></>}
      {step === 1 && <><label>Fictional Salary Account<select value={source} required onChange={event => setSource(event.target.value)}>{accounts}</select></label><p className="muted">Choose a sample account to simulate linking.</p></>}
      {step === 2 && <div className="form-grid two"><label>Wallet Name<input maxLength="45" required {...field(wallet, setWallet, 'name')}/></label>{category(wallet, setWallet)}<WalletTargetFields targetProps={field(wallet, setWallet, 'target')} colorProps={field(wallet, setWallet, 'color')}/></div>}
      {step === 3 && <div className="form-grid two"><label className="full-form-row">Fictional Bank Account<select required {...field(beneficiary, setBeneficiary, 'accountId')}>{accounts}</select></label><label>Recipient Name<input maxLength="45" required {...field(beneficiary, setBeneficiary, 'name')}/></label>{category(beneficiary, setBeneficiary)}<label className="full-form-row">Payment Narration / Reference Note (optional)<input maxLength={80} {...field(beneficiary, setBeneficiary, 'narration')}/></label></div>}
      {step === 4 && (options.length ? <><div className="form-grid two"><label>Rule Name<input maxLength="45" required {...field(rule, setRule, 'name')}/></label><label>Priority<input type="number" min="1" max="999" required {...field(rule, setRule, 'priority')}/></label></div>
        <RuleAllocationFields destinations={options} draft={rule} setDraft={setRule} salary={Number(income.amount)}/>
        <p className="muted">Salary estimate {money(Number(income.amount))}</p></> : <p>Add a wallet or beneficiary to configure a rule.</p>)}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="actions form-actions setup-actions">
        {step ? <button type="button" onClick={() => go(step - 1)}>Go Back</button> : <button type="button" onClick={() => go(1)}>Skip</button>}
        {step > 0 && <button type="button" className="setup-skip link-button" onClick={() => {
          if (step === 2) setWallet(emptyDestination)
          if (step === 3) setBeneficiary(emptyDestination)
          if (step === 4) finish(false)
          else go(step + 1)
        }}>{step === 4 ? 'Finish Without a Rule' : 'Skip Step'}</button>}
        {(step !== 4 || options.length > 0) && <button className="primary">{step === 4 ? 'Complete Setup & View Dashboard' : 'Next'}</button>}
      </div>
    </form>
  </Dialog>
}
