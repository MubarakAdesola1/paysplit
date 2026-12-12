import { salaryPreferenceApi, targetKobo, walletApiMode, walletAuth } from './walletApi.js'
import { ApiVerification, VerificationScreen } from './ProviderSetup.jsx'
import { useVerification, verificationLabel } from './VerificationState.jsx'
import { useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Bell, ChevronRight, CircleUserRound, Copy, Fingerprint, KeyRound, Laptop, LogOut, ShieldCheck, Trash2, Wallet } from 'lucide-react'
import { account, mask, money, salaryInfo, walletBalance } from './demo.js'
import { Dialog, Next, PageTitle, Status, useCustomerSession, useDemo } from './shared.jsx'
import { DestinationIcon } from './Dashboard.jsx'
import { ApiCollectionStatus } from './Destinations.jsx'
import { useApiCollection, useApiWallets } from './useApiWallets.js'

export function Verification() {
  return walletApiMode ? <ApiVerification/> : <DemoVerification/>
}

function DemoVerification() {
  const { state, update } = useDemo()
  return <VerificationScreen demo>
    {state.profile.verified ? <><p role="status"><Status>Verified</Status> Demo identity verification is complete.</p>
      <div className="actions"><Link className="button primary" to="/setup">Continue to Salary Setup</Link></div></> :
      <div className="actions"><button className="primary" onClick={() => update(previous => ({ ...previous, profile: { ...previous.profile, verified: true } }))}>Start verification</button></div>}
  </VerificationScreen>
}

function PaydaySettings() {
  const { state, update } = useDemo()
  const remote = useApiCollection(walletApiMode, salaryPreferenceApi.read)
  const savedDay = walletApiMode ? remote.items?.expected_payday : salaryInfo(state).payday
  const savedSalary = walletApiMode ? remote.items?.expected_salary_kobo : salaryInfo(state).amount * 100
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  async function save(event) {
    event.preventDefault()
    if (saving) return
    const fields = new FormData(event.currentTarget)
    const value = fields.get('salary')
    const dayValue = fields.get('payday')
    setMessage('')
    setError('')
    let amount
    try {
      amount = value === '' ? null : targetKobo(value)
    } catch (cause) {
      setError(cause.message)
      return
    }
    const day = dayValue === '' ? null : Number(dayValue)
    setSaving(true)
    try {
      if (walletApiMode) {
        await salaryPreferenceApi.save({ expected_salary_kobo: amount, expected_payday: day })
        remote.retry()
      } else {
        update(previous => ({
          ...previous,
          salaryInfo: { ...salaryInfo(previous), amount: (amount ?? 0) / 100, payday: day }
        }))
      }
      setMessage('Salary planning preferences saved. No payment was created and no split was run.')
    } catch (cause) {
      setError(cause.message)
    } finally {
      setSaving(false)
    }
  }

  return <>{walletApiMode && !remote.items ? <ApiCollectionStatus result={remote} label="salary preferences"/> :
    <form className="form-grid" onSubmit={save}>
      <label>Expected monthly salary amount (₦)<input key={'salary-' + (savedSalary ?? 'unset')} name="salary" type="number" min=".01" max="1000000000" step=".01" defaultValue={savedSalary === null || savedSalary === undefined ? '' : savedSalary / 100} disabled={saving}/><small className="muted">Optional planning estimate only. It never creates a deposit or sets the confirmed payment amount.</small></label>
      <label>Expected payday of month<input key={savedDay ?? 'unset'} name="payday" type="number" min="1" max="31" step="1" required={!walletApiMode} defaultValue={savedDay ?? ''} disabled={saving}/><small className="muted">For shorter months, the estimate uses the last day.</small></label>
      <p className="muted">A split needs a confirmed salary credit. Run Now only allocates funds that are already confirmed and unallocated.</p>
      <div className="actions"><button className="button" disabled={saving}>{saving ? 'Saving…' : 'Save salary preferences'}</button></div>
    </form>}
    {message && <p role="status">{message}</p>}{error && <p className="error" role="alert">{error}</p>}
  </>
}

