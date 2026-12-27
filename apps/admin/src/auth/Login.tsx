import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { CalendarCheck, Gauge, Gavel, UsersRound } from "lucide-react";
import { DEMO_LOGINS } from "@aura/shared/local";
import { authApi } from "../api/client";
import { AuraLogo, Brand } from "../components/AuraLogo";
import { errorMessage } from "../lib/hooks";
import { useSession } from "./Session";

const POINTS = [
  { icon: Gauge, text: "Live dashboard for the whole event" },
  { icon: UsersRound, text: "Eligibility, teams, waitlist and rescue" },
  { icon: CalendarCheck, text: "Check-in at the gate and meals, by name" },
  { icon: Gavel, text: "Judging, results and reward tracking" },
];

// Sign-in with email and password. Organizers add staff, and set a new password
// for someone who forgot theirs, on the Staff page.
export function Login() {
  const { enter } = useSession();
  const [notice, setNotice] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  // Only the demo data has test accounts; `npm run seed` makes their password.
  const testLogin = useQuery({
    queryKey: ["test-login"],
    queryFn: () => authApi<{ password: string | null }>("/test-login"),
    // The page can open before the server has started.
    refetchInterval: (q) => (q.state.status === "error" ? 3_000 : false),
  });
  const testPassword = testLogin.data?.password;

  const signIn = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      const { token } = await authApi<{ token: string }>("/password", { method: "POST", body: { app: "admin", email: email.trim(), password } });
      enter(token);
    } catch (err) {
      setNotice(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-wrap">
      <div className="login-art">
        <div className="art-brand">
          <div className="logo-tile">
            <AuraLogo size={36} />
          </div>
          <span>AURA</span>
        </div>
        <div className="art-body">
          <span className="art-kicker">Admin · Organizers, volunteers, mentors and judges</span>
          <h1>Run the whole hackathon from one place.</h1>
          <p>Registrations, teams, arrival, event day, judging and rewards. Everything runs on this computer, with no internet.</p>
          <ul className="art-points">
            {POINTS.map((p) => (
              <li key={p.text}>
                <span>
                  <p.icon size={19} />
                </span>
                {p.text}
              </li>
            ))}
          </ul>
        </div>
        <p className="art-footer">© 2026 AURA · Admin</p>
      </div>
      <div className="login-box">
        <div className="brand">
          <Brand sub="Admin" />
        </div>
        <h2>Welcome back</h2>
        <p className="muted">Sign in to your event workspace.</p>
        {notice && <div className="notice">{notice}</div>}

        <form onSubmit={signIn}>
          <label>
            Email address
            <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="organizer1@aura.test" autoComplete="username" required />
          </label>
          <label>
            Password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
          </label>
          <button className="primary full" disabled={busy}>
            Sign in
          </button>
        </form>

        {testPassword && (
          <div className="test-logins">
            <b>Test logins</b>
            <p>
              The password for all of them is <code>{testPassword}</code>. Click one to fill it in.
            </p>
            {DEMO_LOGINS.staff.map((s) => (
              <button
                key={s.email}
                type="button"
                onClick={() => {
                  setEmail(s.email);
                  setPassword(testPassword);
                }}
              >
                <span>{s.role}</span>
                {s.email}
              </button>
            ))}
          </div>
        )}

        <p className="login-foot">Forgot your password? Ask an organizer to set a new one.</p>
      </div>
    </div>
  );
}
