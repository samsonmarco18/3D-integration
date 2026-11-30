import { useState } from "react";
import { Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../auth.jsx";
import { Field } from "../components/ui.jsx";

const DEMO = [
  { name: "Nadia Ortiz", role: "Administrator", email: "nadia@meridian.io" },
  { name: "Marcus Vale", role: "IT Staff", email: "marcus@meridian.io" },
  { name: "Elena Fischer", role: "Employee", email: "elena@meridian.io" },
];

export default function Login() {
  const { user, loading, login } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("nadia@meridian.io");
  const [password, setPassword] = useState("demo1234");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  if (!loading && user) return <Navigate to="/" replace />;

  async function submit(values) {
    setBusy(true);
    setError("");
    try {
      await login(values.email, values.password);
      navigate("/", { replace: true });
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <div className="login-art">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <div>
            <strong>MERIDIAN</strong>
            <small>IT Operations</small>
          </div>
        </div>

        <div className="login-pitch">
          <h1>
            One desk for the whole <em>estate</em>.
          </h1>
          <p>
            Inventory, device health, support tickets and a live 3D floor plan — managed from a
            single console, for the IT team and everyone they support.
          </p>
        </div>

        <div className="login-highlights">
          <div>
            <strong>29</strong>
            <span>Assets tracked</span>
          </div>
          <div>
            <strong>13</strong>
            <span>Mapped desks</span>
          </div>
          <div>
            <strong>3</strong>
            <span>Awaiting approval</span>
          </div>
        </div>
      </div>

      <div className="login-form-wrap">
        <div className="login-card">
          <h2>Sign in</h2>
          <p>Use your Meridian directory account.</p>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              submit({ email, password });
            }}
          >
            <Field label="Work email">
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="username"
                required
              />
            </Field>
            <Field label="Password">
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
                required
              />
            </Field>

            {error && (
              <p className="small" style={{ color: "var(--red)", marginBottom: 12 }}>
                {error}
              </p>
            )}

            <button className="btn btn-primary btn-block" type="submit" disabled={busy}>
              {busy ? "Signing in…" : "Sign in"}
            </button>
          </form>

          <div className="demo-accounts">
            <h4>Demo accounts · password demo1234</h4>
            {DEMO.map((d) => (
              <button
                key={d.email}
                className="demo-account"
                type="button"
                onClick={() => {
                  setEmail(d.email);
                  setPassword("demo1234");
                  submit({ email: d.email, password: "demo1234" });
                }}
              >
                <span>{d.name}</span>
                <small>{d.role}</small>
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
