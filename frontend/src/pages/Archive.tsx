import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import Layout from "../components/Layout";
import { api, Tweet } from "../api";
import { getCurrentUser } from "../auth";
import { Link } from "react-router-dom";

function renderContent(text: string) {
  const parts = text.split(/([@#]\w+)/u);
  return parts.map((p, i) => {
    if (p.startsWith("#") && p.length > 1)
      return <Link key={i} to={`/hashtag/${p.slice(1)}`} style={{ color: "var(--accent)" }}>{p}</Link>;
    if (p.startsWith("@") && p.length > 1)
      return <Link key={i} to={`/u/${p.slice(1)}`} style={{ color: "var(--accent)" }}>{p}</Link>;
    return <span key={i}>{p}</span>;
  });
}

export default function Archive() {
  const user = getCurrentUser();
  const [tweets, setTweets] = useState<Tweet[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!user) return;
    api.listArchived(user.user_id)
      .then(setTweets)
      .catch(() => {})
      .finally(() => setLoading(false));
  }, []);

  if (!user) return <Navigate to="/login" />;

  const handleUnarchive = async (tweet_id: string) => {
    try {
      await api.unarchiveTweet(tweet_id, user.user_id);
      setTweets((prev) => prev.filter((t) => t.tweet_id !== tweet_id));
    } catch (e: any) {
      alert("Arşivden çıkarma başarısız: " + e.message);
    }
  };

  const handleDelete = async (tweet_id: string) => {
    if (!confirm("Bu gönderiyi kalıcı olarak silmek istediğine emin misin?")) return;
    try {
      await api.deleteTweet(tweet_id, user.user_id);
      setTweets((prev) => prev.filter((t) => t.tweet_id !== tweet_id));
    } catch (e: any) {
      alert("Silme başarısız: " + e.message);
    }
  };

  return (
    <Layout title="Arşiv">
      {loading && <div className="empty">Yükleniyor...</div>}
      {!loading && tweets.length === 0 && (
        <div className="empty">Arşivde gönderi yok.</div>
      )}
      {tweets.map((t) => (
        <div key={t.tweet_id} className="tweet archive-tweet">
          <div className="avatar">{(t.author_display_name || "?")[0].toUpperCase()}</div>
          <div className="tweet-body">
            <div className="tweet-head">
              <span className="tweet-name">{t.author_display_name}</span>
              <span className="tweet-handle">@{t.author_username}</span>
              <span className="tweet-time">
                · {t.created_at ? new Date(t.created_at).toLocaleString() : ""}
              </span>
            </div>
            <div className="tweet-content">{renderContent(t.content)}</div>
            {t.image_url && (
              /\.(mp4|webm|mov)$/i.test(t.image_url) ? (
                <video src={t.image_url} controls playsInline style={{ marginTop: 10, maxWidth: "100%", borderRadius: 16, border: "1px solid var(--border)" }} />
              ) : (
                <img src={t.image_url} alt="" style={{ marginTop: 10, maxWidth: "100%", borderRadius: 16, border: "1px solid var(--border)" }} />
              )
            )}
            <div className="archive-actions">
              <button className="btn-primary" onClick={() => handleUnarchive(t.tweet_id)} style={{ borderRadius: 9999, padding: "8px 18px", fontSize: 13 }}>
                📤 Arşivden Çıkar
              </button>
              <button
                className="btn-outline"
                onClick={() => handleDelete(t.tweet_id)}
                style={{ borderRadius: 9999, padding: "8px 18px", fontSize: 13, color: "var(--danger)", borderColor: "var(--danger)" }}
              >
                🗑️ Kalıcı Sil
              </button>
            </div>
          </div>
        </div>
      ))}
    </Layout>
  );
}
