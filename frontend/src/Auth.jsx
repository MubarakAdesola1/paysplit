import { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { ArrowRight, Check, Eye, EyeOff, Fingerprint } from 'lucide-react'
import { Brand, Dialog, useCustomerSession, useDemo } from './shared.jsx'
import { walletApiMode, walletAuth, walletConfigurationError } from './walletApi.js'
import { useVerification, verificationLabel } from './VerificationState.jsx'
import { demoSignup, demoVerificationCode, switchToCustom, switchToSample } from './demo.js'
import otpBackIcon from './assets/otp-back.svg'
import otpCloseIcon from './assets/otp-close.svg'
import otpHeaderIcon from './assets/otp-header.svg'

function LandingBackdrop({ inert }) {
  const { loading, signedIn } = useCustomerSession()
  return <div className="landing" inert={inert || undefined}>
    <header className="landing-header"><Brand/><nav aria-label="About PaySplit"><a href="#about">About PaySplit</a><a href="#blog">Allocations</a><a href="#contact">Account</a></nav><div className="actions">{loading ? <span role="status">Checking session…</span> : signedIn ? <Link className="button primary" to="/dashboard">Go to dashboard <ArrowRight size={16}/></Link> : <><Link to="/signin">Log in</Link><Link className="button primary" to="/signup">Create account <ArrowRight size={16}/></Link></>}</div></header>
    <main className="landing-main"><div className="landing-copy"><h1>We automate salary partitions that ignite financial clarity.</h1><div className="actions"><a className="button store-link" href="#mobile">Use PaySplit on mobile</a></div></div>
      <div className="landing-device" aria-hidden="true"><div className="landing-device-screen"><div className="landing-device-nav"><span className="brand-mark"/> Paysplit</div><div className="landing-device-hero">Good Afternoon, Paul!</div><div className="landing-device-figures"><span>Salary Account Balance<strong>₦600,000</strong></span><span>Split Allocation<strong>₦410,000</strong></span><span>Salary Remaining<strong>₦190,000</strong></span></div><div className="landing-device-bars">{[48, 68, 39, 90, 62, 100, 75].map(height => <i key={height} style={{ height: height + '%' }}/>)}</div></div></div>
    </main>
    <footer className="landing-footer"><section id="about"><h2>About PaySplit</h2><p>Set aside parts of your salary for wallets and beneficiaries.</p></section><section id="blog"><h2>Allocations</h2><p>Review your salary allocations in <Link to="/analytics">Analytics</Link>.</p></section><section id="contact"><h2>Account options</h2><p>Open <Link to="/settings">Profile &amp; Settings</Link> to manage your account.</p></section><section id="mobile"><h2>Mobile access</h2><p>Use PaySplit in your mobile browser.</p><Link to={signedIn ? '/dashboard' : '/signin'}>{signedIn ? 'Open your dashboard' : 'Log in to PaySplit'}</Link></section></footer>
  </div>
}
export function Landing() { return <LandingBackdrop/> }

const confirmationPath = '/auth/confirm'
const emailCodeLength = 6

function EmailScreen({ title, children }) {
  const navigate = useNavigate()
  return <><LandingBackdrop inert/><Dialog title={title} onClose={() => navigate('/')} className="auth-overlay" hideHeading>
    <div className="auth-content"><div className="auth-heading"><span className="brand-mark auth-mark" aria-hidden="true"/><h1>{title}</h1></div>{children}</div>
  </Dialog></>
}

export function CheckEmail() {
  const { state } = useLocation()
  const navigate = useNavigate()
  const emailInput = useRef(null)
  const codeInput = useRef(null)
  const [code, setCode] = useState('')
  const [feedback, setFeedback] = useState(null)
  const [pending, setPending] = useState(null)
  const signupEmail = state?.email
  if (!walletApiMode) return <Navigate to="/signup" replace/>
  function updateCode(value) {
    setCode(value.replace(/[^0-9]/g, ''))
    if (feedback?.error) setFeedback(null)
  }
  function pasteCode(event) {
    event.preventDefault()
    if (pending) return
    const pasted = event.clipboardData.getData('text').trim().replace(/[\s-]/g, '')
    if (!/^[0-9]+$/.test(pasted) || pasted.length !== emailCodeLength) {
      setCode('')
      setFeedback({ error: 'Paste exactly the six digits from your signup email.', invalidCode: true })
      return
    }
    updateCode(pasted)
  }
  async function submitCode(action) {
    if (!walletAuth || pending || emailInput.current?.reportValidity() === false) return
    const email = signupEmail ?? emailInput.current.value.trim()
    setFeedback(null)
    setPending(action)
    try {
      if (action === 'resend') {
        const { error } = await walletAuth.auth.resend({ type: 'signup', email })
        if (error) setFeedback({ error: error.message })
        else {
          setCode('')
          setFeedback({ message: 'New code requested. Check your email.' })
        }
        return
      }
      const { data, error } = await walletAuth.auth.verifyOtp({ email, token: code, type: 'email' })
      if (error) {
        const invalidCode = ['otp_expired', 'invalid_credentials'].includes(error.code)
        setFeedback({ error: invalidCode ? 'This code is incorrect or has expired. Try again or resend a code.' : error.message, invalidCode })
      } else if (!data.session?.user?.email_confirmed_at) {
        setFeedback({ error: 'Supabase did not confirm your email. Try again or request a new code.' })
      } else {
        navigate('/welcome', { replace: true })
      }
    } catch {
      setFeedback({ error: 'Could not reach Supabase Auth. Try again.' })
    } finally {
      setPending(null)
      codeInput.current?.focus()
    }
  }
  return <><LandingBackdrop inert/><Dialog title="Check your email" onClose={() => navigate(signupEmail ? '/signup' : '/signin')} className="auth-overlay otp-overlay" hideHeading
    closeLabel={signupEmail ? 'Back to signup' : 'Back to sign in'} closeIcon={<><img className="otp-close" src={otpCloseIcon} alt=""/><img className="otp-back" src={otpBackIcon} alt=""/></>}>
    <div className="auth-content otp-content">
      <div className="auth-heading otp-heading">
        <img className="otp-icon" src={otpHeaderIcon} alt=""/>
        <h1><span className="otp-desktop-title">Please check your email</span><span className="otp-mobile-title">Check Your Email</span></h1>
        <p>{signupEmail ? <>We’ve sent a six-digit code to <strong>{signupEmail}</strong></> : 'Enter the email you used to sign up and your six-digit code.'}</p>
      </div>
      <form className="otp-form" onSubmit={event => { event.preventDefault(); submitCode('verify') }} aria-busy={Boolean(pending)}>
        {!signupEmail && <label>Email<input ref={emailInput} type="email" autoComplete="email" maxLength={254} required readOnly={Boolean(pending)}/></label>}
        <label className="otp-field">
          <span className="sr-only">Verification code</span>
          <input ref={codeInput} value={code} name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={emailCodeLength} required readOnly={Boolean(pending)}
            aria-invalid={feedback?.invalidCode || undefined} aria-describedby={feedback?.error ? 'otp-feedback' : undefined}
            onChange={event => updateCode(event.currentTarget.value)} onPaste={pasteCode}/>
          <span className="otp-segments" aria-hidden="true">{Array.from({ length: emailCodeLength }, (_, index) => <span key={index} data-active={index === Math.min(code.length, emailCodeLength - 1)}>{code[index]}</span>)}</span>
        </label>
        <p className="resend-code">Didn’t get a code? <button type="button" className="link-button" disabled={Boolean(pending) || !walletAuth} onClick={() => submitCode('resend')}>{pending === 'resend' ? 'Sending code…' : 'Resend code'}</button>.</p>
        {(feedback?.error || walletConfigurationError) && <p className="error" id="otp-feedback" role="alert">{feedback?.error || walletConfigurationError}</p>}
        {feedback?.message && <p className="auth-notice" role="status">{feedback.message}</p>}
        <button className="primary otp-submit" disabled={Boolean(pending) || !walletAuth}>{pending === 'verify' ? 'Verifying…' : 'Verify email'}</button>
      </form>
    </div>
  </Dialog></>
}

export function ConfirmEmail() {
  const { search, hash } = useLocation()
  const [result, setResult] = useState('checking')
  useEffect(() => {
    let active = true
    const query = new URLSearchParams(search)
    const fragment = new URLSearchParams(hash.slice(1))
    // Remove provider tokens and error details from the address bar before using them.
    window.history.replaceState(window.history.state, '', confirmationPath)
    async function confirm() {
      const access_token = fragment.get('access_token')
      const refresh_token = fragment.get('refresh_token')
      const rejected = [query, fragment].some(params => params.has('error') || params.has('error_code'))
      if (!walletAuth || rejected || fragment.get('type') !== 'signup' || !access_token || !refresh_token) {
        if (active) setResult('invalid')
        return
      }
      try {
        const { data, error } = await walletAuth.auth.setSession({ access_token, refresh_token })
        if (active) setResult(!error && data.session?.user?.email_confirmed_at ? 'confirmed' : 'invalid')
      } catch {
        if (active) setResult('invalid')
      }
    }
    confirm()
    return () => { active = false }
  }, [search, hash])
  if (result === 'checking') return <EmailScreen title="Confirming your email"><p role="status">Checking your confirmation link…</p></EmailScreen>
  if (result === 'confirmed') return <EmailScreen title="Email confirmed"><p>Your PaySplit account is ready.</p><div className="auth-footer"><Link className="button primary" to="/dashboard">Go to dashboard</Link></div></EmailScreen>
  return <EmailScreen title="Confirmation link unavailable"><p role="alert">This link may have expired, already been used, or be invalid.</p><div className="auth-footer"><Link className="button primary" to="/check-email">Request a code</Link><p><Link to="/signin">Sign in if you already confirmed</Link></p></div></EmailScreen>
}

function PasswordRecovery({ reset }) {
  const { hash, search, state } = useLocation()
  const navigate = useNavigate()
  const { user, loading } = useCustomerSession()
  const [checking, setChecking] = useState(Boolean(reset && (hash || search)))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  useEffect(() => {
    if (!reset || (!hash && !search)) return
    let active = true
    const params = new URLSearchParams(hash.slice(1))
    const access_token = params.get('access_token')
    const refresh_token = params.get('refresh_token')
    window.history.replaceState(window.history.state, '', '/reset-password')
    setChecking(true)
    async function recover() {
      try {
        if (params.get('type') === 'recovery' && access_token && refresh_token && !params.has('error') && walletAuth) {
          const { data, error } = await walletAuth.auth.setSession({ access_token, refresh_token })
          if (active && !error && data.session) {
            navigate('/reset-password', { replace: true, state: { recoveryOwner: data.session.user.id } })
          }
        }
      } catch {
        if (active) setError('Could not open this recovery link. Request a new link and try again.')
      } finally {
        if (active) setChecking(false)
      }
    }
    recover()
    return () => { active = false }
  }, [hash, navigate, reset, search])

  async function submit(event) {
    event.preventDefault()
    if (!walletAuth || busy) return
    const data = new FormData(event.currentTarget)
    const password = data.get('password')
    setError('')
    if (reset && password !== data.get('confirm')) return setError('The passwords must match.')
    setBusy(true)
    try {
      const result = reset ? await walletAuth.auth.updateUser({ password }) : await walletAuth.auth.resetPasswordForEmail(data.get('email').trim(), {
        redirectTo: window.location.origin + '/reset-password'
      })
      if (result.error) setError(result.error.message)
      else setDone(true)
    } catch {
      setError('Could not reach Supabase Auth. Try again.')
    } finally {
      setBusy(false)
    }
  }

  if (reset && (checking || loading)) return <EmailScreen title="Checking recovery link"><p role="status">Checking your recovery link…</p></EmailScreen>
  if (reset && (!user?.id || user.id !== state?.recoveryOwner)) return <EmailScreen title="Recovery link unavailable"><p role="alert">{error || 'This recovery link is invalid or has expired.'}</p><div className="auth-footer"><Link className="button primary" to="/forgot-password">Request a new link</Link></div></EmailScreen>
  if (done) return <EmailScreen title={reset ? 'Password updated' : 'Check your email'}>
    <p role="status">{reset ? 'You can now use your new password.' : 'If an account matches that email, a password reset link has been requested.'}</p>
    <div className="auth-footer"><Link className="button primary" to={reset ? '/dashboard' : '/signin'}>{reset ? 'Go to dashboard' : 'Back to sign in'}</Link></div>
  </EmailScreen>
  return <EmailScreen title={reset ? 'Reset password' : 'Forgot password?'}>
    <form onSubmit={submit}>
      {reset ? <><label>New password<input name="password" type="password" minLength={8} autoComplete="new-password" required/></label><label>Confirm password<input name="confirm" type="password" minLength={8} autoComplete="new-password" required/></label></> :
        <label>Email<input name="email" type="email" autoComplete="email" required/></label>}
      {(error || walletConfigurationError) && <p role="alert" className="error">{error || walletConfigurationError}</p>}
      <div className="auth-footer"><button className="primary" disabled={busy || !walletAuth}>{busy ? 'Please wait…' : reset ? 'Reset password' : 'Send reset link'}</button><p><Link to="/signin">Back to sign in</Link></p></div>
    </form>
  </EmailScreen>
}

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
  const [submitting, setSubmitting] = useState(false)
  const [unconfirmedEmail, setUnconfirmedEmail] = useState('')
  const draft = routeState?.draft
  const purpose = routeState?.purpose
  const [title, subtitle] = copy[stage]
  const admin = stage === 'admin'
  const walletSignIn = stage === 'signin' && walletApiMode
  const hostedSignup = stage === 'signup' && walletApiMode
  const hostedAuth = walletSignIn || hostedSignup
  const heading = walletSignIn ? 'Sign in to PaySplit' : title
  const next = routeState?.next || '/dashboard'
  const adminRecovery = new URLSearchParams(search).get('admin') === '1' || !!routeState?.adminRecovery
  const loginPath = adminRecovery ? '/admin/signin' : '/signin'
  const hasCustom = state.customerKind !== 'custom' && !!state.customCustomer
  function openSample() {
    update(switchToSample)
    navigate('/dashboard', { replace: true })
  }
  async function submit(event) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    if (hostedAuth) {
      if (!walletAuth || submitting) return
      const email = fields.get('contact').trim()
      const password = fields.get('password')
      setError('')
      setUnconfirmedEmail('')
      setSubmitting(true)
      try {
        if (hostedSignup) {
          const firstName = fields.get('firstName').trim()
          const lastName = fields.get('lastName').trim()
          if (!firstName || !lastName) return setError('Enter your first and last name.')
          const { data, error } = await walletAuth.auth.signUp({ email, password, options: {
            data: { first_name: firstName, last_name: lastName, full_name: `${firstName} ${lastName}` }
          } })
          if (error) return setError(error.message)
          if (data.session) navigate('/welcome', { replace: true })
          else navigate('/check-email', { replace: true, state: { email } })
          return
        }
        const { data, error } = await walletAuth.auth.signInWithPassword({ email, password })
        if (error || !data.session) {
          if (error?.code === 'email_not_confirmed') setUnconfirmedEmail(email)
          setError(error?.message ?? 'Supabase did not return a signed-in session.')
          return
        }
        navigate(next, { replace: true })
      } catch {
        setError('Could not reach Supabase Auth. Try again.')
      } finally {
        setSubmitting(false)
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
        navigate(next, { replace: true })
    }
  }

  if (walletApiMode && !adminRecovery && (stage === 'forgot' || stage === 'reset')) return <PasswordRecovery reset={stage === 'reset'}/>
  if (stage === 'verify' && !(purpose === 'reset' || (purpose === 'signup' && draft?.name))) return <Navigate to="/signup" replace/>
  if (stage === 'reset' && !routeState?.verifiedReset) return <Navigate to="/forgot-password" replace/>
  const content = <div className="auth-content">
        {stage === 'signin' && !walletSignIn && <p className="mobile-signup">Don’t have an account? <Link to="/signup">Sign Up</Link></p>}
        <div className="auth-heading">{!admin && <span className="brand-mark auth-mark" aria-hidden="true"/>}<h1>{heading}</h1><p>{walletSignIn ? 'Use your confirmed PaySplit account to sign in.' : hostedSignup ? 'Enter your details and confirm your email to get started.' : subtitle}</p></div>
        <form onSubmit={submit}>
          {stage === 'signup' && <div className="form-grid two"><label>First Name<input name="firstName" maxLength="35" required placeholder="Enter first name"/></label><label>Last Name<input name="lastName" maxLength="35" required placeholder="Enter last name"/></label></div>}
          {['signin', 'admin', 'signup', 'forgot'].includes(stage) && <label>{stage === 'signup' && !hostedSignup ? 'Email or phone number' : 'Email'}<input name="contact" type={stage === 'signup' && !hostedSignup ? 'text' : 'email'} required maxLength="254" autoComplete="email"/></label>}
          {(['signin', 'admin', 'reset'].includes(stage) || hostedSignup) && <label>{stage === 'reset' ? 'New password' : 'Password'}<span className="password-field"><input aria-label={stage === 'reset' ? 'New password' : 'Password'} name="password" type={visible ? 'text' : 'password'} minLength={walletSignIn ? undefined : 8} required autoComplete={stage === 'reset' || hostedSignup ? 'new-password' : 'current-password'}/><button type="button" className="icon-button bare" onClick={() => setVisible(!visible)} aria-label={visible ? 'Hide password' : 'Show password'}>{visible ? <EyeOff size={19}/> : <Eye size={19}/>}</button></span></label>}
          {stage === 'reset' && <label>Confirm password<input name="confirm" type="password" minLength="8" required autoComplete="new-password"/></label>}
          {admin && <div className="between admin-login-options"><label className="inline-check"><input name="remember" type="checkbox" defaultChecked/> Remember this demo sign-in</label><Link to="/forgot-password?admin=1">Forgot password</Link></div>}
          {stage === 'signin' && <Link className="forgot-link" to="/forgot-password">Forgot password</Link>}
          {stage === 'verify' && <><p className="demo-code">Demo code <strong>{demoVerificationCode}</strong></p><label className="code-label"><span className="sr-only">Verification code</span><input name="code" className="code-input" maxLength="6" pattern="[0-9]{6}" inputMode="numeric" autoComplete="one-time-code" required/></label><p className="resend-code">Didn’t get a code? <button type="button" className="link-button" onClick={() => setNotice('Demo code ready. Use ' + demoVerificationCode + '.')}>Click to resend</button>.</p></>}
          {(error || (hostedAuth && walletConfigurationError)) && <p className="error" role="alert">{error || walletConfigurationError}</p>}
          {unconfirmedEmail && <Link to="/check-email" state={{ email: unconfirmedEmail }}>Verify your email</Link>}
          {(notice || routeState?.notice) && <p className="auth-notice" role="status">{notice || routeState.notice}</p>}
          <div className="auth-footer"><button className="primary" disabled={submitting || (hostedAuth && !walletAuth)}>{hostedSignup ? (submitting ? 'Creating account…' : 'Create account') : submitting ? 'Signing in…' : ({ signup: 'Confirm', verify: 'Verify email', forgot: 'Send reset code', reset: 'Reset password' })[stage] ?? 'Log in'}</button>
            {stage === 'signup' && <p>Already have an account? <Link to="/signin">Sign in</Link></p>}
            {stage === 'signin' && <p className={walletSignIn ? undefined : 'desktop-signup'}>Don’t have an account? <Link to="/signup">Create account</Link></p>}
            {(stage === 'forgot' || stage === 'reset') && <p><Link to={loginPath}>Back to login</Link></p>}
            {stage !== 'verify' && !hostedAuth && <p className="auth-disclaimer">Demo only. Use fictional details.</p>}
          </div>
        </form>
        {stage === 'signin' && !walletSignIn && <div className="sample-access">
          <button type="button" className="icon-button demo-biometric" onClick={openSample} aria-label="Open sample account with simulated biometric sign-in"><Fingerprint size={24}/></button>
          <p>Switch account? <button type="button" className="link-button" onClick={hasCustom ? () => { update(switchToCustom); navigate('/dashboard', { replace: true }) } : openSample}>{hasCustom ? 'Open created demo account' : 'Open sample account'}</button></p>
        </div>}
  </div>
  if (admin) return <main className="admin-login-page">
    <header><Brand/></header>
    <section className="admin-login-panel" aria-label="Admin Login">{content}</section>
    <footer><Link to="/">Back to PaySplit</Link></footer>
  </main>
  return <><LandingBackdrop inert/><Dialog title={heading} onClose={() => navigate(stage === 'verify' ? (purpose === 'reset' ? '/forgot-password' + (adminRecovery ? '?admin=1' : '') : '/signup') : '/')} className="auth-overlay" hideHeading>{content}</Dialog></>
}

