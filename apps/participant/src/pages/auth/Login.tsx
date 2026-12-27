import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, Lock, Mail, MailCheck, ShieldCheck } from 'lucide-react'
import { AuthLayout } from '../../components/layout/AuthLayout'
import { Field, Input } from '../../components/ui/Form'
import { InfoNote } from '../../components/ui/Preview'
import { useSession } from '../../lib/session'
import { ApiError, errorText } from '../../lib/api'
import { toast } from '../../lib/toast'
import { tr } from '../../i18n/strings'

/**
 * /login and /signup. An email address gets a one-time link; no email is sent,
 * so the link is shown here. An account with a password asks for it instead.
 * The link opens /login?link=…, which signs in.
 */
export default function Login({ mode = 'login' }: { mode?: 'login' | 'signup' }) {
  const session = useSession()
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const linkToken = params.get('link')
  const [step, setStep] = useState<'email' | 'password' | 'link'>('email')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [link, setLink] = useState('')
  const [busy, setBusy] = useState(false)
  const opened = useRef(false)
  const signup = mode === 'signup'

  const { openLink } = session
  useEffect(() => {
    // A link works once, so it must not be sent twice.
    if (!linkToken || opened.current) return
    opened.current = true
    openLink(linkToken).catch((e) => {
      toast(errorText(e), { kind: 'error' })
      opened.current = false
      navigate('/login', { replace: true })
    })
  }, [linkToken, openLink, navigate])

  const attempt = async (fn: () => Promise<void>) => {
    setBusy(true)
    try {
      await fn()
    } catch (e) {
      if (e instanceof ApiError && e.code === 'USE_PASSWORD') setStep('password')
      else toast(errorText(e), { kind: 'error' })
    } finally {
      setBusy(false)
    }
  }
  const getLink = () => {
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return toast(tr("Enter a valid email"), { kind: 'error' })
    void attempt(async () => {
      setLink(await session.requestLink(email.trim()))
      setStep('link')
    })
  }

  if (linkToken) return <AuthLayout><p className="text-center text-muted">{tr("Signing you in…")}</p></AuthLayout>

  if (step === 'link') {
    return (
      <AuthLayout>
        <div className="text-center">
          <div className="mx-auto mb-5 grid h-16 w-16 place-items-center rounded-3xl bg-brand-50 text-brand-600"><MailCheck size={30} /></div>
          <h1 className="text-[28px] font-extrabold tracking-tight text-ink">{tr("Your sign-in link is ready")}</h1>
          <p className="mx-auto mt-2 max-w-sm text-[15px] text-muted">{tr("This link signs in")} <b className="text-ink">{email.trim()}</b>{tr(". It works once, for 15 minutes. No email is sent, so open it here.")}</p>
          <div className="mt-8 flex flex-col gap-3">
            <a className="btn-primary py-3" href={link}>{tr("Open the sign-in link")}</a>
            <button disabled={busy} className="btn-secondary py-3" onClick={getLink}>{tr("Get a new link")}</button>
            <button className="text-sm font-semibold text-brand-600 hover:underline" onClick={() => setStep('email')}>{tr("Use another email")}</button>
          </div>
        </div>
      </AuthLayout>
    )
  }

  if (step === 'password') {
    return (
      <AuthLayout>
        <button className="mb-6 inline-flex items-center gap-1.5 text-sm font-semibold text-muted hover:text-ink" onClick={() => { setStep('email'); setPassword('') }}><ArrowLeft size={16} /> {tr("Use another email")}</button>
        <h1 className="text-[30px] font-extrabold tracking-tight text-ink">{tr("Enter your password")}</h1>
        <p className="mt-1.5 text-[15px] text-muted">{tr("This account has a password:")} <b className="text-ink">{email.trim()}</b></p>
        <form className="mt-7 space-y-5" onSubmit={(e) => { e.preventDefault(); void attempt(() => session.signInWithPassword(email.trim(), password)) }}>
          <Field label={tr("Password")}><Input icon={<Lock size={16} />} type="password" autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <button type="submit" disabled={busy || !password} className="btn-primary w-full py-3">{tr("Sign in")} <ArrowRight size={16} /></button>
        </form>
      </AuthLayout>
    )
  }

  return (
    <AuthLayout>
      <h1 className="text-[30px] font-extrabold tracking-tight text-ink">{signup ? tr("Create your account") : tr("Welcome back")}</h1>
      <p className="mt-1.5 text-[15px] text-muted">{signup ? tr("Register for the hackathon in two minutes.") : tr("Sign in to continue your hackathon journey.")}</p>
      <form className="mt-7 space-y-5" noValidate onSubmit={(e) => { e.preventDefault(); getLink() }}>
        <Field label={tr("Email")} hint={tr("The next screen shows a one-time sign-in link. No email is sent.")}>
          <Input icon={<Mail size={16} />} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@college.edu" />
        </Field>
        <button type="submit" disabled={busy} className="btn-primary w-full py-3">{tr("Continue")} <ArrowRight size={16} /></button>
      </form>
      <div className="mt-6"><InfoNote icon={<ShieldCheck size={15} />}>{tr("One account per email. If you registered before, use the same email.")}</InfoNote></div>
      <p className="mt-8 text-center text-sm text-muted">
        {signup ? <>{tr("Already registered?")} <Link to="/login" className="font-semibold text-brand-600 hover:underline">{tr("Sign in")}</Link></> : <>{tr("New here?")} <Link to="/signup" className="font-semibold text-brand-600 hover:underline">{tr("Create an account")}</Link></>}
      </p>
    </AuthLayout>
  )
}
