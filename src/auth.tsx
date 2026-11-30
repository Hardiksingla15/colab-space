import { useState } from "react";
import { Eye, EyeOff, Loader2 } from "lucide-react";
import "./auth.css";

type AuthProps = {
  onLogin: (
    token: string,
    user: { id: string; name: string; email: string }
  ) => void;
};

const API_URL = `${import.meta.env.VITE_API_URL || "http://localhost:5000"}/api/auth`;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function Auth({ onLogin }: AuthProps) {
  const [isSignup, setIsSignup] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [loading, setLoading] = useState(false);

  function validate() {
    if (isSignup && (name.trim().length < 2 || name.trim().length > 60)) {
      return "Name must be between 2 and 60 characters.";
    }

    if (!EMAIL_PATTERN.test(email.trim())) {
      return "Enter a valid email address.";
    }

    if (password.length < 8) {
      return "Password must be at least 8 characters.";
    }

    return "";
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (loading) return;

    setError("");
    setSuccess("");

    const validationError = validate();

    if (validationError) {
      setError(validationError);
      return;
    }

    setLoading(true);

    try {
      const response = await fetch(
        `${API_URL}/${isSignup ? "signup" : "login"}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            isSignup ? { name, email, password } : { email, password }
          ),
        }
      );

      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        throw new Error(data.message || "Authentication failed.");
      }

      if (isSignup) {
        setIsSignup(false);
        setPassword("");
        setSuccess("Account created. Please log in.");
        return;
      }

      onLogin(data.token, data.user);
    } catch (err) {
      setError(
        err instanceof TypeError
          ? "Could not connect to the server. Check that the backend is running."
          : err instanceof Error
            ? err.message
            : "Authentication failed."
      );
    } finally {
      setLoading(false);
    }
  }

  function switchMode() {
    setIsSignup((current) => !current);
    setError("");
    setSuccess("");
    setPassword("");
  }

  return (
    <main className="auth-page">
      <section className="auth-card">
        <div className="auth-brand">CollabSpace</div>

        <h1>{isSignup ? "Create account" : "Log in"}</h1>

        <form onSubmit={handleSubmit} noValidate>
          {isSignup && (
            <label className="auth-field">
              <span>Name</span>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                autoComplete="name"
                disabled={loading}
              />
            </label>
          )}

          <label className="auth-field">
            <span>Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
              disabled={loading}
            />
          </label>

          <label className="auth-field">
            <span>Password</span>
            <span className="auth-password">
              <input
                type={showPassword ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={isSignup ? "new-password" : "current-password"}
                disabled={loading}
              />
              <button
                type="button"
                className="auth-eye"
                onClick={() => setShowPassword((current) => !current)}
                aria-label={showPassword ? "Hide password" : "Show password"}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </span>
            {isSignup && <small>At least 8 characters.</small>}
          </label>

          {error && (
            <p className="auth-message auth-error" role="alert">
              {error}
            </p>
          )}

          {success && (
            <p className="auth-message auth-success" role="status">
              {success}
            </p>
          )}

          <button className="auth-submit" type="submit" disabled={loading}>
            {loading && <Loader2 size={16} className="spin" />}
            {isSignup ? "Create account" : "Log in"}
          </button>
        </form>

        <p className="auth-switch">
          {isSignup ? "Already have an account?" : "Don't have an account?"}{" "}
          <button type="button" onClick={switchMode} disabled={loading}>
            {isSignup ? "Log in" : "Sign up"}
          </button>
        </p>
      </section>
    </main>
  );
}