export function Welcome() {
  const { state } = useDemo()
  const { user } = useCustomerSession()
  const verification = useVerification()
  const stage = walletApiMode ? verificationLabel(verification) : state.profile.verified ? 'Verified' : 'Unverified'
  const name = walletApiMode ? user?.user_metadata?.first_name : state.profile.name.split(' ')[0]
  const navigate = useNavigate()
  return <><LandingBackdrop inert/><Dialog title="Welcome to PaySplit" className="auth-overlay welcome-overlay" hideHeading onClose={() => navigate('/dashboard')}>
    <div className="welcome-content"><div className="welcome-check"><Check size={70} strokeWidth={4}/></div><h1>Welcome to PaySplit{name ? `, ${name}` : ''}</h1><p>{walletApiMode ? 'Your email is confirmed. Your PaySplit account is ready.' : 'Your demo account is confirmed. Personalise your profile and set up your salary partitions.'}</p>
      <div className="welcome-steps"><div><h2>Identity verification</h2><p>{stage === 'Verified' ? 'Your identity verification is complete.' : walletApiMode ? 'One Dojah session covers BVN or NIN and liveness.' : 'Try one simulated identity check.'}</p><p className="muted" aria-live="polite">{stage}</p></div><div><h2>Setup Checklist</h2><p>Test salary account, destinations and split rules</p></div></div>
      <div className="welcome-actions"><Link className="button" to="/dashboard">Go to Dashboard</Link><Link className="button primary" to="/setup/checklist">Open setup checklist</Link></div>
    </div></Dialog></>
}
