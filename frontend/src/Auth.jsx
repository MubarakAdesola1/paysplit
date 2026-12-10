import { useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, Check, Eye, EyeOff, Fingerprint, LockKeyhole } from 'lucide-react'
import { Brand, Dialog, useDemo } from './shared.jsx'
import { walletApiMode, walletAuth, walletConfigurationError } from './walletApi.js'
import { demoSignup, demoVerificationCode, switchToCustom, switchToSample } from './demo.js'

function LandingBackdrop({ inert }) {
  return <div className="landing" inert={inert || undefined}>
    <header className="landing-header"><Brand to="/landing"/><nav aria-label="About PaySplit"><a href="#about">About PaySplit</a><a href="#blog">Blog</a><a href="#contact">Contact</a></nav><div className="actions"><Link to="/signin">Login <ArrowRight size={16}/></Link><Link className="button primary" to="/signup">Get Started <ArrowRight size={16}/></Link></div></header>
    <main className="landing-main"><div className="landing-copy"><h1>We automate salary partitions that ignite financial clarity.</h1><div className="actions"><a className="button store-link" href="#mobile">App Store</a><a className="button store-link" href="#mobile">Google Play</a></div></div>
      <div className="landing-device" aria-hidden="true"><div className="landing-device-screen"><div className="landing-device-nav"><span className="brand-mark"/> Paysplit</div><div className="landing-device-hero">Good Afternoon, Paul!</div><div className="landing-device-figures"><span>Salary Account Balance<strong>₦600,000</strong></span><span>Split Allocation<strong>₦410,000</strong></span><span>Salary Remaining<strong>₦190,000</strong></span></div><div className="landing-device-bars">{[48, 68, 39, 90, 62, 100, 75].map(height => <i key={height} style={{ height: height + '%' }}/>)}</div></div></div>
    </main>
    <footer className="landing-footer"><section id="about"><h2>About PaySplit</h2><p>Set aside parts of your salary for wallets and beneficiaries.</p></section><section id="blog"><h2>Blog</h2><p>Read about your allocations in the <Link to="/analytics">analytics demo</Link>.</p></section><section id="contact"><h2>Contact</h2><p>Open <Link to="/settings">Profile &amp; Settings</Link> for account options.</p></section><section id="mobile"><h2>Mobile access</h2><p>Try PaySplit in your mobile browser.</p><Link to="/signin">Log in to the web demo</Link></section></footer>
  </div>
}
export function Landing() { return <LandingBackdrop/> }

const copy = {
  signin: ['Welcome back!', 'Enter your details, to log in to your account'],
  signup: ['Create an account', 'Enter your email to create account'],
  forgot: ['Forgot password?', 'Enter your email to start the demo reset.'],
  reset: ['Reset password', 'Choose a new throwaway password for this demo.'],
  verify: ['Please check your email', 'Enter the sample verification code to continue.'],
  admin: ['Admin Login', 'Sign in to the PaySplit demo admin workspace.']
}

