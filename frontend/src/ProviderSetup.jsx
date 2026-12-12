import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Landmark, ShieldCheck } from 'lucide-react'
import { ApiCollectionStatus } from './Destinations.jsx'
import { Dialog, PageTitle, Status } from './shared.jsx'
import { useApiCollection } from './useApiWallets.js'
import { demoModeEnabled, providerApi } from './walletApi.js'
import { useVerification } from './VerificationState.jsx'

let scriptReady
function loadDojah() {
  if (window.Connect) return Promise.resolve(window.Connect)
  if (!scriptReady) {
    scriptReady = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'https://widget.dojah.io/widget.js'
      const fail = () => {
        clearTimeout(timeout)
        script.remove()
        reject(new Error('Could not load the Dojah sandbox. Try again.'))
      }
      const timeout = setTimeout(fail, 15_000)
      script.onload = () => {
        clearTimeout(timeout)
        if (window.Connect) resolve(window.Connect)
        else fail()
      }
      script.onerror = fail
      document.head.append(script)
    }).catch(error => {
      scriptReady = undefined
      throw error
    })
  }
  return scriptReady
}

const identityMessages = {
  pending: 'Your verification is still pending. Check status for an update.',
  expired: 'This attempt expired. Start a new verification.',
  rejected: 'Dojah did not confirm all required checks. You can try again.',
  verified: 'Dojah confirmed Nigerian identity and liveness. You can set up your test salary account.'
}

export function VerificationScreen({ demo = false, children }) {
  return <div className="page verification-page"><PageTitle title="Profile Verification"/>
    <p className="crumb"><Link to="/dashboard">Dashboard</Link> / Profile Verification</p>
    <section className="panel identity-panel">
      <div className="identity-illustration"><ShieldCheck size={56} aria-hidden="true"/></div>
      <div className="identity-content"><h2>Verify your identity</h2>
        <p className="muted">{demo ? 'This demo simulates one identity and liveness check using fictional data.' : 'The Dojah sandbox modal guides you through BVN or NIN verification and a liveness check in one session. Use sandbox test data in the modal.'}</p>
        {children}
      </div>
    </section>
  </div>
}

export function ApiVerification() {
  const remote = useVerification()
  const [widget, setWidget] = useState(null)
  const [outcome, setOutcome] = useState(null)
  const launch = useRef(null)
  const state = remote.items
  const retry = remote.retry
  const confirming = remote.polling || (outcome?.checking && remote.loading)
  const canRetryWhileChecking = outcome?.kind === 'closed' || outcome?.kind === 'error'

  useEffect(() => () => { launch.current = null }, [])

  useEffect(() => {
    if (!retry) return
    function refreshOnReturn(event) {
      if (event.type === 'pageshow' ? event.persisted : document.visibilityState === 'visible') retry()
    }
    window.addEventListener('pageshow', refreshOnReturn)
    document.addEventListener('visibilitychange', refreshOnReturn)
    return () => {
      window.removeEventListener('pageshow', refreshOnReturn)
      document.removeEventListener('visibilitychange', refreshOnReturn)
    }
  }, [retry])
  async function start() {
    if (launch.current) return
    const attemptLaunch = {}
    launch.current = attemptLaunch
    setOutcome(null)
    setWidget('opening')
    try {
      const attempt = await providerApi.startIdentity()
      if (launch.current !== attemptLaunch) return
      const Connect = await loadDojah()
      if (launch.current !== attemptLaunch) return
      const finished = (kind, detail) => {
        if (launch.current !== attemptLaunch) return
        launch.current = null
        setWidget(null)
        setOutcome({ kind, detail, checking: true })
        retry?.()
      }
      const connection = new Connect({
        type: 'custom',
        embed: false,
        app_id: attempt.app_id,
        p_key: attempt.public_key,
        config: { widget_id: attempt.widget_id },
        reference_id: attempt.reference_id,
        onSuccess: () => finished('submitted'),
        onClose: () => finished('closed'),
        onError: () => finished('error', 'Dojah could not complete this attempt. You can try again.')
      })
      connection.setup()
      if (launch.current !== attemptLaunch) return
      setWidget('open')
      connection.open()
    } catch (cause) {
      if (launch.current !== attemptLaunch) return
      launch.current = null
      setWidget(null)
      setOutcome({ kind: 'error', detail: cause.message })
      if (cause.status === 409) retry?.()
    }
  }
  return <VerificationScreen>
    {state?.financially_eligible ? <><p role="status"><Status>Verified</Status> {identityMessages.verified}</p><div className="actions"><Link className="button primary" to="/setup">Continue to Salary Setup</Link></div></> : <>
      {confirming ? <p role="status">Confirming your verification…</p> : state ?
        identityMessages[state.status] && <p role="status">{identityMessages[state.status]}</p> : <ApiCollectionStatus result={remote} label="verification status"/>}
      {outcome?.kind === 'closed' && (!state || state.status === 'pending') && <p className="muted">The Dojah window closed. If you didn’t finish, you can reopen verification.</p>}
      {outcome?.detail && <p className="error" role="alert">{outcome.detail}</p>}
      {(state || widget || (confirming && canRetryWhileChecking)) && <div className="actions">
        {(!confirming || canRetryWhileChecking || widget) && <button className="primary" disabled={Boolean(widget)} onClick={start}>{widget === 'opening' ? 'Opening Dojah…' : widget ? 'Dojah verification open…' : 'Start verification'}</button>}
        {state?.status === 'pending' && !confirming && <button type="button" disabled={Boolean(widget)} onClick={retry}>Check status</button>}
      </div>}
    </>}
  </VerificationScreen>
}

