CREATE KEYSPACE IF NOT EXISTS xclone
WITH replication = {'class': 'SimpleStrategy', 'replication_factor': 1};

USE xclone;

-- Canonical user record keyed by user_id (UUID)
CREATE TABLE IF NOT EXISTS users (
    user_id uuid PRIMARY KEY,
    username text,
    email text,
    password_hash text,
    display_name text,
    bio text,
    avatar_url text,
    banner_url text,
    date_of_birth text,
    location text,
    website text,
    email_verified boolean,
    verification_code text,
    two_factor_enabled boolean,
    login_otp text,
    is_verified boolean,
    pinned_tweet_id timeuuid,
    created_at timestamp
);

-- Username uniqueness + login lookup
CREATE TABLE IF NOT EXISTS users_by_username (
    username text PRIMARY KEY,
    user_id uuid,
    email text,
    password_hash text,
    display_name text,
    bio text,
    avatar_url text,
    banner_url text,
    date_of_birth text,
    location text,
    website text,
    email_verified boolean,
    two_factor_enabled boolean,
    is_verified boolean,
    created_at timestamp
);

-- Email lookup for login
CREATE TABLE IF NOT EXISTS users_by_email (
    email text PRIMARY KEY,
    user_id uuid,
    username text,
    password_hash text,
    email_verified boolean
);

-- A user's own tweets (profile page). Clustered DESC by time.
CREATE TABLE IF NOT EXISTS tweets_by_user (
    user_id uuid,
    tweet_id timeuuid,
    username text,
    display_name text,
    content text,
    image_url text,
    PRIMARY KEY (user_id, tweet_id)
) WITH CLUSTERING ORDER BY (tweet_id DESC);

-- Fan-out home timeline. One row per (follower, tweet).
CREATE TABLE IF NOT EXISTS home_timeline (
    user_id uuid,
    tweet_id timeuuid,
    author_id uuid,
    author_username text,
    author_display_name text,
    content text,
    image_url text,
    PRIMARY KEY (user_id, tweet_id)
) WITH CLUSTERING ORDER BY (tweet_id DESC);

-- Who I follow
CREATE TABLE IF NOT EXISTS following (
    user_id uuid,
    followee_id uuid,
    followee_username text,
    followed_at timestamp,
    PRIMARY KEY (user_id, followee_id)
);

-- Who follows me
CREATE TABLE IF NOT EXISTS followers (
    user_id uuid,
    follower_id uuid,
    follower_username text,
    followed_at timestamp,
    PRIMARY KEY (user_id, follower_id)
);

-- Hashtag stream, bucketed by day to bound partition size
CREATE TABLE IF NOT EXISTS tweets_by_hashtag (
    tag text,
    bucket text,            -- 'YYYY-MM-DD'
    tweet_id timeuuid,
    author_id uuid,
    author_username text,
    author_display_name text,
    content text,
    image_url text,
    PRIMARY KEY ((tag, bucket), tweet_id)
) WITH CLUSTERING ORDER BY (tweet_id DESC);

-- Replies to a tweet
CREATE TABLE IF NOT EXISTS replies (
    parent_tweet_id timeuuid,
    reply_id timeuuid,
    author_id uuid,
    author_username text,
    author_display_name text,
    content text,
    image_url text,
    PRIMARY KEY (parent_tweet_id, reply_id)
) WITH CLUSTERING ORDER BY (reply_id DESC);

-- Repost counters
CREATE TABLE IF NOT EXISTS tweet_reposts (
    tweet_id timeuuid PRIMARY KEY,
    repost_count counter
);

-- Track who reposted what (to prevent double repost)
CREATE TABLE IF NOT EXISTS user_reposts (
    user_id uuid,
    tweet_id timeuuid,
    reposted_at timestamp,
    PRIMARY KEY (user_id, tweet_id)
);

-- Reply counters
CREATE TABLE IF NOT EXISTS tweet_reply_counts (
    tweet_id timeuuid PRIMARY KEY,
    reply_count counter
);

-- Notifications
CREATE TABLE IF NOT EXISTS notifications (
    user_id uuid,
    notif_id timeuuid,
    type text,           -- 'like', 'reply', 'repost', 'follow'
    actor_id uuid,
    actor_username text,
    actor_display_name text,
    tweet_id timeuuid,   -- nullable, for follow type
    tweet_content text,  -- short preview
    is_read boolean,
    PRIMARY KEY (user_id, notif_id)
) WITH CLUSTERING ORDER BY (notif_id DESC);

