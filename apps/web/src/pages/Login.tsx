import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router";
import { errorText } from "../lib/api";
import { useSession } from "../lib/session";
import { TopBar } from "../components/chrome";
import { Halftone } from "../components/Halftone";

const home = (role: string) => (role === "dealer" ? "/dealer" : "/console");

// Demo shortcut: when both are set at build time, an "Admin" button signs straight in as the administrator.
// They end up in the public bundle, so unset them (and change that password) once the demo is over.
const demoAdminEmail = import.meta.env.VITE_DEMO_ADMIN_EMAIL;
const demoAdminPassword = import.meta.env.VITE_DEMO_ADMIN_PASSWORD;

export function Login() {
  const nav = useNavigate();
  const loc = useLocation();
  const { user, signIn, sendReset, problem } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [err, setErr] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const from = (loc.state as { from?: string } | null)?.from;
  if (user) return <Navigate to={user.mustChangePassword ? "/account/password" : (from ?? home(user.role))} replace />;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    void enter(email, password);
  };

  const enter = async (asEmail: string, asPassword: string) => {
    setBusy(true);
    setErr("");
    setNote("");
    try {
      const u = await signIn(asEmail, asPassword);
      nav(u.mustChangePassword ? "/account/password" : (from ?? home(u.role)), { replace: true });
    } catch (x) {
      setErr(errorText(x));
    } finally {
      setBusy(false);
    }
  };

  const reset = async () => {
    setErr("");
    if (!email.trim()) return setErr("Enter your email first, then choose “Forgot password”.");
    try {
      await sendReset(email);
      setNote("If that email belongs to a SkyScore account, a reset link is on its way.");
    } catch (x) {
      setErr(errorText(x));
    }
  };

  return (
    <div>
      <TopBar links={[{ to: "/", label: "Home", end: true }, { to: "/explore", label: "Explore" }]} />
      <section className="ruled cols-2" style={{ minHeight: "calc(100vh - 56px)" }}>
        <div className="block stack" style={{ position: "relative", overflow: "hidden" }}>
          <div style={{ position: "absolute", inset: 0, opacity: 0.28 }}>
            <Halftone src="/img/fields/kachia-1.png" cell={7} color="#BED600" label="Farmland near Kachia" />
          </div>
          <div className="pad-lg stack" style={{ position: "relative", flex: 1, justifyContent: "flex-end" }}>
            <span className="label">Ecobank agri-finance</span>
            <h1 className="display d-xl" style={{ marginTop: 16 }}>
              Console
            </h1>
          </div>
        </div>
        <div className="pad-lg" style={{ display: "grid", placeItems: "center" }}>
          <form onSubmit={submit} className="stack gap-24" style={{ maxWidth: 480, width: "100%" }}>
            <span className="label sq">Sign in</span>
            <h2 className="display d-md">Loan officers, field agents and agro-dealers.</h2>
            <label className="field">
              <span className="label">Email</span>
              <input className="input" type="email" aria-label="Email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required autoFocus />
            </label>
            <label className="field">
              <span className="label">Password</span>
              <input className="input" aria-label="Password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </label>
            {(err || problem) && <p className="err">{err || problem}</p>}
            {note && <p className="muted">{note}</p>}
            <button className="btn lime full" disabled={busy}>
              {busy ? "Signing in…" : "Sign in"} <span className="arrow">→</span>
            </button>
            <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
              <button type="button" className="btn ghost small" onClick={reset}>
                Forgot password
              </button>
              {demoAdminEmail && demoAdminPassword && (
                <button type="button" className="btn ghost small" disabled={busy} onClick={() => void enter(demoAdminEmail, demoAdminPassword)}>
                  Admin <span className="arrow">→</span>
                </button>
              )}
            </div>
            <p className="faint" style={{ fontSize: 13 }}>
              Accounts are created by your SkyScore administrator.
            </p>
          </form>
        </div>
      </section>
    </div>
  );
}

/** Set a new password: required after a one-time password, and the target of reset links. */
export function PasswordPage() {
  const nav = useNavigate();
  const { user, loading, changePassword } = useSession();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  if (!loading && !user) return <Navigate to="/login" replace />;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setErr("");
    if (password.length < 10) return setErr("Use at least 10 characters.");
    if (password !== confirm) return setErr("The two passwords don't match.");
    setBusy(true);
    try {
      await changePassword(password);
      nav(user?.role === "dealer" ? "/dealer" : "/console", { replace: true });
    } catch (x) {
      setErr(errorText(x));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <TopBar links={[{ to: "/", label: "Home", end: true }]} />
      <section className="pad-lg" style={{ display: "grid", placeItems: "center", minHeight: "calc(100vh - 56px)" }}>
        <form onSubmit={submit} className="stack gap-24" style={{ maxWidth: 480, width: "100%" }}>
          <span className="label sq">Account</span>
          <h2 className="display d-md">{user?.mustChangePassword ? "Choose your own password." : "Set a new password."}</h2>
          {user && <p className="muted">Signed in as {user.email}.</p>}
          <label className="field">
            <span className="label">New password</span>
            <input className="input" type="password" autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={10} autoFocus />
          </label>
          <label className="field">
            <span className="label">Repeat it</span>
            <input className="input" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
          </label>
          {err && <p className="err">{err}</p>}
          <button className="btn lime full" disabled={busy || !user}>
            {busy ? "Saving…" : "Save password"} <span className="arrow">→</span>
          </button>
        </form>
      </section>
    </div>
  );
}