export function Settings() {
  const verification = useVerification()
  const { state, update } = useDemo()
  const { user } = useCustomerSession()
  const remoteWallets = useApiWallets(walletApiMode)
  const navigate = useNavigate()
  const displayName = walletApiMode ? user?.user_metadata?.full_name || user?.email || 'Your profile' : state.profile.name
  const name = walletApiMode ? user?.user_metadata?.full_name ?? '' : state.profile.name
  const [saved, setSaved] = useState('')
  const [saveError, setSaveError] = useState('')
  const [saving, setSaving] = useState(false)
  const [signOutError, setSignOutError] = useState('')
  const [showDelete, setShowDelete] = useState(false)
  const [copied, setCopied] = useState(false)
  async function saveProfile(event) {
    event.preventDefault()
    setSaved('')
    setSaveError('')
    const data = new FormData(event.currentTarget)
    const first = data.get('first')?.trim()
    const last = data.get('last')?.trim()
    const fullName = [first, last].filter(Boolean).join(' ')
    if (!fullName) return setSaveError('Enter a display name.')
    if (!walletApiMode) {
      update(previous => ({ ...previous, profile: { ...previous.profile, name: fullName } }))
      setSaved('Demo profile updated.')
      return
    }
    setSaving(true)
    try {
      const { error } = await walletAuth.auth.updateUser({ data: { full_name: fullName, first_name: first, last_name: last } })
      if (error) throw error
      setSaved('Profile updated.')
    } catch (error) {
      setSaveError(error.message || 'Could not update your profile. Try again.')
    } finally {
      setSaving(false)
    }
  }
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
  const wallets = walletApiMode ? remoteWallets.items ?? [] : state.destinations.filter(item => item.type === 'wallet')
  const profileId = walletApiMode ? user?.id : 'USER0842196'
  const [firstName, ...lastNames] = name.split(' ')
  const menuLink = ([to, label, Icon]) => <Link to={to} key={to}><Icon size={20} aria-hidden="true"/><span>{label}</span><ChevronRight size={17} aria-hidden="true"/></Link>
  return <div className="page profile-page"><div className="profile-desktop-header"><PageTitle title="Profile & Settings"/><p className="crumb"><Link to="/dashboard">Dashboard</Link> / Profile &amp; Settings</p></div>
    <section className="profile-mobile" aria-label="Profile settings">
      <header><Link className="icon-button" to="/dashboard" aria-label="Back to Dashboard"><ArrowLeft size={18}/></Link><h1>Profile</h1></header>
      <div className="profile-mobile-card"><Link className="profile-mobile-person" to="/settings/personal"><CircleUserRound size={42}/><span><strong>{displayName}</strong><small>{user?.email || 'Demo customer'}</small></span><ChevronRight size={17}/></Link>
        <div className="actions profile-id"><span>Account ID</span><code>{walletApiMode ? profileId?.slice(0, 8).toUpperCase() : profileId}</code><button type="button" className="icon-button bare" aria-label="Copy account ID" disabled={!profileId} onClick={async () => {
          try { await navigator.clipboard.writeText(profileId); setCopied(true) } catch { setCopied(false) }
        }}><Copy size={16}/></button>{copied && <small role="status">Copied</small>}</div>
      </div>
      <h2>Main</h2><nav aria-label="Main profile settings" className="profile-mobile-card profile-mobile-menu">{[
        ['/settings/account', 'Account Details', Wallet], ['/settings/notifications', 'Notification Preference', Bell]
      ].map(menuLink)}</nav>
      <h2>Security</h2><nav aria-label="Security settings" className="profile-mobile-card profile-mobile-menu">{[
        ['/settings/password', 'Change Password', KeyRound], ['/settings/two-factor', '2 Factor Authentication', ShieldCheck], ['/settings/devices', 'Device Management', Laptop]
      ].map(menuLink)}<label><Fingerprint size={20} aria-hidden="true"/><span>Biometrics</span><input type="checkbox" role="switch" aria-label="Biometrics unavailable" disabled/></label></nav>
      <h2>Actions</h2><div className="profile-mobile-card profile-mobile-menu profile-mobile-actions"><button onClick={signOut}><LogOut size={20}/> Logout</button><button onClick={() => setShowDelete(true)}><Trash2 size={20}/> Delete Account</button></div>
      {signOutError && <p className="error" role="alert">{signOutError}</p>}
    </section>
    <div className="panel settings-grid">
      <aside><section className="settings-section pale"><div className="actions"><CircleUserRound size={36}/>
        <div><h2>{displayName}</h2><Status>{walletApiMode ? verificationLabel(verification) : state.profile.verified ? 'Verified' : 'Unverified'}</Status></div></div>
        {!walletApiMode && <p className="muted">Demo customer profile</p>}
        <Link className="button" to="/verification">{walletApiMode ? 'View Verification' : state.profile.verified ? 'View Demo Verification' : 'Complete Verification'}</Link></section>
        <section className="settings-section"><h2>Account Details</h2>{walletApiMode ? <Link className="button" to="/setup">View Test Salary Account</Link> : <><p className="muted">Salary Account Number</p><strong>{mask(demoAccount.lastFour)}</strong><p>{demoAccount.bank}</p></>}</section>
        <section className="settings-section"><h2>Wallets</h2>{walletApiMode && !remoteWallets.items ? <ApiCollectionStatus result={remoteWallets} label="wallets"/> : wallets.length ? wallets.slice(0, 3).map(item => <Link className={'wallet-row ' + item.category.toLowerCase()} to={'/destinations/' + item.id} key={item.id}><DestinationIcon category={item.category}/><span>{item.name}</span><strong>{money(walletApiMode ? item.balance : walletBalance(state, item.id))}</strong></Link>) : <p className="muted">No wallets yet. <Link to="/destinations">View Destinations</Link></p>}</section></aside>
      <div>
        <nav className="profile-menu" aria-label="Profile sections">{[
          ['/settings/account', 'Account Details', Wallet], ['/verification', 'Profile Verification', ShieldCheck],
          ['/settings/notifications', 'Notification Preference', Bell], ['/settings/password', 'Change Password', KeyRound],
          ['/settings/devices', 'Device Management', Laptop]
        ].map(([path, label, Icon]) => <Link to={path} key={path}><Icon size={18}/><span>{label}</span><ChevronRight size={17}/></Link>)}</nav>
        <form className="settings-section" onSubmit={saveProfile}>
          <h2>Personal Details</h2><div className="form-grid two"><label>First name<input name="first" required maxLength={35} defaultValue={firstName}/></label><label>Last name<input name="last" maxLength={35} defaultValue={lastNames.join(' ')}/></label>
          <label>Email address<input type={walletApiMode ? 'email' : 'text'} value={user?.email ?? 'Demo account'} readOnly/></label><label>Phone number<input type="tel" value={user?.phone || ''} placeholder="Unavailable" readOnly/></label></div>
          <button className="primary" disabled={saving}>{saving ? 'Saving…' : 'Save Profile'}</button>{saveError && <p className="error" role="alert">{saveError}</p>}{saved && <p role="status">{saved}</p>}
        </form>
        <section className="settings-section"><h2>Salary Income Source</h2><div className="detail-grid"><div><small className="muted">Employer</small><p>{walletApiMode ? 'Unavailable' : income.employer || '—'}</p></div><div><small className="muted">Monthly Salary Amount</small><p>{walletApiMode ? '—' : money(income.amount)}</p></div></div><PaydaySettings/><Link to="/setup">Configure Salary Partitions <Next/></Link></section>
        <section className="settings-section"><h2>Notifications</h2><label className="toggle between">In-app Split Notifications<input type="checkbox" role="switch" checked={state.profile.alerts} onChange={event => { const alerts = event.target.checked; update(previous => ({ ...previous, profile: { ...previous.profile, alerts } })) }}/></label></section>
        <section className="settings-section"><h2>Security</h2><div className="actions"><Link className="button" to="/settings/password">{walletApiMode ? 'Change Password' : 'Change Demo Password'}</Link><button onClick={signOut}>Sign Out</button></div>{signOutError && <p role="alert" className="error">{signOutError}</p>}</section>
      </div>
    </div>
    {showDelete && <Dialog title="Delete Account" onClose={() => setShowDelete(false)}><p>Account deletion is currently unavailable from PaySplit.</p><button onClick={() => setShowDelete(false)}>Cancel</button></Dialog>}
  </div>
}

