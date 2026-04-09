import { useState, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";
import { setCurrentUser } from "../auth";

export default function Login() {
  const [login, setLogin] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const nav = useNavigate();

  // 2FA state
  const [needs2fa, setNeeds2fa] = useState(false);
  const [twoFaUserId, setTwoFaUserId] = useState("");
  const [otpCode, setOtpCode] = useState(["", "", "", "", "", ""]);
  const [otpLoading, setOtpLoading] = useState(false);
  const [twoFaFallback, setTwoFaFallback] = useState("");
  const otpRefs = useRef<(HTMLInputElement | null)[]>([]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    if (!login.trim()) return setErr("Kullanıcı adı veya e-posta gerekli");
    if (!password) return setErr("Şifre gerekli");

    setLoading(true);
    try {
      const res = await api.login({ login: login.trim(), password });
      if (res.requires_2fa) {
        setTwoFaUserId(res.user_id);
        setNeeds2fa(true);
        setOtpCode(["", "", "", "", "", ""]);
        if (res.fallback_code) setTwoFaFallback(res.fallback_code);
        setTimeout(() => otpRefs.current[0]?.focus(), 100);
      } else {
        setCurrentUser(res);
        nav("/");
      }
    } catch (e: any) {
      const msg = e.message || "";
      if (msg.includes("403")) {
        const emailMatch = msg.match(/\|([^\s"]+@[^\s"]+)/);
        const email = emailMatch ? emailMatch[1] : login.trim();
        nav("/verify-email", { state: { email } });
      } else if (msg.includes("401")) {
        if (msg.toLowerCase().includes("şifre") || msg.toLowerCase().includes("hatalı")) {
          setErr("Şifre hatalı. Tekrar dene.");
        } else {
          setErr("Kullanıcı bulunamadı. Önce kayıt ol.");
        }
      } else {
        setErr("Bir hata oluştu. Tekrar dene.");
      }
    } finally {
      setLoading(false);
    }
  };

  // OTP handlers
  const handleOtpChange = (index: number, value: string) => {
    if (!/^\d*$/.test(value)) return;
    const newCode = [...otpCode];
    newCode[index] = value.slice(-1);
    setOtpCode(newCode);
    if (value && index < 5) {
      otpRefs.current[index + 1]?.focus();
    }
    if (newCode.every((d) => d !== "")) {
      submitOtp(newCode.join(""));
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent) => {
    if (e.key === "Backspace" && !otpCode[index] && index > 0) {
      otpRefs.current[index - 1]?.focus();
    }
  };

  const handleOtpPaste = (e: React.ClipboardEvent) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
    if (pasted.length === 6) {
      setOtpCode(pasted.split(""));
      submitOtp(pasted);
    }
  };

  const submitOtp = async (code: string) => {
    setErr("");
    setOtpLoading(true);
    try {
      const u = await api.verify2fa(twoFaUserId, code);
      setCurrentUser(u);
      nav("/");
    } catch {
      setErr("Doğrulama kodu hatalı. Tekrar dene.");
      setOtpCode(["", "", "", "", "", ""]);
      otpRefs.current[0]?.focus();
    } finally {
      setOtpLoading(false);
    }
  };

  const handleOtpSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const code = otpCode.join("");
    if (code.length === 6) submitOtp(code);
  };

  // 2FA OTP screen
  if (needs2fa) {
    return (
      <div className="auth-page">
        <div className="auth-container">
          <div className="auth-logo">𝕏</div>
          <h1 className="auth-title">Çift katmanlı doğrulama</h1>
          <p className="auth-subtitle">
            E-postana 6 haneli bir doğrulama kodu gönderdik. Giriş yapmak için kodu gir.
          </p>

          {twoFaFallback && (
            <div className="auth-fallback-code">
              <p>⚠️ E-posta gönderilemedi. Doğrulama kodun:</p>
              <div className="fallback-code-display">{twoFaFallback}</div>
            </div>
          )}

          <form onSubmit={handleOtpSubmit}>
            <div className="auth-fields">
              <div className="verify-code-inputs" onPaste={handleOtpPaste}>
                {otpCode.map((digit, i) => (
                  <input
                    key={i}
                    ref={(el) => { otpRefs.current[i] = el; }}
                    type="text"
                    inputMode="numeric"
                    maxLength={1}
                    value={digit}
                    onChange={(e) => handleOtpChange(i, e.target.value)}
                    onKeyDown={(e) => handleOtpKeyDown(i, e)}
                    className="verify-code-digit"
                    autoFocus={i === 0}
                  />
                ))}
              </div>
              <button
                type="submit"
                className="btn-primary auth-btn"
                disabled={otpLoading || otpCode.some((d) => d === "")}
              >
                {otpLoading ? "Doğrulanıyor..." : "Giriş yap"}
              </button>
            </div>
          </form>

          {err && <div className="auth-error">{err}</div>}

          <div className="auth-footer">
            <button
              type="button"
              className="auth-resend"
              onClick={() => { setNeeds2fa(false); setErr(""); }}
            >
              Geri dön
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Normal login screen
  return (
    <div className="auth-page">
      <div className="auth-container">
        <div className="auth-logo">𝕏</div>
        <h1 className="auth-title">𝕏'e giriş yap</h1>

        <form onSubmit={submit}>
          <div className="auth-fields">
            <div className="auth-field">
              <label>E-posta veya kullanıcı adı</label>
              <input
                type="text"
                value={login}
                onChange={(e) => setLogin(e.target.value)}
                placeholder="ornek@email.com veya kullanici_adi"
                autoFocus
              />
            </div>
            <div className="auth-field">
              <label>Şifre</label>
              <div className="auth-password-wrap">
                <input
                  type={showPassword ? "text" : "password"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Şifreni gir"
                />
                <button
                  type="button"
                  className="auth-toggle-pw"
                  onClick={() => setShowPassword(!showPassword)}
                  tabIndex={-1}
                >
                  {showPassword ? "Gizle" : "Göster"}
                </button>
              </div>
            </div>
            <button
              type="submit"
              className="btn-primary auth-btn"
              disabled={loading}
            >
              {loading ? "Giriş yapılıyor..." : "Giriş yap"}
            </button>
          </div>
        </form>

        {err && <div className="auth-error">{err}</div>}

        <div className="auth-footer">
          Hesabın yok mu? <Link to="/register">Kayıt ol</Link>
        </div>
      </div>
    </div>
  );
}
