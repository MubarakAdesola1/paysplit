import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Fingerprint, Landmark } from 'lucide-react'
import { ApiCollectionStatus } from './Destinations.jsx'
import { Dialog, PageTitle, Status } from './shared.jsx'
import { useApiCollection } from './useApiWallets.js'
import { providerApi } from './walletApi.js'
import { useVerification } from './VerificationState.jsx'

let scriptReady
function loadDojah() {
  if (window.Connect) return Promise.resolve(window.Connect)
  if (!scriptReady) {
    scriptReady = new Promise((resolve, reject) => {
      const script = document.createElement('script')
      script.src = 'https://widget.dojah.io/widget.js'
      const fail = () => {
        script.remove()
        reject(new Error('Could not load the Dojah sandbox. Try again.'))
      }
      script.onload = () => window.Connect ? resolve(window.Connect) : fail()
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
  not_started: 'Start a Nigerian identity and liveness check.',
  pending: 'Your verification is still pending. Check status to try again.',
  expired: 'This attempt expired. Start a new verification.',
  rejected: 'Dojah did not confirm all required checks. You can try again.',
  verified: 'Dojah confirmed Nigerian identity and liveness. You can set up your test salary account.'
}

export function ApiVerification() {
  const remote = useVerification()
  const [launching, setLaunching] = useState(false)
  const [error, setError] = useState('')
  const state = remote.items
  const retry = remote.retry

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
    setError('')
    setLaunching(true)
    try {
      const attempt = await providerApi.startIdentity()
      const Connect = await loadDojah()
      const refresh = () => {
        setLaunching(false)
        remote.retry()
      }
      const widget = new Connect({
        type: 'custom',
        embed: false,
        app_id: attempt.app_id,
        p_key: attempt.public_key,
        config: { widget_id: attempt.widget_id },
        reference_id: attempt.reference_id,
        onSuccess: refresh,
        onClose: refresh,
        onError: () => { setError('The Dojah widget reported an error. Check the status or try again.'); refresh() }
      })
      widget.setup()
      widget.open()
    } catch (cause) {
      setError(cause.message)
      setLaunching(false)
      if (cause.status === 409) remote.retry()
    }
  }
  return <div className="page verification-page"><PageTitle title="Profile Verification"/>
    <div className="panel verification">
      <aside className="verification-steps"><Fingerprint size={42}/><ol><li><span>1</span>Nigerian Identity</li><li><span>2</span>Liveness Check</li></ol></aside>
      <section className="form-panel verification-form"><h2>Dojah Sandbox Verification</h2>
        <p className="muted">Use Dojah’s sandbox test data. Enter identity details and complete liveness only in the Dojah widget.</p>
        {state ? <><p role="status">{state.financially_eligible ? <><Status>Verified</Status> {identityMessages.verified}</> :
          remote.polling ? 'Confirming your verification…' : identityMessages[state.status]}</p>
          <div className="actions">
            {state.financially_eligible ? <Link className="button primary" to="/setup">Continue to Salary Setup</Link> :
              <><button className="primary" disabled={launching} onClick={start}>{launching ? 'Dojah verification open…' : state.status === 'pending' ? 'Open Dojah Verification' : 'Start Verification'}</button>
              {!remote.polling && <button type="button" disabled={launching} onClick={retry}>Check status</button>}</>}
          </div>
        </> : <ApiCollectionStatus result={remote} label="verification status"/>}
        {error && !state?.financially_eligible && <p className="error" role="alert">{error}</p>}
      </section>
    </div>
  </div>
}

export function ApiSalarySetup({ onReady }) {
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
      setError(cause.message)
      remote.retry()
    } finally {
      setOrdering(false)
    }
  }
  return <Dialog title="Salary Account Setup" className="setup-dialog" onClose={() => navigate('/dashboard')}>
    <p className="actions"><Landmark size={20}/> {status?.provider === 'hepaid' ? 'HePaid' : status ? 'Paystack' : 'Payment provider'} test environment</p>
    <p className="muted">{status?.provider === 'hepaid' ? 'Use the Monnify Bank Simulator for a test deposit.' :
      status ? 'Use the Paystack demo bank to send a test deposit to this account.' : 'Salary credits require provider confirmation.'}</p>
    {!status ? <ApiCollectionStatus result={remote} label="salary account status"/> :
      !verification.items ? <ApiCollectionStatus result={verification} label="verification status"/> :
      !verification.items.financially_eligible ? <><p>Complete Nigerian identity and liveness verification to set up an account.</p><Link className="button primary" to="/verification">Complete Verification</Link></> :
      status.account ? <><Status>Ready</Status><dl aria-label="Paystack test account">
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
