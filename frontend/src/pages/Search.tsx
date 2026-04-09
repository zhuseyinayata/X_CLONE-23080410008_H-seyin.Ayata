import { useState } from "react";
import { Link } from "react-router-dom";
import Layout from "../components/Layout";
import TweetCard from "../components/TweetCard";
import { api, Tweet, User } from "../api";

export default function Search() {
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<"all" | "users" | "tweets">("all");
  const [users, setUsers] = useState<any[]>([]);
  const [tweets, setTweets] = useState<Tweet[]>([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);

  const doSearch = async () => {
    if (!query.trim()) return;
    setLoading(true);
    try {
      const res = await api.search(query.trim(), tab);
      setUsers(res.users || []);
      setTweets(res.tweets || []);
      setSearched(true);
    } catch {
      /* ignore */
    } finally {
      setLoading(false);
    }
  };

  return (
    <Layout title="Ara">
      <div style={{ padding: "12px 16px" }}>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Kullanıcı, gönderi veya #hashtag ara..."
            onKeyDown={(e) => { if (e.key === "Enter") doSearch(); }}
            style={{
              flex: 1, padding: "12px 16px", borderRadius: 9999,
              border: "1px solid var(--border)", background: "var(--bg-elev)",
              color: "var(--text)", fontSize: 15, outline: "none",
            }}
            autoFocus
          />
          <button className="btn-primary" onClick={doSearch} disabled={loading} style={{ borderRadius: 9999 }}>
            {loading ? "..." : "Ara"}
          </button>
        </div>

        <div className="search-tabs">
          {(["all", "users", "tweets"] as const).map((t) => (
            <button
              key={t}
              className={`search-tab ${tab === t ? "active" : ""}`}
              onClick={() => setTab(t)}
            >
              {t === "all" ? "Tümü" : t === "users" ? "Kişiler" : "Gönderiler"}
            </button>
          ))}
        </div>
      </div>

      {searched && (
        <>
          {(tab === "all" || tab === "users") && users.length > 0 && (
            <div>
              {tab === "all" && <div style={{ padding: "8px 16px", fontWeight: 700, fontSize: 18 }}>Kişiler</div>}
              {users.map((u: any) => (
                <Link key={u.user_id} to={`/u/${u.username}`} className="search-user-item">
                  <div className="avatar" style={{ width: 48, height: 48 }}>
                    {u.avatar_url ? (
                      <img src={u.avatar_url} alt="" style={{ width: 48, height: 48, borderRadius: "50%", objectFit: "cover" }} />
                    ) : (
                      (u.display_name || "?")[0].toUpperCase()
                    )}
                  </div>
                  <div>
                    <div style={{ fontWeight: 700 }}>
                      {u.display_name}
                      {u.is_verified && <span className="verified-badge" title="Doğrulanmış">✓</span>}
                    </div>
                    <div style={{ color: "var(--muted)", fontSize: 14 }}>@{u.username}</div>
                    {u.bio && <div style={{ fontSize: 14, marginTop: 2 }}>{u.bio}</div>}
                  </div>
                </Link>
              ))}
            </div>
          )}

          {(tab === "all" || tab === "tweets") && tweets.length > 0 && (
            <div>
              {tab === "all" && <div style={{ padding: "8px 16px", fontWeight: 700, fontSize: 18 }}>Gönderiler</div>}
              {tweets.map((t) => <TweetCard key={t.tweet_id} tweet={t} />)}
            </div>
          )}

          {searched && users.length === 0 && tweets.length === 0 && (
            <div className="empty">"{query}" için sonuç bulunamadı.</div>
          )}
        </>
      )}
    </Layout>
  );
}
