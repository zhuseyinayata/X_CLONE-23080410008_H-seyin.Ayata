import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { Tweet, api } from "../api";
import { getCurrentUser } from "../auth";

type Reply = {
  reply_id: string;
  author_id: string;
  author_username: string;
  author_display_name: string;
  content: string;
  created_at: string;
};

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

export default function TweetDetailModal({
  tweet,
  onClose,
  onTweetUpdated,
}: {
  tweet: Tweet;
  onClose: () => void;
  onTweetUpdated?: (t: Tweet) => void;
}) {
  const me = getCurrentUser();
  const [replies, setReplies] = useState<Reply[]>([]);
  const [replyText, setReplyText] = useState("");
  const [replyBusy, setReplyBusy] = useState(false);
  const [likes, setLikes] = useState(tweet.like_count);
  const [liked, setLiked] = useState(false);
  const [repostCount, setRepostCount] = useState(tweet.repost_count ?? 0);
  const [reposted, setReposted] = useState(false);
  const [replyCount, setReplyCount] = useState(tweet.reply_count ?? 0);
  const [bookmarked, setBookmarked] = useState(false);

  useEffect(() => {
    api.getReplies(tweet.tweet_id).then(setReplies).catch(() => {});
  }, [tweet.tweet_id]);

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
    } catch { /* already reposted */ }
  };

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

  const submitReply = async () => {
    if (!me || !replyText.trim()) return;
    setReplyBusy(true);
    try {
      const r = await api.createReply(tweet.tweet_id, me.user_id, replyText.trim());
      setReplies((prev) => [r, ...prev]);
      setReplyText("");
      setReplyCount((c) => c + 1);
    } catch { /* ignore */ }
    finally { setReplyBusy(false); }
  };

  const time = tweet.created_at ? new Date(tweet.created_at).toLocaleString("tr-TR", {
    year: "numeric", month: "long", day: "numeric",
    hour: "2-digit", minute: "2-digit",
  }) : "";

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="tweet-detail-modal" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="tweet-detail-header">
          <button className="tweet-detail-close" onClick={onClose}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor">
              <path d="M10.59 12L4.54 5.96l1.42-1.42L12 10.59l6.04-6.05 1.42 1.42L13.41 12l6.05 6.04-1.42 1.42L12 13.41l-6.04 6.05-1.42-1.42L10.59 12z" />
            </svg>
          </button>
          <span className="tweet-detail-header-title">Gönderi</span>
        </div>

        {/* Tweet content */}
        <div className="tweet-detail-body">
          <div className="tweet-detail-author">
            <div className="avatar">{(tweet.author_display_name || "?")[0].toUpperCase()}</div>
            <div>
              <Link to={`/u/${tweet.author_username}`} className="tweet-detail-name" onClick={onClose}>
                {tweet.author_display_name}
              </Link>
              <div className="tweet-detail-handle">@{tweet.author_username}</div>
            </div>
          </div>

          <div className="tweet-detail-content">{renderContent(tweet.content)}</div>

          {tweet.image_url && (
            /\.(mp4|webm|mov)$/i.test(tweet.image_url) ? (
              <video src={tweet.image_url} controls playsInline className="tweet-detail-media" />
            ) : (
              <img src={tweet.image_url} alt="" className="tweet-detail-media" />
            )
          )}

          <div className="tweet-detail-time">{time}</div>

          {/* Stats */}
          <div className="tweet-detail-stats">
            <span><strong>{repostCount}</strong> Yeniden paylaşım</span>
            <span><strong>{likes}</strong> Beğeni</span>
            <span><strong>{replyCount}</strong> Yanıt</span>
          </div>

          {/* Actions */}
          <div className="tweet-detail-actions">
            <button className="tweet-action" style={liked ? { color: "var(--danger)" } : undefined} onClick={onLike}>
              {liked ? "❤️" : "🤍"}
            </button>
            <button className="tweet-action" style={reposted ? { color: "rgb(0,186,124)" } : undefined} onClick={onRepost}>
              🔁
            </button>
            <button className="tweet-action" style={bookmarked ? { color: "var(--accent)" } : undefined} onClick={onBookmark}>
              {bookmarked ? "🔖" : "📤"}
            </button>
          </div>

          {/* Reply composer */}
          {me && (
            <div className="tweet-detail-reply-compose">
              <div className="avatar" style={{ width: 36, height: 36, fontSize: 14 }}>
                {me.display_name[0]?.toUpperCase()}
              </div>
              <input
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Yanıtını yaz..."
                maxLength={280}
                onKeyDown={(e) => { if (e.key === "Enter") submitReply(); }}
                className="tweet-detail-reply-input"
              />
              <button
                className="btn-primary"
                disabled={replyBusy || !replyText.trim()}
                onClick={submitReply}
                style={{ borderRadius: 9999, padding: "8px 18px", fontSize: 14 }}
              >
                Yanıtla
              </button>
            </div>
          )}

          {/* Replies */}
          <div className="tweet-detail-replies">
            {replies.length === 0 && (
              <div style={{ color: "var(--muted)", fontSize: 14, padding: "16px 0", textAlign: "center" }}>
                Henüz yanıt yok.
              </div>
            )}
            {replies.map((r) => (
              <div key={r.reply_id} className="tweet-detail-reply">
                <div className="avatar" style={{ width: 36, height: 36, fontSize: 14 }}>
                  {(r.author_display_name || "?")[0].toUpperCase()}
                </div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 14, display: "flex", gap: 6 }}>
                    <Link to={`/u/${r.author_username}`} style={{ fontWeight: 700, color: "inherit" }} onClick={onClose}>
                      {r.author_display_name}
                    </Link>
                    <span style={{ color: "var(--muted)" }}>@{r.author_username}</span>
                    <span style={{ color: "var(--muted)" }}>·</span>
                    <span style={{ color: "var(--muted)", fontSize: 12 }}>
                      {r.created_at ? new Date(r.created_at).toLocaleString("tr-TR", { hour: "2-digit", minute: "2-digit" }) : ""}
                    </span>
                  </div>
                  <div style={{ fontSize: 15, marginTop: 2 }}>{renderContent(r.content)}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
