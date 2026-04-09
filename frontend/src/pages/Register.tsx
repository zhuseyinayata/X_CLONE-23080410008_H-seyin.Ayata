import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../api";

export default function Register() {
  const [step, setStep] = useState(1);
  const [form, setForm] = useState({
    username: "",
    email: "",
    password: "",
    confirmPassword: "",
    display_name: "",
    bio: "",
    date_of_birth: "",
  });
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(false);
  const nav = useNavigate();

  const set = (field: string) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm({ ...form, [field]: e.target.value });

  const nextStep = () => {
    setErr("");
    if (step === 1) {
      if (!form.display_name.trim()) return setErr("Görünen ad gerekli");
      if (!form.email.trim()) return setErr("E-posta adresi gerekli");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) return setErr("Geçerli bir e-posta adresi gir");
      if (!form.date_of_birth) return setErr("Doğum tarihi gerekli");
      setStep(2);
    } else if (step === 2) {
      if (!form.username.trim() || form.username.trim().length < 2) return setErr("Kullanıcı adı en az 2 karakter olmalı");
      if (/[^a-zA-Z0-9_]/.test(form.username)) return setErr("Kullanıcı adı sadece harf, rakam ve _ içerebilir");
      setStep(3);
    }
  };

  const prevStep = () => {
    setErr("");
    setStep(step - 1);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    if (form.password.length < 6) return setErr("Şifre en az 6 karakter olmalı");
    if (form.password !== form.confirmPassword) return setErr("Şifreler eşleşmiyor");

    setLoading(true);
    try {
      const res = await api.register({
        username: form.username.trim(),
        email: form.email.trim().toLowerCase(),
        password: form.password,
        display_name: form.display_name.trim(),
        bio: form.bio.trim(),
        date_of_birth: form.date_of_birth,
      });
      nav("/verify-email", {
        state: {
          email: form.email.trim().toLowerCase(),
          fallback_code: res.fallback_code || null,
        },
      });
    } catch (e: any) {
      const msg = e.message || "";
      if (msg.includes("409")) {
        if (msg.toLowerCase().includes("e-posta") || msg.toLowerCase().includes("email")) {
          setErr("Bu e-posta adresi zaten kayıtlı");
        } else {
          setErr("Bu kullanıcı adı zaten alınmış");
        }
      } else {
        setErr("Bir hata oluştu. Tekrar dene.");
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-page">
      <div className="auth-container">
        <div className="auth-logo">𝕏</div>
        <h1 className="auth-title">Hesabını oluştur</h1>
        <div className="auth-steps">
          <div className={`auth-step ${step >= 1 ? "active" : ""} ${step > 1 ? "done" : ""}`}>1</div>
          <div className="auth-step-line" />
          <div className={`auth-step ${step >= 2 ? "active" : ""} ${step > 2 ? "done" : ""}`}>2</div>
          <div className="auth-step-line" />
          <div className={`auth-step ${step >= 3 ? "active" : ""}`}>3</div>
        </div>

        <form onSubmit={submit}>
          {step === 1 && (
            <div className="auth-fields">
              <div className="auth-field">
                <label>Görünen ad</label>
                <input
                  type="text"
                  value={form.display_name}
                  onChange={set("display_name")}
                  placeholder="Adın ve soyadın"
                  maxLength={64}
                  autoFocus
                />
              </div>
              <div className="auth-field">
                <label>E-posta</label>
                <input
                  type="email"
                  value={form.email}
                  onChange={set("email")}
                  placeholder="ornek@email.com"
                />
              </div>
              <div className="auth-field">
                <label>Doğum tarihi</label>
                <p className="auth-hint">Bu bilgi herkese açık olmayacaktır. Kendi doğum tarihini gir.</p>
                <input
                  type="date"
                  value={form.date_of_birth}
                  onChange={set("date_of_birth")}
                  max={new Date().toISOString().split("T")[0]}
                />
              </div>
              <button type="button" className="btn-primary auth-btn" onClick={nextStep}>İleri</button>
            </div>
          )}

          {step === 2 && (
            <div className="auth-fields">
              <div className="auth-field">
                <label>Kullanıcı adı</label>
                <div className="auth-input-prefix">
                  <span>@</span>
                  <input
                    type="text"
                    value={form.username}
                    onChange={set("username")}
                    placeholder="kullanici_adi"
                    maxLength={32}
                    autoFocus
                  />
                </div>
                <p className="auth-hint">Bu senin benzersiz kimliğin olacak. Sonradan değiştiremezsin.</p>
              </div>
              <div className="auth-field">
                <label>Biyografi <span className="auth-optional">(isteğe bağlı)</span></label>
                <textarea
                  value={form.bio}
                  onChange={set("bio")}
                  placeholder="Kendinden kısaca bahset..."
                  maxLength={160}
                  rows={3}
                />
                <div className="auth-char-count">{form.bio.length}/160</div>
              </div>
              <div className="auth-btn-group">
                <button type="button" className="btn-outline auth-btn" onClick={prevStep}>Geri</button>
                <button type="button" className="btn-primary auth-btn" onClick={nextStep}>İleri</button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="auth-fields">
              <div className="auth-field">
                <label>Şifre</label>
                <input
                  type="password"
                  value={form.password}
                  onChange={set("password")}
                  placeholder="En az 6 karakter"
                  minLength={6}
                  autoFocus
                />
                <div className="password-strength">
                  <div className={`password-bar ${form.password.length >= 6 ? (form.password.length >= 10 ? "strong" : "medium") : "weak"}`}
                       style={{ width: `${Math.min(100, (form.password.length / 12) * 100)}%` }} />
                </div>
                <p className="auth-hint">
                  {form.password.length === 0 ? "" :
                   form.password.length < 6 ? "Çok kısa" :
                   form.password.length < 10 ? "Orta güçlükte" : "Güçlü şifre"}
                </p>
              </div>
              <div className="auth-field">
                <label>Şifre tekrar</label>
                <input
                  type="password"
                  value={form.confirmPassword}
                  onChange={set("confirmPassword")}
                  placeholder="Şifreyi tekrar gir"
                />
                {form.confirmPassword && form.password !== form.confirmPassword && (
                  <p className="auth-hint" style={{ color: "var(--danger)" }}>Şifreler eşleşmiyor</p>
                )}
              </div>
              <div className="auth-btn-group">
                <button type="button" className="btn-outline auth-btn" onClick={prevStep}>Geri</button>
                <button
                  type="submit"
                  className="btn-primary auth-btn"
                  disabled={loading || form.password.length < 6 || form.password !== form.confirmPassword}
                >
                  {loading ? "Hesap oluşturuluyor..." : "Hesap oluştur"}
                </button>
              </div>
            </div>
          )}
        </form>

        {err && <div className="auth-error">{err}</div>}

        <div className="auth-footer">
          Zaten hesabın var mı? <Link to="/login">Giriş yap</Link>
        </div>
      </div>
    </div>
  );
}
