import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import Layout from "../components/Layout";
import { api } from "../api";
import { getCurrentUser } from "../auth";

type Notif = {
  notif_id: string;
  type: "like" | "reply" | "repost" | "follow";
  actor_id: string;
  actor_username: string;
  actor_display_name: string;
  tweet_id: string | null;
  tweet_content: string;
  is_read: boolean;
  created_at: string;
};

const TYPE_CONFIG = {
  like: { icon: "❤️", text: "gönderini beğendi" },
  reply: { icon: "💬", text: "gönderine yanıt verdi" },
  repost: { icon: "🔁", text: "gönderini yeniden paylaştı" },
  follow: { icon: "👤", text: "seni takip etmeye başladı" },
};

export default function Notifications() {
  const user = getCurrentUser();
  const [notifs, setNotifs] = useState<Notif[]>([]);
  const [loading, setLoading] = useState(true);

  const load = () => {
    if (!user) return;
    api.notifications(user.user_id)
      .then(setNotifs)
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // mark all as read when page opens
    if (user) {
      api.readAllNotifications(user.user_id).catch(() => {});
    }
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, []);

  if (!user) return <Navigate to="/login" />;

  return (
    <Layout title="Bildirimler">
      {loading && <div className="empty">Yükleniyor…</div>}
      {!loading && notifs.length === 0 && (
        <div className="empty">Henüz bildirim yok.</div>
      )}
      {notifs.map((n) => {
        const cfg = TYPE_CONFIG[n.type];
        return (
          <div
            key={n.notif_id}
            style={{
              display: "flex",
              gap: 12,
              padding: 16,
              borderBottom: "1px solid var(--border)",
              background: n.is_read ? "transparent" : "rgba(29, 155, 240, 0.05)",
            }}
          >
            <div style={{ fontSize: 24, width: 40, textAlign: "center", flexShrink: 0 }}>
              {cfg.icon}
            </div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 15 }}>
                <Link
                  to={`/u/${n.actor_username}`}
                  style={{ fontWeight: 700, color: "inherit", textDecoration: "none" }}
                >
                  {n.actor_display_name}
                </Link>
                {" "}{cfg.text}
              </div>
              {n.tweet_content && (
                <div style={{ color: "var(--muted)", fontSize: 14, marginTop: 4, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                  {n.tweet_content}
                </div>
              )}
              <div style={{ color: "var(--muted)", fontSize: 13, marginTop: 4 }}>
                {n.created_at ? new Date(n.created_at).toLocaleString() : ""}
              </div>
            </div>
          </div>
        );
      })}
    </Layout>
  );
}
