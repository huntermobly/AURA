import { useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate } from "react-router";
import { CalendarCheck, Gauge, Gavel, UsersRound } from "lucide-react";
import { api, authApi } from "../api/client";
import { AuraLogo, Brand } from "../components/AuraLogo";
import { errorMessage } from "../lib/hooks";
import { useSession } from "./Session";

const POINTS = [
  { icon: Gauge, text: "Live dashboard for the whole event" },
  { icon: UsersRound, text: "Eligibility, teams, waitlist and rescue" },
  { icon: CalendarCheck, text: "Check-in at the gate and meals, by name" },
  { icon: Gavel, text: "Judging, results and reward tracking" },
];

// Sign-in: email and password, a one-time link, or the volunteer login (event
// code + PIN). Everything stays on this computer: no email is sent, so the page
// shows the link itself. The link opens /login?link=….
type Token = { token: string };

export function Login() {
  const [notice, setNotice] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [eventCode, setEventCode] = useState("");
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [link, setLink] = useState("");

  const { enter } = useSession();
  const navigate = useNavigate();
  const opened = useRef(false);
  useEffect(() => {
    const linkToken = new URLSearchParams(window.location.search).get("link");
    // A link works once, so it must not be sent twice.
    if (!linkToken || opened.current) return;
    opened.current = true;
    authApi<Token>("/link/open", { method: "POST", body: { token: linkToken } })
      .then((r) => enter(r.token))
      .catch((e) => setNotice(errorMessage(e)))
      .finally(() => navigate("/", { replace: true }));
  }, [enter, navigate]);
  const attempt = (fn: () => Promise<unknown>) => async (e?: FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setNotice("");
    try {
      await fn();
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

        <form className="password-login" onSubmit={attempt(async () => enter((await authApi<Token>("/password", { method: "POST", body: { app: "admin", email: email.trim(), password } })).token))}>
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

        <div className="or">
          <span />
          no password yet?
          <span />
        </div>
        <button
          className="secondary full"
          disabled={busy || !email.includes("@")}
          onClick={attempt(async () => {
            setLink("");
            setLink((await authApi<{ link: string }>("/link", { method: "POST", body: { app: "admin", email: email.trim() } })).link);
          })}
        >
          Get a sign-in link for this email
        </button>
        {link && (
          <a className="secondary full dev-link" href={link}>
            Open the sign-in link
          </a>
        )}

        <details>
          <summary>Volunteer login</summary>
          <form className="pin-card" onSubmit={attempt(async () => enter((await api<Token>("/auth/volunteer-login", { method: "POST", body: { eventCode: eventCode.trim(), pin } })).token))}>
            <label>
              Event code
              <input value={eventCode} onChange={(e) => setEventCode(e.target.value.toUpperCase())} autoCapitalize="characters" required />
            </label>
            <label>
              6-digit PIN
              <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} inputMode="numeric" maxLength={6} required />
            </label>
            <button className="secondary full" disabled={busy || pin.length !== 6}>
              Sign in as a volunteer
            </button>
          </form>
        </details>

        <p className="login-foot">Access is by invitation. Ask your organizer if you can't sign in.</p>
      </div>
    </div>
  );
}
