import { walletApiMode, walletAuth } from './walletApi.js'
import { ApiVerification } from './ProviderSetup.jsx'
import { useVerification } from './VerificationState.jsx'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Bell, ChevronRight, CircleUserRound, Fingerprint, KeyRound, Laptop, ShieldCheck, Wallet } from 'lucide-react'
import { account, demoVerificationCode, mask, money, salaryInfo, walletBalance } from './demo.js'
import { Dialog, Next, PageTitle, Status, useDemo } from './shared.jsx'
import { DestinationIcon } from './Dashboard.jsx'

const verificationSteps = ['Profile Basics', 'Identity Verification', 'Biometric Liveness']
export function Verification() {
  return walletApiMode ? <ApiVerification/> : <DemoVerification/>
}

function DemoVerification() {
  const { state, update } = useDemo()
  const [step, setStep] = useState(0)
  const [region, setRegion] = useState('Nigeria')
  const [method, setMethod] = useState('Nigeria Identity')
  const [done, setDone] = useState(false)
  const [challenge, setChallenge] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  function advance(event) {
    event.preventDefault()
    if (step === 1 && method === 'Nigeria Identity') {
      if (!challenge) { setChallenge(true); return }
      if (new FormData(event.currentTarget).get('code') !== demoVerificationCode) {
        setError('Enter the sample verification code.')
        return
      }
    }
    setError('')
    if (step < 2) { setStep(step + 1); return }
    update(previous => ({ ...previous, profile: { ...previous.profile, verified: true } }))
    setDone(true)
  }
  function previous() {
    setError('')
    setNotice('')
    if (step === 1 && challenge) setChallenge(false)
    else { setStep(step - 1); setChallenge(false) }
  }
  return <div className="page"><PageTitle title="Complete KYC"/><p className="crumb"><Link to="/dashboard">Dashboard</Link> / Onboarding</p>
    <div className="panel verification">
      <aside className="verification-steps"><Fingerprint size={42}/><ol>{verificationSteps.map((label, index) => <li key={label} aria-current={index === step && !done ? 'step' : undefined}><span>{index < step || done ? '✓' : index + 1}</span>{label}</li>)}</ol><p>Use the provided demo identity to preview verification.</p></aside>
      <div><div className="between panel-heading">{step > 0 && !done ? <button className="link-button" onClick={previous}><ArrowLeft size={16}/> Previous</button> : <Link to="/settings">Profile &amp; Settings</Link>}<Link to="/dashboard">Skip step <Next/></Link></div>
        <form className="form-panel verification-form" onSubmit={advance}>
          <h2>{done ? 'Demo verification complete' : ['Profile Basics', (challenge ? 'Verify BVN' : 'Select Verification Region'), 'Biometric Liveness Verification'][step]}</h2>
          {done ? <><Status>Verified</Status><p>Simulated split runs are now available.</p><div className="actions"><Link className="button" to="/dashboard">Back to Dashboard</Link><Link className="button primary" to="/setup">Continue to Setup Checklist</Link></div></> :
            <><p className="muted">Simulated verification with fictional data.</p>
              {step === 0 && <><label>Country<select value={region} onChange={event => { setRegion(event.target.value); setMethod(event.target.value === 'Nigeria' ? 'Nigeria Identity' : 'International ID') }}><option>Nigeria</option><option>International</option></select></label><label>Sample Mobile Phone Number<input readOnly value="+234 ••• ••• 0184"/></label></>}
              {step === 1 && !challenge && <><fieldset><legend>Select identity verification method</legend><div className="actions">{['Nigeria Identity', 'International ID'].map(value => <label className="radio-card" key={value}><input type="radio" name="identity" value={value} checked={method === value} onChange={() => setMethod(value)}/>{value}</label>)}</div></fieldset><label>Sample Identity Reference<input value={method === 'Nigeria Identity' ? 'DEMO-NG-ID' : 'DEMO-PASSPORT'} readOnly/></label>{method === 'International ID' && <p className="muted">The demo passport sample is ready to submit.</p>}</>}
              {step === 1 && challenge && <><p>Sample code <strong>{demoVerificationCode}</strong></p><label>Verification code<input name="code" className="code-input" maxLength="6" required pattern="[0-9]{6}" inputMode="numeric"/></label><button className="link-button" type="button" onClick={() => setNotice('Demo code ready. Use ' + demoVerificationCode + '.')}>Resend demo code</button>{notice && <p role="status">{notice}</p>}</>}
              {step === 2 && <div className="biometric"><ShieldCheck size={70}/><span>Demo liveness sample</span><small>The demo uses a built-in sample.</small></div>}
              {error && <p className="error" role="alert">{error}</p>}
              <button className="primary">{['Continue', challenge ? 'Confirm Demo Code' : method === 'International ID' ? 'Submit Demo Passport' : 'Verify Demo Identity', 'Complete Demo Verification'][step]}</button>
              {state.profile.verified && <small className="muted">This demo profile is currently verified.</small>}
            </>}
        </form>
      </div>
    </div>
  </div>
}

