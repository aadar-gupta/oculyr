import { Compatibility } from './Compatibility'
import { EmailChoice } from './EmailConsent'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from './auth-context'
import { safeDestination } from './auth-config'
import { brandStyle } from './brand-style'
import { DeveloperFooter } from './DeveloperFooter'

export function AuthFrame({ title, children }: { title: string; children: ReactNode }) {
  return <div className="studio-app auth-app" data-theme="dark" style={brandStyle}>
    <Compatibility />
    <header className="studio-topbar"><Link to="/library" className="studio-brand" aria-label="Oculyr Studio library">
      <img src="/oculyr-wordmark.webp" alt="Oculyr" width={384} height={75} /><span>STUDIO</span>
    </Link></header>
    <main className="auth-main"><section className="surface auth-card"><h1>{title}</h1>{children}</section></main>
    <DeveloperFooter />
  </div>
}

export function AuthScreens() {
  const auth = useAuth()
  const location = useLocation()
  const navigate = useNavigate()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [optIn, setOptIn] = useState(false)
  const [confirmation, setConfirmation] = useState('')
  const [pending, setPending] = useState(false)
  const [issue, setIssue] = useState('')
  const [notice, setNotice] = useState('')
  const signup = location.pathname === '/auth/sign-up'
  const forgot = location.pathname === '/auth/forgot-password'
  const update = location.pathname === '/auth/update-password'
  const verify = location.pathname === '/auth/check-email'
  const title = signup ? 'Create your account' : forgot ? 'Reset your password' : update ? 'Choose a new password'
    : verify ? 'Check your email' : 'Sign in to Studio'
  if (auth.config.kind !== 'configured') return <AuthFrame title="Cloud connection unavailable">
    <p className="muted">{auth.config.kind === 'invalid' ? auth.config.message : 'Cloud authentication is not configured for this build.'}</p>
    <p>Studio requires a Supabase connection and a signed-in account. Configure VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY, then restart or rebuild Studio.</p>
  </AuthFrame>
  if (location.pathname === '/auth/callback') return <AuthCallback />
  if (update && auth.checking) return <AuthFrame title="Verifying recovery session"><p role="status">Please wait…</p></AuthFrame>
  if (update && (!auth.user || !auth.recovery)) return <AuthFrame title="Recovery link required">
    <p className="muted">Open a fresh recovery link in the same browser where you requested it.</p><Link to="/auth/forgot-password">Request a recovery link</Link>
  </AuthFrame>
  if (auth.user && !update && !verify && !forgot) return <Navigate to="/library" replace />
  async function submit() {
    if (!auth.client) return
    setPending(true); setIssue(''); setNotice('')
    try {
      const redirect = `${window.location.origin}/auth/callback`
      if (signup) {
        if (password !== confirmation) { setIssue('Passwords do not match.'); return }
        const { error } = await auth.client.auth.signUp({ email: email.trim(), password, options: { emailRedirectTo: redirect, data: { email_opt_in: optIn } } })
        if (error) { setIssue('Account creation could not be completed. Check your details and try again.'); return }
        setPassword(''); setConfirmation('')
        navigate('/auth/check-email', { state: { email: email.trim() } })
      } else if (forgot) {
        const { error } = await auth.client.auth.resetPasswordForEmail(email.trim(), { redirectTo: redirect })
        if (error) { setIssue('The recovery request could not be completed. Please try again.'); return }
        setNotice('If this address is eligible, a recovery link has been sent. Open it in this browser.')
      } else if (update) {
        if (password !== confirmation) { setIssue('Passwords do not match.'); return }
        const { error } = await auth.client.auth.updateUser({ password })
        if (error) { setIssue('The password could not be updated. Request a fresh recovery link and try again.'); return }
        setPassword(''); setConfirmation(''); auth.controller?.finishRecovery()
        navigate('/settings', { replace: true })
      } else {
        const { error } = await auth.client.auth.signInWithPassword({ email: email.trim(), password })
        if (error) {
          setIssue(error.code === 'email_not_confirmed' ? 'Confirm your email before signing in. Check your inbox.'
            : 'Sign-in failed. Check your email and password, or reset your password.')
          return
        }
        setPassword(''); navigate('/library', { replace: true })
      }
    } catch { setIssue('The authentication service could not be reached. Check your connection and retry.') }
    finally { setPending(false) }
  }
  return <AuthFrame title={title}>
    {verify ? <>
      <p className="muted">Follow the confirmation link to finish signing up. Open it in the same browser.</p>
      <button className="secondary" disabled={pending} onClick={() => {
        const address = (location.state as { email?: string } | null)?.email
        if (!address || !auth.client) { navigate('/auth/sign-up'); return }
        setPending(true)
        void auth.client.auth.resend({ type: 'signup', email: address, options: { emailRedirectTo: `${window.location.origin}/auth/callback` } })
          .then(({ error }) => { setNotice(error ? 'A confirmation email could not be requested. Try again later.' : 'If eligible, a confirmation email has been sent.') })
          .catch(() => setIssue('Could not reach the email service.')).finally(() => setPending(false))
      }}>Resend confirmation</button>
      <Link to="/auth/sign-in">Return to sign in</Link>
    </> : <form onSubmit={event => { event.preventDefault(); void submit() }}>
      {!update && <label className="field">Email<input type="email" autoComplete="email" required value={email}
        onChange={event => setEmail(event.target.value)} maxLength={254} /></label>}
      {!forgot && <>
        <label className="field">Password<input type="password" autoComplete={signup || update ? 'new-password' : 'current-password'}
          minLength={signup || update ? 12 : undefined} maxLength={128} required value={password} onChange={event => setPassword(event.target.value)} /></label>
        {(signup || update) && <label className="field">Confirm password<input type="password" autoComplete="new-password" required
          minLength={12} maxLength={128} value={confirmation} onChange={event => setConfirmation(event.target.value)} /></label>}
      </>}
      {signup && <EmailChoice checked={optIn} onChange={setOptIn} disabled={pending} />}
      <button className="primary auth-submit" disabled={pending} type="submit">{pending ? 'Please wait…' : signup ? 'Create account' : forgot ? 'Send recovery link' : update ? 'Update password' : 'Sign in'}</button>
    </form>}
    {auth.message === 'Account permanently deleted.' && !issue
      ? <p role="status">{auth.message}</p>
      : (issue || auth.message) && <p className="error-copy" role="alert">{issue || auth.message}</p>}
    {notice && <p role="status">{notice}</p>}
    {auth.storageIssue && <p className="muted">Session storage is unavailable. This session may be memory-only; recovery links may need to be requested again.</p>}
    <div className="auth-links">
      {!signup && !update && <Link to="/auth/sign-up">Create an account</Link>}
      {!forgot && !update && <Link to="/auth/forgot-password">Forgot password?</Link>}
      {(signup || forgot) && <Link to="/auth/sign-in">Return to sign in</Link>}
    </div>
  </AuthFrame>
}

