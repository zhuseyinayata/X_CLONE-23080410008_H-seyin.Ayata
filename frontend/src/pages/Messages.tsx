import { useEffect, useState, useRef } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import Layout from "../components/Layout";
import { api, Conversation, Message } from "../api";
import { getCurrentUser } from "../auth";

function ConversationList({ conversations, onSelect, selectedPeerId }: {
  conversations: Conversation[];
  onSelect: (c: Conversation) => void;
  selectedPeerId: string;
}) {
  return (
    <div className="dm-list">
      {conversations.length === 0 && (
        <div className="empty" style={{ padding: 24 }}>Henüz mesaj yok.</div>
      )}
      {conversations.map((c) => (
        <div
          key={c.peer_id}
          className={`dm-item ${c.peer_id === selectedPeerId ? "active" : ""}`}
          onClick={() => onSelect(c)}
        >
          <div className="avatar" style={{ width: 48, height: 48 }}>
            {c.peer_avatar_url ? (
              <img src={c.peer_avatar_url} alt="" style={{ width: 48, height: 48, borderRadius: "50%", objectFit: "cover" }} />
            ) : (
              (c.peer_display_name || "?")[0].toUpperCase()
            )}
          </div>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: "flex", justifyContent: "space-between" }}>
              <span style={{ fontWeight: 700 }}>{c.peer_display_name}</span>
              <span className="small">{c.last_message_at ? new Date(c.last_message_at).toLocaleDateString("tr") : ""}</span>
            </div>
            <div style={{ color: "var(--muted)", fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              @{c.peer_username} · {c.last_message}
            </div>
          </div>
          {c.unread_count > 0 && (
            <span className="dm-unread-badge">{c.unread_count}</span>
          )}
        </div>
      ))}
    </div>
  );
}

function ChatView({ peerId, peerUsername, peerDisplayName }: {
  peerId: string;
  peerUsername: string;
  peerDisplayName: string;
}) {
  const me = getCurrentUser();
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const load = async () => {
    if (!me) return;
    try {
      const msgs = await api.getMessages(me.user_id, peerId);
      setMessages(msgs.reverse());
    } catch { /* ignore */ }
  };

  useEffect(() => {
    load();
    const id = setInterval(load, 3000);
    return () => clearInterval(id);
  }, [peerId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const send = async () => {
    if (!me || !text.trim()) return;
    setSending(true);
    try {
      await api.sendMessage(me.user_id, peerId, text.trim());
      setText("");
      await load();
    } catch (e: any) {
      alert("Mesaj gönderilemedi: " + e.message);
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="dm-chat">
      <div className="dm-chat-header">
        <Link to={`/u/${peerUsername}`} style={{ fontWeight: 700, color: "var(--text)" }}>
          {peerDisplayName}
        </Link>
        <span style={{ color: "var(--muted)", fontSize: 13 }}>@{peerUsername}</span>
      </div>
      <div className="dm-messages">
        {messages.map((m) => (
          <div key={m.message_id} className={`dm-msg ${m.sender_id === me?.user_id ? "sent" : "received"}`}>
            <div className="dm-msg-bubble">{m.content}</div>
            <div className="dm-msg-time">{new Date(m.created_at).toLocaleTimeString("tr", { hour: "2-digit", minute: "2-digit" })}</div>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
      <div className="dm-input-wrap">
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder="Mesaj yaz..."
          maxLength={1000}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
        />
        <button className="btn-primary" disabled={sending || !text.trim()} onClick={send}>
          Gönder
        </button>
      </div>
    </div>
  );
}

export default function Messages() {
  const me = getCurrentUser();
  const navigate = useNavigate();
  const { peerId: urlPeerId } = useParams();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [selectedConv, setSelectedConv] = useState<Conversation | null>(null);
  const [newDmUser, setNewDmUser] = useState("");
  const [showNewDm, setShowNewDm] = useState(false);

  useEffect(() => {
    if (!me) { navigate("/login"); return; }
    const load = async () => {
      try {
        const convs = await api.getConversations(me.user_id);
        setConversations(convs);
        if (urlPeerId && !selectedConv) {
          const found = convs.find((c: Conversation) => c.peer_id === urlPeerId);
          if (found) setSelectedConv(found);
        }
      } catch { /* ignore */ }
    };
    load();
    const id = setInterval(load, 5000);
    return () => clearInterval(id);
  }, [urlPeerId]);

  const startNewDm = async () => {
    if (!me || !newDmUser.trim()) return;
    try {
      const user = await api.getUser(newDmUser.trim());
      setSelectedConv({
        peer_id: user.user_id,
        peer_username: user.username,
        peer_display_name: user.display_name,
        peer_avatar_url: user.avatar_url,
        last_message: "",
        last_message_at: "",
        unread_count: 0,
      });
      setShowNewDm(false);
      setNewDmUser("");
    } catch {
      alert("Kullanıcı bulunamadı");
    }
  };

  if (!me) return null;

  return (
    <Layout title="Mesajlar">
      <div className="dm-container">
        <div className="dm-sidebar">
          <div className="dm-sidebar-header">
            <h3>Mesajlar</h3>
            <button className="btn-primary" style={{ padding: "6px 14px", fontSize: 13 }} onClick={() => setShowNewDm(true)}>
              Yeni
            </button>
          </div>
          {showNewDm && (
            <div style={{ padding: "8px 12px", borderBottom: "1px solid var(--border)" }}>
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  value={newDmUser}
                  onChange={(e) => setNewDmUser(e.target.value)}
                  placeholder="Kullanıcı adı"
                  style={{ flex: 1, padding: 8, borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)" }}
                  onKeyDown={(e) => { if (e.key === "Enter") startNewDm(); }}
                  autoFocus
                />
                <button className="btn-primary" style={{ padding: "6px 12px", fontSize: 13 }} onClick={startNewDm}>Başlat</button>
              </div>
            </div>
          )}
          <ConversationList
            conversations={conversations}
            selectedPeerId={selectedConv?.peer_id || ""}
            onSelect={setSelectedConv}
          />
        </div>
        <div className="dm-main">
          {selectedConv ? (
            <ChatView
              peerId={selectedConv.peer_id}
              peerUsername={selectedConv.peer_username}
              peerDisplayName={selectedConv.peer_display_name}
            />
          ) : (
            <div className="dm-empty">
              <h2>Mesajlarını seç</h2>
              <p>Mevcut sohbetlerden birini seç veya yeni bir sohbet başlat.</p>
            </div>
          )}
        </div>
      </div>
    </Layout>
  );
}
