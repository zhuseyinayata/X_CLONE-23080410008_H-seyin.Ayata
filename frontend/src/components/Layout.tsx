import { Link, NavLink, useNavigate } from "react-router-dom";
import { getCurrentUser, setCurrentUser } from "../auth";
import { api } from "../api";
import { ReactNode, useEffect, useState } from "react";

const navItems = [
  { to: "/", label: "Ana Sayfa", icon: "🏠" },
  { to: "/explore", label: "Keşfet", icon: "#" },
  { to: "/search", label: "Ara", icon: "🔍" },
  { to: "/notifications", label: "Bildirimler", icon: "🔔" },
  { to: "/messages", label: "Mesajlar", icon: "✉️" },
  { to: "/bookmarks", label: "Yer İşaretleri", icon: "🔖" },
  { to: "/archive", label: "Arşiv", icon: "📦" },
  { to: "/settings", label: "Ayarlar", icon: "⚙️" },
];

export function Sidebar() {
  const user = getCurrentUser();
  const navigate = useNavigate();
  const [unread, setUnread] = useState(0);
  const [dmUnread, setDmUnread] = useState(0);

  useEffect(() => {
    if (!user) return;
    const check = () => {
      api.unreadCount(user.user_id).then((r) => setUnread(r.count)).catch(() => {});
      api.dmUnreadTotal(user.user_id).then((r) => setDmUnread(r.count)).catch(() => {});
    };
    check();
    const id = setInterval(check, 5000);
    return () => clearInterval(id);
  }, []);

  return (
    <aside className="sidebar">
      <div className="logo">𝕏</div>
      <nav>
        {navItems.map((n) => (
          <NavLink key={n.to} to={n.to} className={({ isActive }) => "nav-item" + (isActive ? " active" : "")}>
            <span className="nav-icon" style={{ position: "relative" }}>
              {n.icon}
              {n.to === "/notifications" && unread > 0 && (
                <span className="nav-badge">{unread > 99 ? "99+" : unread}</span>
              )}
              {n.to === "/messages" && dmUnread > 0 && (
                <span className="nav-badge">{dmUnread > 99 ? "99+" : dmUnread}</span>
              )}
            </span>
            <span className="nav-label">{n.label}</span>
          </NavLink>
        ))}
        {user && (
          <NavLink to={`/u/${user.username}`} className={({ isActive }) => "nav-item" + (isActive ? " active" : "")}>
            <span className="nav-icon">👤</span>
            <span className="nav-label">Profil</span>
          </NavLink>
        )}
      </nav>
      <button className="tweet-btn" onClick={() => navigate("/")}>
        <span className="nav-label">Gönder</span>
        <span style={{ display: "none" }}>+</span>
      </button>
      {user ? (
        <div className="sidebar-user">
          <div style={{ display: "flex", alignItems: "center", gap: 12, flex: 1, minWidth: 0, cursor: "pointer" }} onClick={() => navigate(`/u/${user.username}`)}>
            {user.avatar_url ? (
              <img className="avatar" src={user.avatar_url} alt="" style={{ width: 40, height: 40, objectFit: "cover" }} />
            ) : (
              <div className="avatar">{user.display_name[0]?.toUpperCase()}</div>
            )}
            <div className="nav-label" style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis" }}>
                {user.display_name}
                {(user as any).is_verified && <span className="verified-badge">✓</span>}
              </div>
              <div style={{ color: "var(--muted)", fontSize: 13 }}>@{user.username}</div>
            </div>
          </div>
          <button
            className="logout-btn"
            title="Çıkış yap"
            onClick={() => {
              if (confirm("Çıkış yapmak istediğine emin misin?")) {
                setCurrentUser(null);
                navigate("/login");
              }
            }}
          >
            🚪
          </button>
        </div>
      ) : (
        <Link to="/login" className="sidebar-user">
          <div className="avatar">?</div>
          <div className="nav-label">Giriş yap</div>
        </Link>
      )}
    </aside>
  );
}

export function RightPanel() {
  const navigate = useNavigate();
  const user = getCurrentUser();
  const [trends, setTrends] = useState<{ tag: string; tweet_count: number }[]>([]);
  const [suggestions, setSuggestions] = useState<any[]>([]);

  useEffect(() => {
    api.trending().then(setTrends).catch(() => {});
    if (user) {
      api.suggestions(user.user_id, 3).then(setSuggestions).catch(() => {});
    }
  }, []);

  const formatCount = (n: number) => {
    if (n >= 1000000) return (n / 1000000).toFixed(1) + "M";
    if (n >= 1000) return (n / 1000).toFixed(1) + "B";
    return String(n);
  };

  return (
    <aside className="right">
      <div className="search-box">
        <input
          placeholder="Ara"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              const v = (e.target as HTMLInputElement).value.trim();
              if (v) navigate(`/search?q=${encodeURIComponent(v)}`);
            }
          }}
        />
      </div>
      <div className="panel">
        <div className="panel-title">Gündemdekiler</div>
        {trends.length > 0 ? (
          trends.slice(0, 5).map((t) => (
            <div key={t.tag} className="panel-item" onClick={() => navigate(`/hashtag/${t.tag}`)}>
              <div className="small">Türkiye'de gündemde</div>
              <div style={{ fontWeight: 700 }}>#{t.tag}</div>
              <div className="small">{formatCount(t.tweet_count)} gönderi</div>
            </div>
          ))
        ) : (
          <div className="panel-item" style={{ color: "var(--muted)" }}>Henüz gündem yok. Tweet'lerde #hashtag kullan!</div>
        )}
      </div>
      <div className="panel">
        <div className="panel-title">Kimi takip etmeli</div>
        {suggestions.length > 0 ? (
          suggestions.map((u) => (
            <div key={u.user_id} className="panel-item panel-user" onClick={() => navigate(`/u/${u.username}`)}>
              <div className="avatar" style={{ width: 40, height: 40 }}>
                {u.avatar_url ? (
                  <img src={u.avatar_url} alt="" style={{ width: 40, height: 40, borderRadius: "50%", objectFit: "cover" }} />
                ) : (
                  (u.display_name || "?")[0].toUpperCase()
                )}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 700 }}>
                  {u.display_name}
                  {u.is_verified && <span className="verified-badge">✓</span>}
                </div>
                <div className="small">@{u.username}</div>
              </div>
            </div>
          ))
        ) : (
          <div className="panel-item" style={{ color: "var(--muted)" }}>Öneri yok.</div>
        )}
      </div>
    </aside>
  );
}

export default function Layout({ children, title }: { children: ReactNode; title: string }) {
  return (
    <div className="layout">
      <Sidebar />
      <main className="center">
        <div className="center-header">{title}</div>
        {children}
      </main>
      <RightPanel />
    </div>
  );
}
