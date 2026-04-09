import { useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import Layout from "../components/Layout";
import TweetCard from "../components/TweetCard";
import EditProfileModal from "../components/EditProfileModal";
import FollowListModal from "../components/FollowListModal";
import { api, Tweet, User } from "../api";
import { getCurrentUser, setCurrentUser } from "../auth";

export default function Profile() {
  const { username = "" } = useParams();
  const [user, setUser] = useState<User | null>(null);
  const [tweets, setTweets] = useState<Tweet[]>([]);
  const [err, setErr] = useState("");
  const [editing, setEditing] = useState(false);
  const [followList, setFollowList] = useState<"followers" | "following" | null>(null);
  const [amFollowing, setAmFollowing] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [isBlocked, setIsBlocked] = useState(false);
  const [isMuted, setIsMuted] = useState(false);
  const [showUserMenu, setShowUserMenu] = useState(false);
  const me = getCurrentUser();
  const nav = useNavigate();
  const isMe = !!(me && user && me.username === user.username);

  const load = async () => {
    try {
      const u = await api.getUser(username);
      setUser(u);
      const ts = await api.userTweets(username);
      setTweets(ts);
    } catch (e: any) {
      setErr(e.message);
    }
  };

  const checkRelations = async () => {
    if (!me || me.username === username) return;
    try {
      const res = await api.isFollowing(me.username, username);
      setAmFollowing(res.following);
    } catch { /* ignore */ }
    if (user) {
      try {
        const b = await api.isBlocked(me.user_id, user.user_id);
        setIsBlocked(b.blocked);
        const m = await api.isMuted(me.user_id, user.user_id);
        setIsMuted(m.muted);
      } catch { /* ignore */ }
    }
  };

  useEffect(() => {
    load();
  }, [username]);

  useEffect(() => {
    checkRelations();
  }, [username, user?.user_id]);

  const doFollow = async () => {
    if (!me || !user) return;
    setFollowBusy(true);
    try {
      await api.follow(me.user_id, user.user_id);
      setAmFollowing(true);
      await load();
    } catch (e: any) {
      alert("Takip edilemedi: " + e.message);
    } finally {
      setFollowBusy(false);
    }
  };

  const doUnfollow = async () => {
    if (!me || !user) return;
    setFollowBusy(true);
    try {
      await api.unfollow(me.user_id, user.user_id);
      setAmFollowing(false);
      await load();
    } catch (e: any) {
      alert("Takipten çıkılamadı: " + e.message);
    } finally {
      setFollowBusy(false);
    }
  };

  const doBlock = async () => {
    if (!me || !user) return;
    setShowUserMenu(false);
    if (isBlocked) {
      await api.unblock(me.user_id, user.user_id);
      setIsBlocked(false);
    } else {
      if (!confirm(`@${user.username} engellensin mi?`)) return;
      await api.block(me.user_id, user.user_id);
      setIsBlocked(true);
      setAmFollowing(false);
      await load();
    }
  };

  const doMute = async () => {
    if (!me || !user) return;
    setShowUserMenu(false);
    if (isMuted) {
      await api.unmute(me.user_id, user.user_id);
      setIsMuted(false);
    } else {
      await api.mute(me.user_id, user.user_id);
      setIsMuted(true);
    }
  };

  const doDelete = async () => {
    if (!user) return;
    if (!confirm(`@${user.username} silinsin mi? Bu işlem geri alınamaz.`)) return;
    try {
      await api.deleteUser(user.username);
      if (isMe) {
        setCurrentUser(null);
        nav("/login");
      } else {
        nav("/");
      }
    } catch (e: any) {
      alert("Silme başarısız: " + e.message);
    }
  };

  const joinedDate = user?.created_at ? new Date(user.created_at).toLocaleDateString("tr-TR", { month: "long", year: "numeric" }) : "";

  return (
    <Layout title={user?.display_name || "Profil"}>
      {err && <div className="empty">{err}</div>}
      {user && (
        <>
          {user.banner_url ? (
            <div className="cover" style={{ backgroundImage: `url(${user.banner_url})`, backgroundSize: "cover", backgroundPosition: "center" }} />
          ) : (
            <div className="cover" />
          )}
          <div className="profile-head">
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start" }}>
              {user.avatar_url ? (
                <img src={user.avatar_url} alt="" className="avatar lg" style={{ objectFit: "cover", marginTop: -74 }} />
              ) : (
                <div className="avatar lg">{user.display_name[0]?.toUpperCase()}</div>
              )}
              <div style={{ display: "flex", gap: 8, marginTop: 12, alignItems: "center" }}>
                {isMe ? (
                  <>
                    <button className="btn-outline" onClick={() => setEditing(true)}>Profili düzenle</button>
                    <button className="btn-outline" onClick={doDelete} style={{ color: "var(--danger)", borderColor: "var(--danger)" }}>
                      Sil
                    </button>
                  </>
                ) : me && (
                  <>
                    {/* DM button */}
                    <button className="btn-outline" onClick={() => nav(`/messages/${user.user_id}`)} style={{ padding: "8px 12px" }} title="Mesaj gönder">
                      ✉️
                    </button>

                    {/* More menu */}
                    <div style={{ position: "relative" }}>
                      <button className="btn-outline" onClick={() => setShowUserMenu(!showUserMenu)} style={{ padding: "8px 12px" }}>
                        •••
                      </button>
                      {showUserMenu && (
                        <div className="tweet-menu" style={{ right: 0, top: "100%", minWidth: 180 }}>
                          <button className="tweet-menu-item" onClick={doMute}>
                            {isMuted ? "🔊 Sessizden çıkar" : "🔇 Sessize al"}
                          </button>
                          <button className="tweet-menu-item tweet-menu-danger" onClick={doBlock}>
                            {isBlocked ? "🔓 Engeli kaldır" : "🚫 Engelle"}
                          </button>
                        </div>
                      )}
                    </div>

                    {!isBlocked && (
                      amFollowing ? (
                        <button
                          className="btn-outline"
                          disabled={followBusy}
                          onClick={doUnfollow}
                          style={{ borderColor: "var(--danger)", color: "var(--danger)" }}
                        >
                          Takipten çık
                        </button>
                      ) : (
                        <button className="btn-primary" disabled={followBusy} onClick={doFollow}>
                          Takip et
                        </button>
                      )
                    )}
                  </>
                )}
              </div>
            </div>
            <div className="profile-name">
              {user.display_name}
              {user.is_verified && <span className="verified-badge" title="Doğrulanmış hesap">✓</span>}
            </div>
            <div className="profile-handle">@{user.username}</div>
            {user.bio && <div className="profile-bio">{user.bio}</div>}

            <div className="profile-meta">
              {user.location && (
                <span className="profile-meta-item">📍 {user.location}</span>
              )}
              {user.website && (
                <span className="profile-meta-item">
                  🔗 <a href={user.website.startsWith("http") ? user.website : `https://${user.website}`} target="_blank" rel="noopener noreferrer" style={{ color: "var(--accent)" }}>
                    {user.website.replace(/^https?:\/\//, "")}
                  </a>
                </span>
              )}
              {joinedDate && (
                <span className="profile-meta-item">📅 {joinedDate} tarihinde katıldı</span>
              )}
            </div>

            <div className="profile-stats">
              <div style={{ cursor: "pointer" }} onClick={() => setFollowList("following")}>
                <strong>{user.following_count ?? 0}</strong> Takip edilen
              </div>
              <div style={{ cursor: "pointer" }} onClick={() => setFollowList("followers")}>
                <strong>{user.followers_count ?? 0}</strong> Takipçi
              </div>
            </div>
          </div>

          {isBlocked && (
            <div className="empty" style={{ padding: 24, color: "var(--muted)" }}>
              @{user.username} engellenmiş. İçeriklerini göremezsin.
            </div>
          )}

          {!isBlocked && (
            <>
              {/* Pinned tweet */}
              {user.pinned_tweet && (
                <div style={{ borderBottom: "1px solid var(--border)" }}>
                  <div style={{ padding: "8px 16px", color: "var(--muted)", fontSize: 13, display: "flex", alignItems: "center", gap: 6 }}>
                    📌 Sabitlenmiş Gönderi
                  </div>
                  <TweetCard tweet={user.pinned_tweet} />
                </div>
              )}

              {tweets.length === 0 ? (
                <div className="empty">Henüz gönderi yok.</div>
              ) : tweets.map((t) => (
                <TweetCard
                  key={t.tweet_id}
                  tweet={t}
                  onDeleted={(id) => setTweets((prev) => prev.filter((tw) => tw.tweet_id !== id))}
                  onArchived={(id) => setTweets((prev) => prev.filter((tw) => tw.tweet_id !== id))}
                />
              ))}
            </>
          )}
        </>
      )}
      {followList && user && (
        <FollowListModal
          username={user.username}
          mode={followList}
          onClose={() => setFollowList(null)}
        />
      )}
      {editing && user && (
        <EditProfileModal
          user={user}
          onClose={() => setEditing(false)}
          onSaved={(u) => {
            setUser(u);
            if (isMe) setCurrentUser(u);
          }}
        />
      )}
    </Layout>
  );
}