export function Settings() {
  const verification = useVerification()
  const { state, update } = useDemo()
  const navigate = useNavigate()
  const [name, setName] = useState(state.profile.name)
  const [saved, setSaved] = useState('')
  const [signOutError, setSignOutError] = useState('')
  async function signOut() {
    setSignOutError('')
    if (walletAuth) {
      try {
        const { error } = await walletAuth.auth.signOut({ scope: 'local' })
        if (error) {
          setSignOutError(error.message)
          return
        }
      } catch {
        setSignOutError('Could not sign out of Supabase. Try again.')
        return
      }
    }
    update(previous => ({ ...previous, signedIn: false }))
    navigate('/signin', { replace: true })
  }

  const demoAccount = state.salaryAccount ?? account
  const income = salaryInfo(state)
  const wallets = state.destinations.filter(item => item.type === 'wallet')
  return <div className="page"><PageTitle title="Profile & Settings"/><p className="crumb"><Link to="/dashboard">Dashboard</Link> / Profile &amp; Settings</p>
    <div className="panel settings-grid">
      <aside><section className="settings-section pale"><div className="actions"><CircleUserRound size={36}/>
        {walletApiMode ? <div><h2>Profile Verification</h2>{verification.items && <Status>{verification.items.financially_eligible ? 'Verified' : 'Unverified'}</Status>}</div> :
          <div><h2>{state.profile.name}</h2><Status>{state.profile.verified ? 'Verified' : 'Unverified'}</Status></div>}</div>
        {!walletApiMode && <p className="muted">Demo customer profile</p>}
        <Link className="button" to="/verification">{walletApiMode ? 'View Verification' : state.profile.verified ? 'View Demo Verification' : 'Complete Verification'}</Link></section>
        <section className="settings-section"><h2>Account Details</h2>{walletApiMode ? <Link className="button" to="/setup">View Test Salary Account</Link> : <><p className="muted">Salary Account Number</p><strong>{mask(demoAccount.lastFour)}</strong><p>{demoAccount.bank}</p></>}</section>
        <section className="settings-section"><h2>Wallets</h2>{wallets.slice(0, 3).map(item => <Link className={'wallet-row ' + item.category.toLowerCase()} to={'/destinations/' + item.id} key={item.id}><DestinationIcon category={item.category}/><span>{item.name}</span><strong>{money(walletBalance(state, item.id))}</strong></Link>)}</section></aside>
      <div>
        <nav className="profile-menu" aria-label="Profile sections">{[
          ['/settings/account', 'Account Details', Wallet], ['/verification', 'Profile Verification', ShieldCheck],
          ['/settings/notifications', 'Notification Preference', Bell], ['/settings/password', 'Change Password', KeyRound],
          ['/settings/devices', 'Device Management', Laptop], ['/setup', 'Setup Checklist', Wallet]
        ].map(([path, label, Icon]) => <Link to={path} key={path}><Icon size={18}/><span>{label}</span><ChevronRight size={17}/></Link>)}</nav>
        <form className="settings-section" onSubmit={event => { event.preventDefault(); if (!name.trim()) return setSaved('Enter a fictional display name.'); update(previous => ({ ...previous, profile: { ...previous.profile, name: name.trim() } })); setSaved('Demo profile updated.') }}>
          <h2>Personal Details</h2><label>Display Name<input required maxLength={45} value={name} onChange={event => { setName(event.target.value); setSaved('') }}/></label>
          <button className="primary">Save Profile</button><p role="status">{saved}</p>
        </form>
        <section className="settings-section"><h2>Salary Income Source</h2><div className="detail-grid"><div><small className="muted">Employer</small><p>{income.employer || '—'}</p></div><div><small className="muted">Monthly Salary Amount</small><p>{money(income.amount)}</p></div><div><small className="muted">Expected Payday of Month</small><p>{income.payday}</p></div></div><Link to="/setup">Configure Salary Partitions <Next/></Link></section>
        <section className="settings-section"><h2>Notifications</h2><label className="toggle between">In-app Split Notifications<input type="checkbox" role="switch" checked={state.profile.alerts} onChange={event => { const alerts = event.target.checked; update(previous => ({ ...previous, profile: { ...previous.profile, alerts } })) }}/></label></section>
        <section className="settings-section"><h2>Security</h2><div className="actions"><Link className="button" to="/settings/password">Change Demo Password</Link><button onClick={signOut}>Sign Out</button></div>{signOutError && <p role="alert" className="error">{signOutError}</p>}</section>
      </div>
    </div>
  </div>
}

