import { useRef, useState } from "react";
import { api, Tweet } from "../api";
import { getCurrentUser } from "../auth";

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(file);
  });
}

export default function Composer({ onPost }: { onPost: (t: Tweet) => void }) {
  const user = getCurrentUser();
  const [text, setText] = useState("");
  const [image, setImage] = useState("");
  const [mediaType, setMediaType] = useState<"image" | "video">("image");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Poll state
  const [showPoll, setShowPoll] = useState(false);
  const [pollOptions, setPollOptions] = useState(["", ""]);
  const [pollDuration, setPollDuration] = useState(24);

  if (!user) return null;

  const pickFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const maxSize = f.type.startsWith("video/") ? 10 * 1024 * 1024 : 2 * 1024 * 1024;
    if (f.size > maxSize) {
      alert(f.type.startsWith("video/") ? "Video çok büyük (maks. 10MB)" : "Resim çok büyük (maks. 2MB)");
      return;
    }
    setMediaType(f.type.startsWith("video/") ? "video" : "image");
    setImage(await readFileAsDataUrl(f));
  };

  const updatePollOption = (idx: number, val: string) => {
    const opts = [...pollOptions];
    opts[idx] = val;
    setPollOptions(opts);
  };

  const addPollOption = () => {
    if (pollOptions.length < 4) setPollOptions([...pollOptions, ""]);
  };

  const removePollOption = (idx: number) => {
    if (pollOptions.length > 2) setPollOptions(pollOptions.filter((_, i) => i !== idx));
  };

  const submit = async () => {
    if (!text.trim() && !image) return;
    setBusy(true);
    try {
      const validPoll = showPoll && pollOptions.filter((o) => o.trim()).length >= 2;
      const t = await api.createTweet(
        user.user_id,
        text.trim() || " ",
        image || undefined,
        undefined,
        validPoll ? pollOptions.filter((o) => o.trim()) : undefined,
        validPoll ? pollDuration : undefined,
      );
      onPost(t);
      setText("");
      setImage("");
      setMediaType("image");
      setShowPoll(false);
      setPollOptions(["", ""]);
      if (fileRef.current) fileRef.current.value = "";
    } catch (e: any) {
      alert(e.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="composer">
      {user.avatar_url ? (
        <img className="avatar" src={user.avatar_url} alt="" />
      ) : (
        <div className="avatar">{user.display_name[0]?.toUpperCase()}</div>
      )}
      <div style={{ flex: 1 }}>
        <textarea
          placeholder="Neler oluyor?!"
          value={text}
          maxLength={280}
          onChange={(e) => setText(e.target.value)}
        />
        {image && (
          <div style={{ position: "relative", marginTop: 8 }}>
            {mediaType === "video" ? (
              <video src={image} controls playsInline style={{ maxWidth: "100%", borderRadius: 16, border: "1px solid var(--border)" }} />
            ) : (
              <img src={image} alt="" style={{ maxWidth: "100%", borderRadius: 16, border: "1px solid var(--border)" }} />
            )}
            <button
              onClick={() => { setImage(""); setMediaType("image"); }}
              style={{ position: "absolute", top: 8, right: 8, background: "rgba(0,0,0,.7)", border: "none", color: "#fff", borderRadius: 9999, width: 32, height: 32 }}
            >✕</button>
          </div>
        )}

        {/* Poll creator */}
        {showPoll && (
          <div className="poll-creator">
            {pollOptions.map((opt, i) => (
              <div key={i} style={{ display: "flex", gap: 8, marginBottom: 8 }}>
                <input
                  value={opt}
                  onChange={(e) => updatePollOption(i, e.target.value)}
                  placeholder={`Seçenek ${i + 1}`}
                  maxLength={50}
                  style={{
                    flex: 1, padding: 10, borderRadius: 8,
                    border: "1px solid var(--border)", background: "var(--bg)",
                    color: "var(--text)", fontSize: 14,
                  }}
                />
                {pollOptions.length > 2 && (
                  <button
                    onClick={() => removePollOption(i)}
                    style={{ background: "none", border: "none", color: "var(--muted)", cursor: "pointer", fontSize: 18 }}
                  >✕</button>
                )}
              </div>
            ))}
            {pollOptions.length < 4 && (
              <button
                className="btn-outline"
                onClick={addPollOption}
                style={{ width: "100%", padding: 8, fontSize: 13, marginBottom: 8 }}
              >
                + Seçenek ekle
              </button>
            )}
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <span style={{ color: "var(--muted)", fontSize: 13 }}>Süre:</span>
              <select
                value={pollDuration}
                onChange={(e) => setPollDuration(Number(e.target.value))}
                style={{ padding: 6, borderRadius: 8, border: "1px solid var(--border)", background: "var(--bg)", color: "var(--text)" }}
              >
                <option value={1}>1 saat</option>
                <option value={6}>6 saat</option>
                <option value={12}>12 saat</option>
                <option value={24}>1 gün</option>
                <option value={72}>3 gün</option>
                <option value={168}>7 gün</option>
              </select>
              <button
                onClick={() => { setShowPoll(false); setPollOptions(["", ""]); }}
                style={{ marginLeft: "auto", background: "none", border: "none", color: "var(--danger)", cursor: "pointer", fontSize: 13 }}
              >
                Anketi kaldır
              </button>
            </div>
          </div>
        )}

        <div className="composer-actions">
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <label style={{ color: "var(--accent)", cursor: "pointer", fontSize: 18 }}>
              🖼️
              <input ref={fileRef} type="file" accept="image/*,video/*" onChange={pickFile} style={{ display: "none" }} />
            </label>
            <button
              onClick={() => setShowPoll(!showPoll)}
              style={{ background: "none", border: "none", color: showPoll ? "var(--accent)" : "var(--muted)", cursor: "pointer", fontSize: 18 }}
              title="Anket ekle"
            >
              📊
            </button>
            <span className="composer-count">{text.length}/280</span>
          </div>
          <button className="btn-primary" disabled={busy || (!text.trim() && !image)} onClick={submit}>
            Gönder
          </button>
        </div>
      </div>
    </div>
  );
}
