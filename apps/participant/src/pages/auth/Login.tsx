import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, Lock, Mail, ShieldCheck } from 'lucide-react'
import { DEMO_LOGINS, PASSWORD_MIN } from '@aura/shared/local'
import { AuthLayout } from '../../components/layout/AuthLayout'
import { Field, Input } from '../../components/ui/Form'
import { InfoNote } from '../../components/ui/Preview'
import { useSession } from '../../lib/session'
import { authApi, errorText } from '../../lib/api'
import { toast } from '../../lib/toast'
import { tr } from '../../i18n/strings'

/** /login and /signup, both with an email and a password. */
export default function Login({ mode = 'login' }: { mode?: 'login' | 'signup' }) {
  const session = useSession()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [busy, setBusy] = useState(false)
  const signup = mode === 'signup'
  // Only the demo data has a test account; `npm run seed` makes its password.
  const testLogin = useQuery({ queryKey: ['test-login'], queryFn: () => authApi<{ password: string | null }>('/test-login'), enabled: !signup })
  const testPassword = testLogin.data?.password

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const address = email.trim()
    if (!/^\S+@\S+\.\S+$/.test(address)) return toast(tr("Enter a valid email"), { kind: 'error' })
    if (signup && password.length < PASSWORD_MIN) return toast(tr("Use a password with at least 8 characters"), { kind: 'error' })
    setBusy(true)
    try {
      await (signup ? session.signUp : session.signIn)(address, password)
    } catch (err) {
      toast(errorText(err), { kind: 'error' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <AuthLayout>
      <h1 className="text-[30px] font-extrabold tracking-tight text-ink">{signup ? tr("Create your account") : tr("Welcome back")}</h1>
      <p className="mt-1.5 text-[15px] text-muted">{signup ? tr("Register for the hackathon in two minutes.") : tr("Sign in to continue your hackathon journey.")}</p>
      <form className="mt-7 space-y-5" noValidate onSubmit={submit}>
        <Field label={tr("Email")}>
          <Input icon={<Mail size={16} />} type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@college.edu" />
        </Field>
        <Field label={tr("Password")} hint={signup ? tr("At least 8 characters.") : tr("Forgot it? Ask an organizer to set a new one.")}>
          <Input icon={<Lock size={16} />} type="password" autoComplete={signup ? 'new-password' : 'current-password'} value={password} onChange={(e) => setPassword(e.target.value)} />
        </Field>
        <button type="submit" disabled={busy || !password} className="btn-primary w-full py-3">{signup ? tr("Continue") : tr("Sign in")} <ArrowRight size={16} /></button>
      </form>
      {signup ? (
        <div className="mt-6"><InfoNote icon={<ShieldCheck size={15} />}>{tr("One account per email. If you registered before, use the same email.")}</InfoNote></div>
      ) : testPassword && (
        <button type="button" onClick={() => { setEmail(DEMO_LOGINS.student); setPassword(testPassword) }} className="mt-6 block w-full rounded-2xl bg-brand-50 p-4 text-left text-sm text-ink-2">
          <b className="text-ink">{tr("Test login")}</b> · {tr("Click to fill it in")}
          <span className="mt-1.5 block">{tr("Email")}: <b className="text-ink">{DEMO_LOGINS.student}</b></span>
          <span className="block">{tr("Password")}: <b className="text-ink">{testPassword}</b></span>
        </button>
      )}
      <p className="mt-8 text-center text-sm text-muted">
        {signup ? <>{tr("Already registered?")} <Link to="/login" className="font-semibold text-brand-600 hover:underline">{tr("Sign in")}</Link></> : <>{tr("New here?")} <Link to="/signup" className="font-semibold text-brand-600 hover:underline">{tr("Create an account")}</Link></>}
      </p>
    </AuthLayout>
  )
}
