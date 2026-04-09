import { useState, useRef, useEffect } from "react";
import { useLocation, useNavigate, Link } from "react-router-dom";
import { api } from "../api";
import { setCurrentUser } from "../auth";

export default function VerifyEmail() {
  const location = useLocation();
  const nav = useNavigate();
  const email = (location.state as any)?.email || "";
  const fallbackCode = (location.state as any)?.fallback_code || "";
  const [code, setCode] = useState(["", "", "", "", "", ""]);
  const [err, setErr] = useState("");
  const [currentFallback, setCurrentFallback] = useState(fallbackCode);
  const [loading, setLoading] = useState(false);
  const [resent, setResent] = useState(false);
  const [countdown, setCountdown] = useState(0);
  const inputRefs = useRef<(HTMLInputElement | null)[]>([]);

  useEffect(() => {
    if (!email) nav("/register");
  }, [email, nav]);

  useEffect(() => {
    if (countdown > 0) {
      const timer = setTimeout(() => setCountdown(countdown - 1), 1000);
      return () => clearTimeout(timer);
    }
  }, [countdown]);

  const handleChange = (index: number, value: string) => {
    if (!/^\d*$/.test(value)) return;
    const newCode = [...code];
    newCode[index] = value.slice(-1);
    setCode(newCode);
    if (value && index < 5) {
      inputRefs.current[index + 1]?.focus();
    }
    // auto-submit when all filled
    if (newCode.every(d => d !== "")) {
      submitCode(newCode.join(""));
    }
  };

  const handleKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && !code[index] && index > 0) {
      inputRefs.current[index - 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (pasted.length === 6) {
      const newCode = pasted.split("");
      setCode(newCode);
      submitCode(pasted);
    }
  };

  const submitCode = async (fullCode: string) => {
    setErr("");
    setLoading(true);
    try {
      await api.verifyEmail({ email, code: fullCode });
      // login after verification
      const msg = "E-posta doğrulandı! Giriş yapabilirsin.";
      nav("/login", { state: { verified: true, message: msg } });
    } catch (e: any) {
      setErr("Doğrulama kodu hatalı. Tekrar dene.");
      setCode(["", "", "", "", "", ""]);
      inputRefs.current[0]?.focus();
    } finally {
      setLoading(false);
    }
  };

  const resend = async () => {
    if (countdown > 0) return;
    try {
      const res = await api.resendVerification({ email });
      if (res.fallback_code) {
        setCurrentFallback(res.fallback_code);
      }
      setResent(true);
      setCountdown(60);
      setTimeout(() => setResent(false), 3000);
    } catch {
      setErr("Kod gönderilemedi. Tekrar dene.");
    }
  };

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const fullCode = code.join("");
    if (fullCode.length === 6) submitCode(fullCode);
  };

  if (!email) return null;

  return (
    <div className="auth-page">
      <div className="auth-container">
        <div className="auth-logo">𝕏</div>
        <h1 className="auth-title">E-postanı doğrula</h1>
        <p className="auth-subtitle">
          <strong>{email}</strong> adresine 6 haneli bir doğrulama kodu gönderdik.
        </p>

        {currentFallback && (
          <div className="auth-fallback-code">
            <p>⚠️ E-posta gönderilemedi. Doğrulama kodun:</p>
            <div className="fallback-code-display">{currentFallback}</div>
          </div>
        )}

        <form onSubmit={submit}>
          <div className="auth-fields">
            <div className="verify-code-inputs" onPaste={handlePaste}>
              {code.map((digit, i) => (
                <input
                  key={i}
                  ref={el => { inputRefs.current[i] = el; }}
                  type="text"
                  inputMode="numeric"
                  maxLength={1}
                  value={digit}
                  onChange={e => handleChange(i, e.target.value)}
                  onKeyDown={e => handleKeyDown(i, e)}
                  className="verify-code-digit"
                  autoFocus={i === 0}
                />
              ))}
            </div>
            <button
              type="submit"
              className="btn-primary auth-btn"
              disabled={loading || code.some(d => d === "")}
            >
              {loading ? "Doğrulanıyor..." : "Doğrula"}
            </button>
          </div>
        </form>

        {err && <div className="auth-error">{err}</div>}
        {resent && <div className="auth-success">Kod tekrar gönderildi!</div>}

        <div className="auth-footer">
          <button
            type="button"
            className="auth-resend"
            onClick={resend}
            disabled={countdown > 0}
          >
            {countdown > 0 ? `Tekrar gönder (${countdown}s)` : "Kodu tekrar gönder"}
          </button>
        </div>
        <div className="auth-footer">
          <Link to="/register">Kayıt ekranına dön</Link>
        </div>
      </div>
    </div>
  );
}