function AuthCallback() {
  const { client, controller } = useAuth()
  const navigate = useNavigate()
  const [url] = useState(() => new URL(window.location.href))
  const [issue, setIssue] = useState('')
  const exchange = useRef<Promise<{ error: unknown; recovery: boolean }> | null>(null)
  useEffect(() => {
    let active = true
    const code = url.searchParams.get('code')
    window.history.replaceState(window.history.state, '', '/auth/callback')
    if (!code || !client) {
      queueMicrotask(() => { if (active) setIssue('This confirmation or recovery link is invalid or incomplete. Request a fresh link.') })
      return () => { active = false }
    }
    exchange.current ??= client.auth.exchangeCodeForSession(code)
      .then(({ error }) => ({ error, recovery: controller?.getSnapshot().recovery ?? false }))
    void exchange.current.then(({ error, recovery }) => {
      if (!active) return
      if (error) { setIssue('This link expired, was already used, or belongs to another browser. Request a fresh link.'); return }
      if (recovery) controller?.recovery()
      navigate(recovery ? '/auth/update-password' : safeDestination(url.searchParams.get('next')), { replace: true })
    }).catch(() => { if (active) setIssue('The link could not be verified. Check your connection and request a fresh link.') })
    return () => { active = false }
  }, [client, controller, navigate, url])
  return <AuthFrame title={issue ? 'Link could not be verified' : 'Verifying your link'}>
    {issue ? <><p role="alert" className="error-copy">{issue}</p><Link to="/auth/sign-in">Return to sign in</Link>
      <Link to="/auth/forgot-password">Request a recovery link</Link></> : <p role="status">Please wait…</p>}
  </AuthFrame>
}
