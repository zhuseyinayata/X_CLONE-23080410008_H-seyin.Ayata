import { Link } from "react-router-dom";
import { Tweet, api } from "../api";
import { useState, useRef, useEffect } from "react";
import { getCurrentUser } from "../auth";
import TweetDetailModal from "./TweetDetailModal";

function renderContent(text: string) {
  const parts = text.split(/([@#]\w+)/u);
  return parts.map((p, i) => {
    if (p.startsWith("#") && p.length > 1) {
      return <Link key={i} to={`/hashtag/${p.slice(1)}`} style={{ color: "var(--accent)" }}>{p}</Link>;
    }
    if (p.startsWith("@") && p.length > 1) {
      return <Link key={i} to={`/u/${p.slice(1)}`} style={{ color: "var(--accent)" }}>{p}</Link>;
    }
    return <span key={i}>{p}</span>;
  });
}

type Reply = {
  reply_id: string;
  author_id: string;
  author_username: string;
  author_display_name: string;
  content: string;
  created_at: string;
};

function PollDisplay({ tweet }: { tweet: Tweet }) {
  const me = getCurrentUser();
  const [poll, setPoll] = useState(tweet.poll);
  const [voted, setVoted] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (me && tweet.poll) {
      api.getPoll(tweet.tweet_id, me.user_id).then((p) => {
        setPoll(p);
        setVoted(p.voted ?? null);
      }).catch(() => {});
    }
  }, [tweet.tweet_id]);

  if (!poll) return null;

  const total = poll.total_votes || 0;
  const ended = poll.ends_at ? new Date(poll.ends_at) < new Date() : false;
  const hasVoted = voted !== null;

  const vote = async (idx: number) => {
    if (!me || hasVoted || ended || loading) return;
    setLoading(true);
    try {
      const res = await api.votePoll(tweet.tweet_id, me.user_id, idx);
      setPoll({ ...poll, votes: res.votes, total_votes: res.total_votes });
      setVoted(idx);
    } catch (e: any) {
      if (e.message.includes("409")) alert("Zaten oy kullandın");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="poll-container">
      {poll.options.map((opt, i) => {
        const count = poll.votes[String(i)] || 0;
        const pct = total > 0 ? Math.round((count / total) * 100) : 0;
        const isMyVote = voted === i;

        return (
          <div
            key={i}
            className={`poll-option ${hasVoted || ended ? "voted" : "clickable"} ${isMyVote ? "my-vote" : ""}`}
            onClick={() => !hasVoted && !ended && vote(i)}
          >
            {(hasVoted || ended) && (
              <div className="poll-bar" style={{ width: `${pct}%` }} />
            )}
            <span className="poll-option-text">{opt}</span>
            {(hasVoted || ended) && <span className="poll-option-pct">{pct}%</span>}
          </div>
        );
      })}
      <div className="poll-footer">
        {total} oy · {ended ? "Anket sona erdi" : `${poll.ends_at ? new Date(poll.ends_at).toLocaleDateString("tr") : ""} tarihine kadar`}
      </div>
    </div>
  );
}

function QuoteTweetDisplay({ quote }: { quote: NonNullable<Tweet["quote_tweet"]> }) {
  return (
    <div className="quote-tweet">
      <div style={{ display: "flex", alignItems: "center", gap: 6, marginBottom: 4 }}>
        <div className="avatar" style={{ width: 20, height: 20, fontSize: 10 }}>
          {(quote.author_display_name || "?")[0].toUpperCase()}
        </div>
        <Link to={`/u/${quote.author_username}`} style={{ fontWeight: 700, fontSize: 13, color: "var(--text)" }}>
          {quote.author_display_name}
        </Link>
        <span style={{ color: "var(--muted)", fontSize: 13 }}>@{quote.author_username}</span>
      </div>
      <div style={{ fontSize: 14 }}>{renderContent(quote.content)}</div>
      {quote.image_url && (
        <img src={quote.image_url} alt="" style={{ maxWidth: "100%", borderRadius: 12, marginTop: 8, maxHeight: 200 }} />
      )}
    </div>
  );
}

export default function TweetCard({
  tweet,
  onDeleted,
  onArchived,
}: {
  tweet: Tweet;
  onDeleted?: (tweet_id: string) => void;
  onArchived?: (tweet_id: string) => void;
}) {
  const me = getCurrentUser();
  const isOwner = me && me.user_id === tweet.author_id;

  const [content, setContent] = useState(tweet.content);
  const [likes, setLikes] = useState(tweet.like_count);
  const [liked, setLiked] = useState(false);
  const [repostCount, setRepostCount] = useState(tweet.repost_count ?? 0);
  const [reposted, setReposted] = useState(false);
  const [replyCount, setReplyCount] = useState(tweet.reply_count ?? 0);
  const [showReplies, setShowReplies] = useState(false);
  const [replies, setReplies] = useState<Reply[]>([]);
  const [replyText, setReplyText] = useState("");
  const [replyBusy, setReplyBusy] = useState(false);
  const [bookmarked, setBookmarked] = useState(false);

  // Menu state
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  // Edit state
  const [editing, setEditing] = useState(false);
  const [editText, setEditText] = useState(content);
  const [editBusy, setEditBusy] = useState(false);

  // Detail modal
  const [showDetail, setShowDetail] = useState(false);

  // Close menu on outside click
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    if (menuOpen) document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, [menuOpen]);

  const onBookmark = async () => {
    if (!me) return;
    try {
      if (bookmarked) {
        await api.removeBookmark(me.user_id, tweet.tweet_id);
        setBookmarked(false);
      } else {
        await api.addBookmark(me.user_id, tweet.tweet_id);
        setBookmarked(true);
      }
    } catch { /* ignore */ }
  };

  const onLike = async () => {
    const res = await api.like(tweet.tweet_id, me?.user_id);
    setLikes(res.like_count);
    setLiked(true);
  };

  const onRepost = async () => {
    if (!me || reposted) return;
    try {
      const res = await api.repost(tweet.tweet_id, me.user_id);
      setRepostCount(res.repost_count);
      setReposted(true);
    } catch {
      alert("Zaten yeniden paylaştın.");
    }
  };

  const toggleReplies = async () => {
    if (!showReplies) {
      try {
        const res = await api.getReplies(tweet.tweet_id);
        setReplies(res);
      } catch { /* ignore */ }
    }
    setShowReplies(!showReplies);
  };

  const submitReply = async () => {
    if (!me || !replyText.trim()) return;
    setReplyBusy(true);
    try {
      const r = await api.createReply(tweet.tweet_id, me.user_id, replyText.trim());
      setReplies((prev) => [r, ...prev]);
      setReplyText("");
      setReplyCount((c) => c + 1);
    } catch (e: any) {
      alert("Yorum gönderilemedi: " + e.message);
    } finally {
      setReplyBusy(false);
    }
  };

  const handleEdit = () => {
    setMenuOpen(false);
    setEditText(content);
    setEditing(true);
  };

  const saveEdit = async () => {
    if (!me || !editText.trim()) return;
    setEditBusy(true);
    try {
      await api.editTweet(tweet.tweet_id, me.user_id, editText.trim());
      setContent(editText.trim());
      setEditing(false);
    } catch (e: any) {
      alert("Düzenleme başarısız: " + e.message);
    } finally {
      setEditBusy(false);
    }
  };

  const handleDelete = async () => {
    setMenuOpen(false);
    if (!me) return;
    if (!confirm("Bu gönderiyi silmek istediğine emin misin? Bu işlem geri alınamaz.")) return;
    try {
      await api.deleteTweet(tweet.tweet_id, me.user_id);
      onDeleted?.(tweet.tweet_id);
    } catch (e: any) {
      alert("Silme başarısız: " + e.message);
    }
  };

  const handleArchive = async () => {
    setMenuOpen(false);
    if (!me) return;
    try {
      await api.archiveTweet(tweet.tweet_id, me.user_id);
      onArchived?.(tweet.tweet_id);
    } catch (e: any) {
      alert("Arşivleme başarısız: " + e.message);
    }
  };

  const handlePin = async () => {
    setMenuOpen(false);
    if (!me) return;
    try {
      await api.pinTweet(me.user_id, tweet.tweet_id);
      alert("Gönderi sabitlendi!");
    } catch (e: any) {
      alert("Sabitleme başarısız: " + e.message);
    }
  };

  const time = tweet.created_at ? new Date(tweet.created_at).toLocaleString() : "";

  return (
    <>
      <div className="tweet">
        <div
          className="avatar"
          style={{ cursor: "pointer" }}
          onClick={() => setShowDetail(true)}
        >
          {(tweet.author_display_name || "?")[0].toUpperCase()}
        </div>
        <div className="tweet-body">
          <div className="tweet-head">
            <Link to={`/u/${tweet.author_username}`} className="tweet-name">
              {tweet.author_display_name}
            </Link>
            <span className="tweet-handle">@{tweet.author_username}</span>
            <span className="tweet-time">· {time}</span>

            {isOwner && (
              <div className="tweet-menu-wrap" ref={menuRef}>
                <button
                  className="tweet-menu-btn"
                  onClick={(e) => { e.stopPropagation(); setMenuOpen(!menuOpen); }}
                >
                  •••
                </button>
                {menuOpen && (
                  <div className="tweet-menu">
                    <button className="tweet-menu-item" onClick={handlePin}>
                      <span className="tweet-menu-icon">📌</span> Sabitle
                    </button>
                    <button className="tweet-menu-item" onClick={handleEdit}>
                      <span className="tweet-menu-icon">✏️</span> Düzenle
                    </button>
                    <button className="tweet-menu-item" onClick={handleArchive}>
                      <span className="tweet-menu-icon">📦</span> Arşivle
                    </button>
                    <button className="tweet-menu-item tweet-menu-danger" onClick={handleDelete}>
                      <span className="tweet-menu-icon">🗑️</span> Sil
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {editing ? (
            <div className="tweet-edit">
              <textarea
                className="tweet-edit-textarea"
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                maxLength={280}
                autoFocus
              />
              <div className="tweet-edit-footer">
                <span className="composer-count">{editText.length}/280</span>
                <div style={{ display: "flex", gap: 8 }}>
                  <button className="btn-outline" onClick={() => setEditing(false)} style={{ borderRadius: 9999, padding: "6px 16px", fontSize: 13 }}>
                    İptal
                  </button>
                  <button
                    className="btn-primary"
                    disabled={editBusy || !editText.trim() || editText.trim() === content}
                    onClick={saveEdit}
                    style={{ borderRadius: 9999, padding: "6px 16px", fontSize: 13 }}
                  >
                    {editBusy ? "Kaydediliyor..." : "Kaydet"}
                  </button>
                </div>
              </div>
            </div>
          ) : (
            <div
              className="tweet-content"
              style={{ cursor: "pointer" }}
              onClick={() => setShowDetail(true)}
            >
              {renderContent(content)}
            </div>
          )}

          {tweet.image_url && !editing && (
            <div style={{ cursor: "pointer" }} onClick={() => setShowDetail(true)}>
              {/\.(mp4|webm|mov)$/i.test(tweet.image_url) || (tweet.image_url.startsWith("data:video")) ? (
                <video
                  src={tweet.image_url}
                  controls
                  playsInline
                  style={{ marginTop: 10, maxWidth: "100%", borderRadius: 16, border: "1px solid var(--border)" }}
                />
              ) : (
                <img src={tweet.image_url} alt="" style={{ marginTop: 10, maxWidth: "100%", borderRadius: 16, border: "1px solid var(--border)" }} />
              )}
            </div>
          )}

          {/* Poll */}
          {tweet.poll && <PollDisplay tweet={tweet} />}

          {/* Quote tweet */}
          {tweet.quote_tweet && <QuoteTweetDisplay quote={tweet.quote_tweet} />}

          <div className="tweet-actions">
            <button className="tweet-action" onClick={toggleReplies} style={showReplies ? { color: "var(--accent)" } : undefined}>
              💬 {replyCount}
            </button>
            <button className="tweet-action" onClick={onRepost} style={reposted ? { color: "rgb(0, 186, 124)" } : undefined}>
              🔁 {repostCount}
            </button>
            <button className="tweet-action" onClick={onLike} style={liked ? { color: "var(--danger)" } : undefined}>
              {liked ? "❤️" : "🤍"} {likes}
            </button>
            <button className="tweet-action" onClick={onBookmark} style={bookmarked ? { color: "var(--accent)" } : undefined}>
              {bookmarked ? "🔖" : "📤"}
            </button>
          </div>

          {showReplies && (
            <div style={{ marginTop: 12, borderTop: "1px solid var(--border)", paddingTop: 12 }}>
              {me && (
                <div style={{ display: "flex", gap: 8, marginBottom: 12 }}>
                  <input
                    value={replyText}
                    onChange={(e) => setReplyText(e.target.value)}
                    placeholder="Yanıtını yaz..."
                    maxLength={280}
                    onKeyDown={(e) => { if (e.key === "Enter") submitReply(); }}
                    style={{
                      flex: 1, padding: 10, borderRadius: 20,
                      border: "1px solid var(--border)", background: "var(--bg)",
                      color: "var(--text)", fontSize: 14,
                    }}
                  />
                  <button
                    className="btn-primary"
                    disabled={replyBusy || !replyText.trim()}
                    onClick={submitReply}
                    style={{ borderRadius: 20, padding: "8px 16px", fontSize: 14 }}
                  >
                    Yanıtla
                  </button>
                </div>
              )}
              {replies.length === 0 && <div style={{ color: "var(--muted)", fontSize: 14 }}>Henüz yorum yok.</div>}
              {replies.map((r) => (
                <div key={r.reply_id} style={{ display: "flex", gap: 8, padding: "8px 0", borderBottom: "1px solid var(--border)" }}>
                  <div className="avatar" style={{ width: 32, height: 32, fontSize: 14 }}>
                    {(r.author_display_name || "?")[0].toUpperCase()}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontSize: 14 }}>
                      <Link to={`/u/${r.author_username}`} style={{ fontWeight: 700, color: "inherit", textDecoration: "none" }}>
                        {r.author_display_name}
                      </Link>
                      <span style={{ color: "var(--muted)", marginLeft: 6 }}>@{r.author_username}</span>
                    </div>
                    <div style={{ fontSize: 14, marginTop: 2 }}>{renderContent(r.content)}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {showDetail && (
        <TweetDetailModal
          tweet={{ ...tweet, content, like_count: likes, reply_count: replyCount, repost_count: repostCount }}
          onClose={() => setShowDetail(false)}
        />
      )}
    </>
  );
}
