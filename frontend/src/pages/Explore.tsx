import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import Layout from "../components/Layout";
import { api } from "../api";

export default function Explore() {
  const [q, setQ] = useState("");
  const [trends, setTrends] = useState<{ tag: string; tweet_count: number }[]>([]);
  const nav = useNavigate();

  useEffect(() => {
    api.trending().then(setTrends).catch(() => {});
  }, []);

  const formatCount = (n: number) => {
    if (n >= 1000000) return (n / 1000000).toFixed(1) + "M";
    if (n >= 1000) return (n / 1000).toFixed(1) + "B";
    return String(n);
  };

  return (
    <Layout title="Keşfet">
      <div style={{ padding: 16 }}>
        <div className="search-box">
          <input
            placeholder="Hashtag veya kullanıcı ara..."
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && q.trim()) {
                const val = q.trim();
                if (val.startsWith("#")) nav(`/hashtag/${val.slice(1)}`);
                else if (val.startsWith("@")) nav(`/u/${val.slice(1)}`);
                else nav(`/search?q=${encodeURIComponent(val)}`);
              }
            }}
          />
        </div>
      </div>
      <div className="panel" style={{ margin: 16 }}>
        <div className="panel-title">Gündemdeki konular</div>
        {trends.length > 0 ? (
          trends.map((t, i) => (
            <div key={t.tag} className="panel-item" onClick={() => nav(`/hashtag/${t.tag}`)}>
              <div className="small">{i + 1} · Gündemde</div>
              <div style={{ fontWeight: 700 }}>#{t.tag}</div>
              <div className="small">{formatCount(t.tweet_count)} gönderi</div>
            </div>
          ))
        ) : (
          <div className="panel-item" style={{ color: "var(--muted)" }}>
            Henüz gündem oluşmadı. Tweet'lerde #hashtag kullanarak gündem oluştur!
          </div>
        )}
      </div>
    </Layout>
  );
}
