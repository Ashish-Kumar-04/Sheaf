import { useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { loginUser, registerUser } from "../lib/api";
import { useApp } from "../store/app";

export function AuthModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const setUser = useApp((s) => s.setUser);

  if (!open) return null;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const user = mode === "login" ? await loginUser(email, password) : await registerUser(email, name, password);
      setUser(user);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm">
      <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-2xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold">{mode === "login" ? "Sign in to Sheaf" : "Create optional account"}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-lg p-1.5 text-mute hover:bg-sunk hover:text-ink">
            <X size={18} />
          </button>
        </div>
        <p className="mt-1 text-sm text-mute">Accounts are optional. Sign in only if you want to save metadata-only processing history.</p>

        <form onSubmit={submit} className="mt-5 space-y-4">
          {mode === "register" && (
            <div>
              <label className="block text-xs font-medium text-mute">Name</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Your name"
                className="mt-1 h-10 w-full rounded-lg border border-line bg-bg px-3 text-sm outline-none focus:border-accent"
              />
            </div>
          )}
          <div>
            <label className="block text-xs font-medium text-mute">Email</label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="mt-1 h-10 w-full rounded-lg border border-line bg-bg px-3 text-sm outline-none focus:border-accent"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-mute">Password {mode === "register" ? "(min 8 characters)" : ""}</label>
            <input
              type="password"
              required
              minLength={mode === "register" ? 8 : 1}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="mt-1 h-10 w-full rounded-lg border border-line bg-bg px-3 text-sm outline-none focus:border-accent"
            />
          </div>

          {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}

          <button
            type="submit"
            disabled={busy}
            className="h-10 w-full rounded-xl bg-accent font-display text-sm font-semibold text-accent-ink transition hover:brightness-110 disabled:opacity-60"
          >
            {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
          </button>
        </form>

        <div className="mt-4 text-center text-sm text-mute">
          {mode === "login" ? (
            <>
              Need an account?{" "}
              <button type="button" onClick={() => { setMode("register"); setError(""); }} className="font-medium text-accent hover:underline">
                Register
              </button>
            </>
          ) : (
            <>
              Already have an account?{" "}
              <button type="button" onClick={() => { setMode("login"); setError(""); }} className="font-medium text-accent hover:underline">
                Sign in
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
