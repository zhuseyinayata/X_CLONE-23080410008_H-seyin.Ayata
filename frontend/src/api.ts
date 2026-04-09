const API_URL = (import.meta as any).env?.VITE_API_URL || "http://localhost:3000";

async function req(path: string, opts: RequestInit = {}) {
  const res = await fetch(`${API_URL}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...opts,
  });
  if (!res.ok) {
    const txt = await res.text();
    throw new Error(`${res.status}: ${txt}`);
  }
  return res.json();
}

export const api = {
  health: () => req("/health"),
  register: (data: { username: string; email: string; password: string; display_name: string; bio?: string; date_of_birth?: string; avatar_url?: string }) =>
    req("/register", { method: "POST", body: JSON.stringify(data) }),
  login: (data: { login: string; password: string }) =>
    req("/login", { method: "POST", body: JSON.stringify(data) }),
  verifyEmail: (data: { email: string; code: string }) =>
    req("/verify-email", { method: "POST", body: JSON.stringify(data) }),
  resendVerification: (data: { email: string }) =>
    req("/resend-verification", { method: "POST", body: JSON.stringify(data) }),
  getUser: (username: string) => req(`/users/${username}`),
  updateUser: (username: string, data: { display_name?: string; bio?: string; avatar_url?: string; banner_url?: string; location?: string; website?: string }) =>
    req(`/users/${username}`, { method: "PATCH", body: JSON.stringify(data) }),
  deleteUser: async (username: string) => {
    const res = await fetch(`${API_URL}/users/${username}`, { method: "DELETE" });
    if (!res.ok) throw new Error(`${res.status}`);
  },
  userTweets: (username: string) => req(`/users/${username}/tweets`).then(r => r.tweets ?? r),
  timeline: (user_id: string) => req(`/timeline/${user_id}`).then(r => r.tweets ?? r),
  createTweet: (user_id: string, content: string, image_url?: string, quote_tweet_id?: string, poll_options?: string[], poll_duration_hours?: number) =>
    req("/tweets", { method: "POST", body: JSON.stringify({ user_id, content, image_url: image_url || "", quote_tweet_id: quote_tweet_id || "", poll_options, poll_duration_hours }) }),
  follow: (follower_id: string, followee_id: string) =>
    req("/follow", { method: "POST", body: JSON.stringify({ follower_id, followee_id }) }),
  unfollow: (follower_id: string, followee_id: string) =>
    req("/follow", { method: "DELETE", body: JSON.stringify({ follower_id, followee_id }) }),
  isFollowing: (username: string, target: string): Promise<{ following: boolean }> =>
    req(`/users/${username}/is-following/${target}`),
  like: (tweet_id: string, liker_id?: string) =>
    req(`/tweets/${tweet_id}/like${liker_id ? `?liker_id=${liker_id}` : ""}`, { method: "POST" }),
  notifications: (user_id: string) => req(`/notifications/${user_id}`),
  unreadCount: (user_id: string): Promise<{ count: number }> => req(`/notifications/${user_id}/unread-count`),
  readAllNotifications: (user_id: string) => req(`/notifications/${user_id}/read-all`, { method: "POST" }),
  getReplies: (tweet_id: string) => req(`/tweets/${tweet_id}/replies`),
  createReply: (tweet_id: string, user_id: string, content: string) =>
    req(`/tweets/${tweet_id}/replies`, { method: "POST", body: JSON.stringify({ user_id, content }) }),
  repost: (tweet_id: string, user_id: string) =>
    req(`/tweets/${tweet_id}/repost`, { method: "POST", body: JSON.stringify({ user_id }) }),
  addBookmark: (user_id: string, tweet_id: string) =>
    req("/bookmarks", { method: "POST", body: JSON.stringify({ user_id, tweet_id }) }),
  removeBookmark: (user_id: string, tweet_id: string) =>
    req("/bookmarks", { method: "DELETE", body: JSON.stringify({ user_id, tweet_id }) }),
  listBookmarks: (user_id: string): Promise<Tweet[]> => req(`/bookmarks/${user_id}`),
  isBookmarked: (user_id: string, tweet_id: string): Promise<{ bookmarked: boolean }> =>
    req(`/bookmarks/${user_id}/${tweet_id}`),
  followers: (username: string): Promise<User[]> => req(`/users/${username}/followers`),
  following: (username: string): Promise<User[]> => req(`/users/${username}/following`),
  hashtag: (tag: string, date?: string) =>
    req(`/hashtags/${encodeURIComponent(tag)}${date ? `?date=${date}` : ""}`),
  // tweet operations
  getTweet: (tweet_id: string): Promise<Tweet> => req(`/tweets/${tweet_id}`),
  editTweet: (tweet_id: string, user_id: string, content: string) =>
    req(`/tweets/${tweet_id}`, { method: "PATCH", body: JSON.stringify({ user_id, content }) }),
  deleteTweet: async (tweet_id: string, user_id: string) => {
    const res = await fetch(`${API_URL}/tweets/${tweet_id}?user_id=${user_id}`, { method: "DELETE" });
    if (!res.ok) throw new Error(`${res.status}`);
    return res.json();
  },
  archiveTweet: (tweet_id: string, user_id: string) =>
    req(`/tweets/${tweet_id}/archive`, { method: "POST", body: JSON.stringify({ user_id }) }),
  unarchiveTweet: (tweet_id: string, user_id: string) =>
    req(`/tweets/${tweet_id}/unarchive`, { method: "POST", body: JSON.stringify({ user_id }) }),
  listArchived: (user_id: string): Promise<Tweet[]> => req(`/archive/${user_id}`),
  // 2FA / settings
  getSettings: (user_id: string) => req(`/settings/${user_id}`),
  toggleTwoFactor: (user_id: string, enabled: boolean) =>
    req("/settings/two-factor", { method: "POST", body: JSON.stringify({ user_id, enabled }) }),
  verify2fa: (user_id: string, code: string) =>
    req("/login/verify-2fa", { method: "POST", body: JSON.stringify({ user_id, code }) }),
  // DM
  sendMessage: (sender_id: string, receiver_id: string, content: string, image_url?: string) =>
    req("/messages", { method: "POST", body: JSON.stringify({ sender_id, receiver_id, content, image_url: image_url || "" }) }),
  getConversations: (user_id: string) => req(`/conversations/${user_id}`),
  getMessages: (user_id: string, peer_id: string) => req(`/messages/${user_id}/${peer_id}`),
  dmUnreadTotal: (user_id: string): Promise<{ count: number }> => req(`/dm-unread/${user_id}`),
  // Block / Mute
  block: (user_id: string, target_id: string) =>
    req("/block", { method: "POST", body: JSON.stringify({ user_id, target_id }) }),
  unblock: (user_id: string, target_id: string) =>
    req("/block", { method: "DELETE", body: JSON.stringify({ user_id, target_id }) }),
  listBlocks: (user_id: string) => req(`/blocks/${user_id}`),
  isBlocked: (user_id: string, target_id: string): Promise<{ blocked: boolean }> =>
    req(`/is-blocked/${user_id}/${target_id}`),
  mute: (user_id: string, target_id: string) =>
    req("/mute", { method: "POST", body: JSON.stringify({ user_id, target_id }) }),
  unmute: (user_id: string, target_id: string) =>
    req("/mute", { method: "DELETE", body: JSON.stringify({ user_id, target_id }) }),
  listMutes: (user_id: string) => req(`/mutes/${user_id}`),
  isMuted: (user_id: string, target_id: string): Promise<{ muted: boolean }> =>
    req(`/is-muted/${user_id}/${target_id}`),
  // Pin
  pinTweet: (user_id: string, tweet_id: string) =>
    req("/pin-tweet", { method: "POST", body: JSON.stringify({ user_id, tweet_id }) }),
  unpinTweet: (user_id: string) =>
    req(`/pin-tweet/${user_id}`, { method: "DELETE" }),
  // Poll
  votePoll: (tweet_id: string, user_id: string, option_index: number) =>
    req(`/tweets/${tweet_id}/vote`, { method: "POST", body: JSON.stringify({ user_id, option_index }) }),
  getPoll: (tweet_id: string, user_id?: string) =>
    req(`/tweets/${tweet_id}/poll${user_id ? `?user_id=${user_id}` : ""}`),
  // Liked by / Reposted by
  likedBy: (tweet_id: string) => req(`/tweets/${tweet_id}/liked-by`),
  repostedBy: (tweet_id: string) => req(`/tweets/${tweet_id}/reposted-by`),
  // Search
  search: (q: string, type?: string) =>
    req(`/search?q=${encodeURIComponent(q)}${type ? `&type=${type}` : ""}`),
  // Trending
  trending: () => req("/trending"),
  // Suggestions (who to follow)
  suggestions: (user_id: string, limit?: number) =>
    req(`/suggestions/${user_id}${limit ? `?limit=${limit}` : ""}`),
};

export type Tweet = {
  tweet_id: string;
  author_id: string;
  author_username: string;
  author_display_name: string;
  content: string;
  image_url?: string;
  created_at: string;
  like_count: number;
  reply_count: number;
  repost_count: number;
  poll?: {
    options: string[];
    votes: Record<string, number>;
    ends_at: string | null;
    total_votes: number;
  };
  quote_tweet?: {
    tweet_id: string;
    author_id: string;
    author_username: string;
    author_display_name: string;
    content: string;
    image_url?: string;
  };
};

export type User = {
  user_id: string;
  username: string;
  display_name: string;
  bio: string;
  avatar_url: string;
  banner_url: string;
  location?: string;
  website?: string;
  email_verified?: boolean;
  two_factor_enabled?: boolean;
  is_verified?: boolean;
  created_at?: string;
  followers_count?: number;
  following_count?: number;
  pinned_tweet?: Tweet;
};

export type Conversation = {
  peer_id: string;
  peer_username: string;
  peer_display_name: string;
  peer_avatar_url: string;
  last_message: string;
  last_message_at: string;
  unread_count: number;
};

export type Message = {
  message_id: string;
  sender_id: string;
  content: string;
  image_url?: string;
  is_read: boolean;
  created_at: string;
};