-- Bookmarks
CREATE TABLE IF NOT EXISTS bookmarks (
    user_id uuid,
    tweet_id timeuuid,
    author_id uuid,
    author_username text,
    author_display_name text,
    content text,
    image_url text,
    bookmarked_at timestamp,
    PRIMARY KEY (user_id, tweet_id)
) WITH CLUSTERING ORDER BY (tweet_id DESC);

-- Like counters (separate because counter columns cannot coexist with non-counter)
CREATE TABLE IF NOT EXISTS tweet_likes (
    tweet_id timeuuid PRIMARY KEY,
    like_count counter
);

-- Archived tweets
CREATE TABLE IF NOT EXISTS archived_tweets (
    user_id uuid,
    tweet_id timeuuid,
    username text,
    display_name text,
    content text,
    image_url text,
    archived_at timestamp,
    PRIMARY KEY (user_id, tweet_id)
) WITH CLUSTERING ORDER BY (tweet_id DESC);

-- Direct messages: conversations list per user
CREATE TABLE IF NOT EXISTS conversations (
    user_id uuid,
    peer_id uuid,
    peer_username text,
    peer_display_name text,
    peer_avatar_url text,
    last_message text,
    last_message_at timestamp,
    unread_count int,
    PRIMARY KEY (user_id, peer_id)
);

-- Direct messages
CREATE TABLE IF NOT EXISTS messages (
    conversation_id text,      -- sorted pair: min_uuid:max_uuid
    message_id timeuuid,
    sender_id uuid,
    content text,
    image_url text,
    is_read boolean,
    PRIMARY KEY (conversation_id, message_id)
) WITH CLUSTERING ORDER BY (message_id DESC);

-- Pinned tweet per user
CREATE TABLE IF NOT EXISTS pinned_tweets (
    user_id uuid PRIMARY KEY,
    tweet_id timeuuid
);

-- Block list
CREATE TABLE IF NOT EXISTS blocks (
    user_id uuid,
    blocked_id uuid,
    blocked_username text,
    blocked_at timestamp,
    PRIMARY KEY (user_id, blocked_id)
);

-- Mute list
CREATE TABLE IF NOT EXISTS mutes (
    user_id uuid,
    muted_id uuid,
    muted_username text,
    muted_at timestamp,
    PRIMARY KEY (user_id, muted_id)
);

-- Polls
CREATE TABLE IF NOT EXISTS polls (
    tweet_id timeuuid PRIMARY KEY,
    options text,          -- JSON array of option strings
    votes text,            -- JSON object {option_index: count}
    ends_at timestamp,
    total_votes int
);

-- Poll votes (prevent double voting)
CREATE TABLE IF NOT EXISTS poll_votes (
    tweet_id timeuuid,
    user_id uuid,
    option_index int,
    PRIMARY KEY (tweet_id, user_id)
);

-- Quote tweets tracking
CREATE TABLE IF NOT EXISTS quote_tweets (
    quoted_tweet_id timeuuid,
    quote_tweet_id timeuuid,
    quoter_id uuid,
    quoter_username text,
    PRIMARY KEY (quoted_tweet_id, quote_tweet_id)
) WITH CLUSTERING ORDER BY (quote_tweet_id DESC);

-- Who liked a tweet (for "liked by" list)
CREATE TABLE IF NOT EXISTS tweet_liked_by (
    tweet_id timeuuid,
    user_id uuid,
    username text,
    display_name text,
    avatar_url text,
    liked_at timestamp,
    PRIMARY KEY (tweet_id, user_id)
);

-- Who reposted a tweet (for "reposted by" list)
CREATE TABLE IF NOT EXISTS tweet_reposted_by (
    tweet_id timeuuid,
    user_id uuid,
    username text,
    display_name text,
    avatar_url text,
    reposted_at timestamp,
    PRIMARY KEY (tweet_id, user_id)
);

-- Search index: all users for user search
-- (using users_by_username for this - no extra table needed)

-- Hashtag counts for dynamic trending
CREATE TABLE IF NOT EXISTS hashtag_daily_counts (
    bucket text,           -- 'YYYY-MM-DD'
    tag text,
    tweet_count counter,
    PRIMARY KEY (bucket, tag)
);