const settingsTitles = { account: 'Account Details', personal: 'Personal Details', notifications: 'Notification Preference', password: 'Change Password', devices: 'Device Management', 'two-factor': '2 Factor Authentication' }
export function AccountSettings() {
  const { section } = useParams()
  const { state, update } = useDemo()
  const { user } = useCustomerSession()
  const verification = useVerification()
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const demoAccount = state.salaryAccount ?? account
  const devices = state.demoDevices ?? [{ id: 'current', name: 'This browser', current: true }, { id: 'sample', name: 'Demo Android device', current: false }]
  const [remove, setRemove] = useState(null)
  const title = settingsTitles[section]
  if (!title) return <div className="page"><PageTitle title="Setting unavailable"/><Link to="/settings">Back to Profile</Link></div>
  return <div className="page account-subpage"><PageTitle title={title}/><Link className="back" to="/settings"><ArrowLeft size={17}/> Profile &amp; Settings</Link>
    <section className="panel form-panel">
      {section === 'account' && <><h2>Salary Account</h2>{walletApiMode ? <Link className="button primary" to="/setup">View Test Salary Account</Link> : <><p className="muted">Fictional demo account</p><dl>{[['Account Holder', state.profile.name], ['Bank', demoAccount.bank], ['Account Number', mask(demoAccount.lastFour)]].map(([label, value]) => <div className="between" key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><Link className="button primary" to="/setup">Configure Salary Account</Link></>}</>}
      {section === 'account' && <PaydaySettings/>}
      {section === 'personal' && <><dl><div className="between"><dt>Name</dt><dd>{walletApiMode ? user?.user_metadata?.full_name ?? '—' : state.profile.name}</dd></div><div className="between"><dt>Email</dt><dd>{user?.email ?? 'Demo account'}</dd></div><div className="between"><dt>Verification</dt><dd><Status>{walletApiMode ? verificationLabel(verification) : state.profile.verified ? 'Verified' : 'Unverified'}</Status></dd></div></dl><Link className="button" to="/verification">Profile Verification</Link></>}
      {section === 'two-factor' && <p>Two-factor authentication setup is currently unavailable in PaySplit.</p>}
      {section === 'notifications' && <><h2>Notifications</h2>{(walletApiMode ? [['alerts', 'In-app notifications']] : [['alerts', 'Push notifications'], ['emailAlerts', 'Email alerts'], ['smsAlerts', 'SMS alerts']]).map(([key, label]) => <label className="toggle between" key={key}>{label}<input type="checkbox" role="switch" checked={state.profile[key] ?? false} onChange={event => { const checked = event.target.checked; update(previous => ({ ...previous, profile: { ...previous.profile, [key]: checked } })) }}/></label>)}<p className="muted">{walletApiMode ? 'This browser stores your in-app preference. Email and SMS delivery settings are unavailable.' : 'Preferences apply to the demo. No messages are sent.'}</p></>}
      {section === 'password' && <form onSubmit={async event => {
        event.preventDefault()
        const form = event.currentTarget
        const values = new FormData(form)
        setMessage('')
        if (values.get('new') !== values.get('confirm')) return setError('The passwords must match.')
        setError('')
        setSaving(true)
        try {
          if (walletApiMode) {
            const { error } = await walletAuth.auth.updateUser({ password: values.get('new'), current_password: values.get('current') })
            if (error) throw error
          }
          form.reset()
          setMessage(walletApiMode ? 'Password updated.' : 'Demo password change complete.')
        } catch (error) {
          setError(error.message || 'Could not update your password. Try again.')
        } finally {
          setSaving(false)
        }
      }}><h2>Change Password</h2>{!walletApiMode && <p className="muted">Use a throwaway password for this simulation.</p>}<label>Current password<input name="current" required type="password" autoComplete="current-password"/></label><label>New password<input name="new" required type="password" minLength="8" autoComplete="new-password"/></label><label>Confirm password<input name="confirm" required type="password" minLength="8" autoComplete="new-password"/></label>{error && <p className="error" role="alert">{error}</p>}{message && <p role="status">{message}</p>}<button className="primary" disabled={saving}>{saving ? 'Updating…' : walletApiMode ? 'Change Password' : 'Simulate Password Change'}</button></form>}
      {section === 'devices' && <><h2>Signed-in devices</h2><p className="muted">{walletApiMode ? 'You can sign out of this browser from your profile. A list of other sessions is unavailable.' : 'Manage simulated sessions for your demo account.'}</p>{(walletApiMode ? [{ id: 'current', name: 'This browser', current: true }] : devices).map(device => <div className="device-row between" key={device.id}><span className="actions"><Laptop size={20}/>{device.name}</span>{device.current ? <Status>Active</Status> : <button onClick={() => setRemove(device)}>Sign out</button>}</div>)}</>}
    </section>
    {remove && <Dialog title="Sign out demo device?" onClose={() => setRemove(null)}><p>{remove.name}</p><div className="actions form-actions"><button onClick={() => setRemove(null)}>Cancel</button><button className="primary" onClick={() => { update(previous => ({ ...previous, demoDevices: devices.filter(device => device.id !== remove.id) })); setRemove(null) }}>Sign out device</button></div></Dialog>}
  </div>
}