export function Auth({ stage = 'signin' }) {
  const { state, update } = useDemo()
  const navigate = useNavigate()
  const { state: routeState, search } = useLocation()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [visible, setVisible] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const draft = routeState?.draft
  const purpose = routeState?.purpose
  const [title, subtitle] = copy[stage]
  const admin = stage === 'admin'
  const walletSignIn = stage === 'signin' && walletApiMode
  const adminRecovery = new URLSearchParams(search).get('admin') === '1' || !!routeState?.adminRecovery
  const loginPath = adminRecovery ? '/admin/signin' : '/signin'
  const hasCustom = state.customerKind !== 'custom' && !!state.customCustomer
  function openSample() {
    update(switchToSample)
    navigate('/', { replace: true })
  }
  async function submit(event) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    if (walletSignIn) {
      if (!walletAuth || signingIn) return
      setError('')
      setSigningIn(true)
      try {
        const { data, error } = await walletAuth.auth.signInWithPassword({
          email: fields.get('contact').trim(),
          password: fields.get('password')
        })
        if (error || !data.session) {
          setError(error?.message ?? 'Supabase did not return a signed-in session.')
          return
        }
        update(previous => ({ ...previous, signedIn: true }))
        navigate('/destinations', { replace: true })
      } catch {
        setError('Could not reach Supabase Auth. Try again.')
      } finally {
        setSigningIn(false)
      }
      return
    }
    switch (stage) {
      case 'signup': {
        const firstName = fields.get('firstName').trim()
        const lastName = fields.get('lastName').trim()
        if (!firstName || !lastName) return setError('Enter a fictional first and last name.')
        navigate('/verify-email', { state: { draft: { name: firstName + ' ' + lastName }, purpose: 'signup' } })
        break
      }
      case 'forgot':
        navigate('/verify-email', { state: { purpose: 'reset', adminRecovery } })
        break
      case 'verify':
        if (fields.get('code') !== demoVerificationCode) return setError('Enter the six-digit demo code shown above.')
        if (purpose === 'reset') navigate('/reset-password', { state: { verifiedReset: true, adminRecovery }, replace: true })
        else {
          update(previous => demoSignup(previous, draft.name))
          navigate('/welcome', { replace: true })
        }
        break
      case 'reset':
        if (fields.get('password') !== fields.get('confirm')) return setError('The two demo passwords must match.')
        navigate(loginPath, { replace: true, state: { notice: 'Demo password reset complete.' } })
        break
      case 'admin':
        update(previous => ({ ...previous, adminSignedIn: true, rememberAdmin: fields.has('remember') }))
        navigate('/admin', { replace: true })
        break
      default:
        update(previous => ({ ...previous, signedIn: true }))
        navigate('/', { replace: true })
    }
  }

  if (stage === 'verify' && !(purpose === 'reset' || (purpose === 'signup' && draft?.name))) return <Navigate to="/signup" replace/>
  if (stage === 'reset' && !routeState?.verifiedReset) return <Navigate to="/forgot-password" replace/>
  return <>
    {!admin && <LandingBackdrop inert/>}
    {admin && <div className="admin-login-background"><Brand to="/landing"/><div><LockKeyhole size={63}/><p>PaySplit Admin</p></div></div>}
    <Dialog title={title} onClose={() => navigate(admin ? '/landing' : stage === 'verify' ? (purpose === 'reset' ? '/forgot-password' + (adminRecovery ? '?admin=1' : '') : '/signup') : '/landing')} className={'auth-overlay' + (admin ? ' admin-auth-overlay' : '')} hideHeading>
      <div className="auth-content">
        {stage === 'signin' && !walletSignIn && <p className="mobile-signup">Don’t have an account? <Link to="/signup">Sign Up</Link></p>}
        <div className="auth-heading">{!admin && <span className="brand-mark auth-mark" aria-hidden="true"/>}<h1>{walletSignIn ? 'Sign in to PaySplit' : title}</h1><p>{walletSignIn ? 'Use your confirmed Supabase account to access PaySplit.' : subtitle}</p></div>
        <form onSubmit={submit}>
          {stage === 'signup' && <div className="form-grid two"><label>First Name<input name="firstName" maxLength="35" required placeholder="Enter first name"/></label><label>Last Name<input name="lastName" maxLength="35" required placeholder="Enter last name"/></label></div>}
          {['signin', 'admin', 'signup', 'forgot'].includes(stage) && <label>{stage === 'signup' ? 'Email or phone number' : 'Email'}<input name="contact" type={stage === 'signup' ? 'text' : 'email'} required maxLength="100" placeholder={stage === 'signup' ? 'Enter your email/phone number' : 'Enter your email'} autoComplete="off"/></label>}
          {['signin', 'admin', 'reset'].includes(stage) && <label>{stage === 'reset' ? 'New password' : 'Password'}<span className="password-field"><input aria-label={stage === 'reset' ? 'New password' : 'Password'} name="password" type={visible ? 'text' : 'password'} minLength={walletSignIn ? undefined : 8} required autoComplete={stage === 'reset' ? 'new-password' : 'current-password'}/><button type="button" className="icon-button bare" onClick={() => setVisible(!visible)} aria-label={visible ? 'Hide password' : 'Show password'}>{visible ? <EyeOff size={19}/> : <Eye size={19}/>}</button></span></label>}
          {stage === 'reset' && <label>Confirm password<input name="confirm" type="password" minLength="8" required autoComplete="new-password"/></label>}
          {admin && <div className="between admin-login-options"><label className="inline-check"><input name="remember" type="checkbox" defaultChecked/> Remember this demo sign-in</label><Link to="/forgot-password?admin=1">Forgot password</Link></div>}
          {stage === 'signin' && !walletSignIn && <Link className="forgot-link" to="/forgot-password">Forgot password</Link>}
          {stage === 'verify' && <><p className="demo-code">Demo code <strong>{demoVerificationCode}</strong></p><label className="code-label"><span className="sr-only">Verification code</span><input name="code" className="code-input" maxLength="6" pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code" required/></label><p className="resend-code">Didn’t get a code? <button type="button" className="link-button" onClick={() => setNotice('Demo code ready. Use ' + demoVerificationCode + '.')}>Click to resend</button>.</p></>}
          {(error || (walletSignIn && walletConfigurationError)) && <p className="error" role="alert">{error || walletConfigurationError}</p>}
          {(notice || routeState?.notice) && <p className="auth-notice" role="status">{notice || routeState.notice}</p>}
          <div className="auth-footer"><button className="primary" disabled={signingIn || (walletSignIn && !walletAuth)}>{signingIn ? 'Signing in…' : ({ signup: 'Confirm', verify: 'Verify email', forgot: 'Send reset code', reset: 'Reset password' })[stage] ?? 'Login'}</button>
            {stage === 'signup' && <p>Already have an account? <Link to="/signin">Sign in</Link></p>}
            {stage === 'signin' && !walletSignIn && <p className="desktop-signup">Don’t have an account? <Link to="/signup">Sign Up</Link></p>}
            {(stage === 'forgot' || stage === 'reset') && <p><Link to={loginPath}>Back to login</Link></p>}
            {stage !== 'verify' && !walletSignIn && <p className="auth-disclaimer">Demo only. Use fictional details.</p>}
          </div>
        </form>
        {stage === 'signin' && !walletSignIn && <div className="sample-access">
          <button type="button" className="icon-button demo-biometric" onClick={openSample} aria-label="Open sample account with simulated biometric sign-in"><Fingerprint size={24}/></button>
          <p>Switch account? <button type="button" className="link-button" onClick={hasCustom ? () => { update(switchToCustom); navigate('/', { replace: true }) } : openSample}>{hasCustom ? 'Open created demo account' : 'Open sample account'}</button></p>
        </div>}
      </div>
    </Dialog>
  </>
}

export function Welcome() {
  const { state } = useDemo()
  const navigate = useNavigate()
  return <><LandingBackdrop inert/><Dialog title="Welcome to PaySplit" className="auth-overlay welcome-overlay" hideHeading onClose={() => navigate('/')}>
    <div className="welcome-content"><div className="welcome-check"><Check size={70} strokeWidth={4}/></div><h1>Welcome to PaySplit, {state.profile.name.split(' ')[0]}</h1><p>Your demo account is confirmed. Personalise your profile and set up your salary partitions.</p>
      <div className="welcome-steps"><div><small>Step 1</small><h2>Profile &amp; Identity Verification</h2><p>Biometric liveness</p></div><div><small>Step 2</small><h2>Setup Checklist</h2><p>Income, vaults &amp; rules</p></div></div>
      <div className="welcome-actions"><Link className="button" to="/">Go to Dashboard</Link><Link className="button primary" to="/verification">Continue to KYC</Link></div>
    </div></Dialog></>
}