const settingsTitles = { account: 'Account Details', notifications: 'Notification Preference', password: 'Change Password', devices: 'Device Management' }
export function AccountSettings() {
  const { section } = useParams()
  const { state, update } = useDemo()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const demoAccount = state.salaryAccount ?? account
  const devices = state.demoDevices ?? [{ id: 'current', name: 'This browser', current: true }, { id: 'sample', name: 'Demo Android device', current: false }]
  const [remove, setRemove] = useState(null)
  const title = settingsTitles[section]
  if (!title) return <div className="page"><PageTitle title="Setting unavailable"/><Link to="/settings">Back to Profile</Link></div>
  return <div className="page account-subpage"><PageTitle title={title}/><Link className="back" to="/settings"><ArrowLeft size={17}/> Profile &amp; Settings</Link>
    <section className="panel form-panel">
      {section === 'account' && <><h2>Salary Account</h2>{walletApiMode ? <Link className="button primary" to="/setup">View Test Salary Account</Link> : <><p className="muted">Fictional demo account</p><dl>{[['Account Holder', state.profile.name], ['Bank', demoAccount.bank], ['Account Number', mask(demoAccount.lastFour)]].map(([label, value]) => <div className="between" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><Link className="button primary" to="/setup">Configure Salary Account</Link></>}</>}
      {section === 'notifications' && <><h2>Notifications</h2>{[['alerts', 'Push notifications'], ['emailAlerts', 'Email alerts'], ['smsAlerts', 'SMS alerts']].map(([key, label]) => <label className="toggle between" key={key}>{label}<input type="checkbox" role="switch" checked={state.profile[key] ?? false} onChange={event => { const checked = event.target.checked; update(previous => ({ ...previous, profile: { ...previous.profile, [key]: checked } })) }}/></label>)}<p className="muted">Preferences apply to the demo. No messages are sent.</p></>}
      {section === 'password' && <form onSubmit={event => {
        event.preventDefault()
        const values = new FormData(event.currentTarget)
        setMessage('')
        if (values.get('new') !== values.get('confirm')) return setError('The two demo passwords must match.')
        event.currentTarget.reset()
        setError('')
        setMessage('Demo password change complete.')
      }}><h2>Change Password</h2><p className="muted">Use a throwaway password for this simulation.</p><label>Current demo password<input name="current" required type="password" minLength="8" autoComplete="current-password"/></label><label>New demo password<input name="new" required type="password" minLength="8" autoComplete="new-password"/></label><label>Confirm demo password<input name="confirm" required type="password" minLength="8" autoComplete="new-password"/></label>{error && <p className="error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}<button className="primary">Simulate Password Change</button></form>}
      {section === 'devices' && <><h2>Signed-in devices</h2><p className="muted">Manage simulated sessions for your demo account.</p>{devices.map(device => <div className="device-row between" key={device.id}><span className="actions"><Laptop size={20}/>{device.name}</span>{device.current ? <Status>Active</Status> : <button onClick={() => setRemove(device)}>Sign out</button>}</div>)}</>}
    </section>
    {remove && <Dialog title="Sign out demo device?" onClose={() => setRemove(null)}><p>{remove.name}</p><div className="actions form-actions"><button onClick={() => setRemove(null)}>Cancel</button><button className="primary" onClick={() => { update(previous => ({ ...previous, demoDevices: devices.filter(device => device.id !== remove.id) })); setRemove(null) }}>Sign out device</button></div></Dialog>}
  </div>
}