function DemoSalarySetup({ onReady }) {
  const navigate = useNavigate()
  const balance = useApiCollection(true, providerApi.salaryBalance)
  const account = useApiCollection(true, providerApi.salaryAccount)
  const details = account.items?.account
  return <Dialog title="Salary Account Setup" className="setup-dialog" onClose={() => navigate('/dashboard')}>
    <p className="actions"><Landmark size={20}/> Local test salary account</p>
    <dl aria-label="Test salary account">
      <div className="between"><dt>Salary Account Balance</dt><dd>{balance.items ? (balance.items.balance_kobo / 100).toLocaleString('en-NG', { style: 'currency', currency: 'NGN' }) : '—'}</dd></div>
      {details && <><div className="between"><dt>Bank</dt><dd>{details.bank_name}</dd></div><div className="between"><dt>Account Name</dt><dd>{details.account_name}</dd></div><div className="between"><dt>Account Number</dt><dd>{details.account_number}</dd></div></>}
    </dl>
    <p className="muted">Set your expected salary amount and payday under <Link to="/settings/account">Account Details</Link>. These are planning preferences only and never credit salary.</p>
    <div className="actions"><Link className="button primary" to="/rules">Manage Split Rules</Link><Link className="button" to="/settings/account">Salary Preferences</Link></div>
  </Dialog>
}

export function ApiSalarySetup({ onReady }) {
  return demoModeEnabled ? <DemoSalarySetup onReady={onReady}/> : <ProviderSalarySetup onReady={onReady}/>
}

function ProviderSalarySetup({ onReady }) {
  const navigate = useNavigate()
  const verification = useVerification()
  const remote = useApiCollection(true, providerApi.salaryAccount)
  const [ordering, setOrdering] = useState(false)
  const [error, setError] = useState('')
  const status = remote.items
  async function provision(event) {
    event.preventDefault()
    if (ordering) return
    const data = new FormData(event.currentTarget)
    setError('')
    setOrdering(true)
    try {
      await providerApi.provisionSalaryAccount({
        first_name: data.get('firstName'), last_name: data.get('lastName'), phone: data.get('phone')
      })
      remote.retry()
      onReady?.()
    } catch (cause) {
      setError([502, 503].includes(cause.status) ? 'The payment sandbox is unavailable. Your verification is still complete. You can create wallets and split rules while you wait, then try account setup again.' : cause.message)
      remote.retry()
    } finally {
      setOrdering(false)
    }
  }
  const provider = status?.provider === 'hepaid' ? 'HePaid' : status ? 'Paystack' : 'Payment provider'
  return <Dialog title="Salary Account Setup" className="setup-dialog" onClose={() => navigate('/dashboard')}>
    <p className="actions"><Landmark size={20}/> {provider} test environment</p>
    <p className="muted">{status?.provider === 'hepaid' && status.account ? 'Test deposits depend on the availability of the Monnify simulator. Salary credits require provider confirmation.' : 'Use test data only. Salary credits require provider confirmation.'}</p>
    {!status ? <ApiCollectionStatus result={remote} label="salary account status"/> :
      !verification.items ? <ApiCollectionStatus result={verification} label="verification status"/> :
      !verification.items.financially_eligible ? <><p>Verify your identity in Dojah to continue.</p><Link className="button primary" to="/verification">Verify identity</Link></> :
      status.account ? <><Status>Ready</Status><dl aria-label={provider + ' test account'}>
        <div className="between"><dt>Bank</dt><dd>{status.account.bank_name}</dd></div>
        <div className="between"><dt>Account Name</dt><dd>{status.account.account_name}</dd></div>
        <div className="between"><dt>Account Number</dt><dd>{status.account.account_number}</dd></div>
        <div className="between"><dt>Currency</dt><dd>{status.account.currency}</dd></div>
      </dl><Link className="button primary" to="/rules">Manage Split Rules</Link></> :
      <form onSubmit={provision}>
        {status.status === 'failed' && <p role="status">The last provisioning attempt failed. You can retry.</p>}
        <div className="form-grid two"><label>First Name<input name="firstName" required maxLength={60} autoComplete="given-name"/></label>
          <label>Last Name<input name="lastName" required maxLength={60} autoComplete="family-name"/></label></div>
        <label>Test Phone Number<input type="tel" name="phone" required pattern="[+]234[0-9]{10}" placeholder="+234 followed by 10 digits"/></label>
        <button className="primary" disabled={ordering}>{ordering ? 'Requesting Test Account…' : 'Provision Test Account'}</button>
      </form>}
    {error && <p className="error" role="alert">{error}</p>}
  </Dialog>
}
