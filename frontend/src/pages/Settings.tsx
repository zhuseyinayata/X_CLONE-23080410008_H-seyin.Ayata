import { useEffect, useState } from "react";
import { Navigate, Link, useNavigate } from "react-router-dom";
import Layout from "../components/Layout";
import { api } from "../api";
import { getCurrentUser, setCurrentUser } from "../auth";

export default function Settings() {
  const user = getCurrentUser();
  const navigate = useNavigate();
  const [twoFa, setTwoFa] = useState(false);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [blockedUsers, setBlockedUsers] = useState<any[]>([]);
  const [mutedUsers, setMutedUsers] = useState<any[]>([]);
  const [showBlocked, setShowBlocked] = useState(false);
  const [showMuted, setShowMuted] = useState(false);

  useEffect(() => {
    if (!user) return;
    api.getSettings(user.user_id)
      .then((s) => setTwoFa(s.two_factor_enabled))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  const loadBlocked = async () => {
    if (!user) return;
    try {
      const list = await api.listBlocks(user.user_id);
      setBlockedUsers(list);
    } catch { /* ignore */ }
    setShowBlocked(true);
  };

  const loadMuted = async () => {
    if (!user) return;
    try {
      const list = await api.listMutes(user.user_id);
      setMutedUsers(list);
    } catch { /* ignore */ }
    setShowMuted(true);
  };

  const unblock = async (targetId: string) => {
    if (!user) return;
    await api.unblock(user.user_id, targetId);
    setBlockedUsers((prev) => prev.filter((u) => u.user_id !== targetId));
  };

  const unmute = async (targetId: string) => {
    if (!user) return;
    await api.unmute(user.user_id, targetId);
    setMutedUsers((prev) => prev.filter((u) => u.user_id !== targetId));
  };

  if (!user) return <Navigate to="/login" />;

  const toggle2fa = async () => {
    const newVal = !twoFa;
    const action = newVal ? "açmak" : "kapatmak";
    if (!confirm(`Çift katmanlı doğrulamayı ${action} istediğine emin misin?`)) return;

    setToggling(true);
    try {
      await api.toggleTwoFactor(user.user_id, newVal);
      setTwoFa(newVal);
      setCurrentUser({ ...user, two_factor_enabled: newVal });
    } catch (e: any) {
      alert("Ayar değiştirilemedi: " + e.message);
    } finally {
      setToggling(false);
    }
  };

  return (
    <Layout title="Ayarlar">
      {loading ? (
        <div className="empty">Yükleniyor...</div>
      ) : (
        <div className="settings-page">
          {/* Security section */}
          <div className="settings-section">
            <h2 className="settings-section-title">Güvenlik</h2>

            <div className="settings-item">
              <div className="settings-item-info">
                <div className="settings-item-label">Çift katmanlı doğrulama (2FA)</div>
                <div className="settings-item-desc">
                  {twoFa
                    ? "Aktif — Giriş yaparken e-postana doğrulama kodu gönderilir."
                    : "Kapalı — Sadece şifrenle giriş yapıyorsun. Güvenliğini artırmak için aç."}
                </div>
              </div>
              <button
                className={`settings-toggle ${twoFa ? "active" : ""}`}
                onClick={toggle2fa}
                disabled={toggling}
              >
                <div className="settings-toggle-knob" />
              </button>
            </div>
          </div>

          {/* Info */}
          <div className="settings-info">
            <div className="settings-info-icon">🔒</div>
            <div>
              <strong>Çift katmanlı doğrulama nasıl çalışır?</strong>
              <p>
                2FA açık olduğunda, giriş yaparken şifrenin yanı sıra e-postana gelen
                6 haneli bir doğrulama kodu da istenir. Bu sayede şifren ele geçirilse
                bile hesabın güvende kalır.
              </p>
            </div>
          </div>

          {/* Privacy section */}
          <div className="settings-section">
            <h2 className="settings-section-title">Gizlilik</h2>

            <div className="settings-item" style={{ cursor: "pointer" }} onClick={loadBlocked}>
              <div className="settings-item-info">
                <div className="settings-item-label">Engellenen hesaplar</div>
                <div className="settings-item-desc">Engellediğin hesapları görüntüle ve yönet</div>
              </div>
              <span style={{ color: "var(--muted)", fontSize: 20 }}>›</span>
            </div>

            <div className="settings-item" style={{ cursor: "pointer" }} onClick={loadMuted}>
              <div className="settings-item-info">
                <div className="settings-item-label">Sessize alınan hesaplar</div>
                <div className="settings-item-desc">Sessize aldığın hesapları görüntüle ve yönet</div>
              </div>
              <span style={{ color: "var(--muted)", fontSize: 20 }}>›</span>
            </div>
          </div>

          {/* Blocked users modal */}
          {showBlocked && (
            <div className="modal-overlay" onClick={() => setShowBlocked(false)}>
              <div className="modal-content" onClick={(e) => e.stopPropagation()}>
                <div className="modal-header">
                  <h3>Engellenen hesaplar</h3>
                  <button className="btn-outline" onClick={() => setShowBlocked(false)}>✕</button>
                </div>
                {blockedUsers.length === 0 ? (
                  <div className="empty">Engellenen hesap yok.</div>
                ) : (
                  blockedUsers.map((u) => (
                    <div key={u.user_id} className="settings-user-item">
                      <div className="avatar" style={{ width: 40, height: 40 }}>
                        {u.avatar_url ? (
                          <img src={u.avatar_url} alt="" style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover" }} />
                        ) : (
                          (u.display_name || "?")[0].toUpperCase()
                        )}
                      </div>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 700 }}>{u.display_name}</div>
                        <div style={{ color: "var(--muted)", fontSize: 13 }}>@{u.username}</div>
                      </div>
                      <button className="btn-outline" onClick={() => unblock(u.user_id)} style={{ fontSize: 13, padding: "4px 12px" }}>
                        Engeli kaldır
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Logout section */}
          <div className="settings-section">
            <h2 className="settings-section-title">Hesap</h2>
            <div
              className="settings-item"
              style={{ cursor: "pointer" }}
              onClick={() => {
                if (confirm("Çıkış yapmak istediğine emin misin?")) {
                  setCurrentUser(null);
                  navigate("/login");
                }
              }}
            >
              <div className="settings-item-info">
                <div className="settings-item-label" style={{ color: "var(--danger)" }}>Çıkış yap</div>
                <div className="settings-item-desc">@{user.username} hesabından çıkış yap</div>
              </div>
              <span style={{ color: "var(--danger)", fontSize: 20 }}>🚪</span>
            </div>
          </div>

          {/* Muted users modal */}
          {showMuted && (
            <div className="modal-overlay" onClick={() => setShowMuted(false)}>
              <div className="modal-content" onClick={(e) => e.stopPropagation()}>
                <div className="modal-header">
                  <h3>Sessize alınan hesaplar</h3>
                  <button className="btn-outline" onClick={() => setShowMuted(false)}>✕</button>
                </div>
                {mutedUsers.length === 0 ? (
                  <div className="empty">Sessize alınan hesap yok.</div>
                ) : (
                  mutedUsers.map((u) => (
                    <div key={u.user_id} className="settings-user-item">
                      <div className="avatar" style={{ width: 40, height: 40 }}>
                        {u.avatar_url ? (
                          <img src={u.avatar_url} alt="" style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover" }} />
                        ) : (
                          (u.display_name || "?")[0].toUpperCase()
                        )}
                      </div>
                      <div style={{ flex: 1 }}>
                        <div style={{ fontWeight: 700 }}>{u.display_name}</div>
                        <div style={{ color: "var(--muted)", fontSize: 13 }}>@{u.username}</div>
                      </div>
                      <button className="btn-outline" onClick={() => unmute(u.user_id)} style={{ fontSize: 13, padding: "4px 12px" }}>
                        Sessizden çıkar
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </Layout>
  );
}
