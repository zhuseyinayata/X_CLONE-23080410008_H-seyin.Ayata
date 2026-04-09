import re
import json
import uuid
import logging
from datetime import datetime, timezone, timedelta
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from cassandra.util import uuid_from_time
from cassandra.query import SimpleStatement
import bcrypt

from .db import connect, get_session, healthcheck
from .models import (
    RegisterIn, LoginIn, VerifyEmailIn, ResendVerificationIn,
    TweetIn, TweetEditIn, ArchiveIn,
    FollowIn, UserUpdate, ReplyIn, RepostIn, BookmarkIn,
    TwoFactorToggleIn, LoginOtpVerifyIn,
    SendMessageIn, BlockIn, MuteIn, PinTweetIn, PollVoteIn,
)
from .smtp import generate_code, send_verification_email

logging.basicConfig(level=logging.INFO)
log = logging.getLogger("xclone")

app = FastAPI(title="xclone API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

HASHTAG_RE = re.compile(r"#(\w+)", re.UNICODE)


@app.on_event("startup")
def startup():
    connect()


@app.get("/health")
def health():
    ok = healthcheck()
    if not ok:
        raise HTTPException(503, "scylla not reachable")
    return {"status": "ok", "scylla": "up"}


# ---------- helpers ----------

def _tweet_time(tid) -> str:
    try:
        from cassandra.util import datetime_from_uuid1
        return datetime_from_uuid1(tid).replace(tzinfo=timezone.utc).isoformat()
    except Exception:
        return ""


def _like_count(s, tweet_id) -> int:
    row = s.execute("SELECT like_count FROM tweet_likes WHERE tweet_id=%s", (tweet_id,)).one()
    return int(row.like_count) if row and row.like_count is not None else 0


def _reply_count(s, tweet_id) -> int:
    row = s.execute("SELECT reply_count FROM tweet_reply_counts WHERE tweet_id=%s", (tweet_id,)).one()
    return int(row.reply_count) if row and row.reply_count is not None else 0


def _repost_count(s, tweet_id) -> int:
    row = s.execute("SELECT repost_count FROM tweet_reposts WHERE tweet_id=%s", (tweet_id,)).one()
    return int(row.repost_count) if row and row.repost_count is not None else 0


def _notify(s, user_id, ntype: str, actor, tweet_id=None, tweet_content=""):
    if user_id == actor.user_id:
        return
    # check if actor is blocked by user
    blocked = s.execute("SELECT blocked_id FROM blocks WHERE user_id=%s AND blocked_id=%s", (user_id, actor.user_id)).one()
    if blocked:
        return
    now = datetime.now(timezone.utc)
    nid = uuid_from_time(now)
    s.execute(
        "INSERT INTO notifications (user_id, notif_id, type, actor_id, actor_username, actor_display_name, tweet_id, tweet_content, is_read) "
        "VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)",
        (user_id, nid, ntype, actor.user_id, actor.username, actor.display_name,
         tweet_id, (tweet_content or "")[:80], False),
    )


def _user_by_id(s, user_id: uuid.UUID):
    return s.execute("SELECT * FROM users WHERE user_id=%s", (user_id,)).one()


def _is_blocked(s, user_id, target_id) -> bool:
    row = s.execute("SELECT blocked_id FROM blocks WHERE user_id=%s AND blocked_id=%s", (user_id, target_id)).one()
    return row is not None


def _is_muted(s, user_id, target_id) -> bool:
    row = s.execute("SELECT muted_id FROM mutes WHERE user_id=%s AND muted_id=%s", (user_id, target_id)).one()
    return row is not None


def _conversation_id(uid1: uuid.UUID, uid2: uuid.UUID) -> str:
    a, b = sorted([str(uid1), str(uid2)])
    return f"{a}:{b}"


def _get_poll(s, tweet_id):
    row = s.execute("SELECT options, votes, ends_at, total_votes FROM polls WHERE tweet_id=%s", (tweet_id,)).one()
    if not row:
        return None
    return {
        "options": json.loads(row.options) if row.options else [],
        "votes": json.loads(row.votes) if row.votes else {},
        "ends_at": row.ends_at.isoformat() if row.ends_at else None,
        "total_votes": row.total_votes or 0,
    }


def _get_quote_tweet(s, tweet_id):
    """Check if tweet has a quoted tweet and return it."""
    # We store quote_tweet_id in the tweet content as a prefix marker
    # Actually, we'll check if tweet content contains a quote marker
    return None  # handled via tweet metadata


def _tweet_response(s, tweet_id, author_id, author_username, author_display_name, content, image_url=""):
    tid = tweet_id if not isinstance(tweet_id, str) else uuid.UUID(tweet_id)
    poll = _get_poll(s, tid)
    # check quote tweet
    quote = None
    # look for quote_tweet_id in content marker [quote:UUID]
    quote_match = re.search(r'\[quote:([a-f0-9-]+)\]', content or "")
    clean_content = content
    if quote_match:
        clean_content = re.sub(r'\s*\[quote:[a-f0-9-]+\]', '', content).strip()
        try:
            qtid = uuid.UUID(quote_match.group(1))
            # find quote tweet
            all_u = s.execute("SELECT user_id FROM users LIMIT 500")
            for u in all_u:
                qrow = s.execute(
                    "SELECT tweet_id, username, display_name, content, image_url FROM tweets_by_user WHERE user_id=%s AND tweet_id=%s",
                    (u.user_id, qtid)
                ).one()
                if qrow:
                    quote = {
                        "tweet_id": str(qrow.tweet_id),
                        "author_id": str(u.user_id),
                        "author_username": qrow.username,
                        "author_display_name": qrow.display_name,
                        "content": qrow.content,
                        "image_url": qrow.image_url or "",
                    }
                    break
        except Exception:
            pass

    resp = {
        "tweet_id": str(tweet_id),
        "author_id": str(author_id),
        "author_username": author_username,
        "author_display_name": author_display_name,
        "content": clean_content,
        "image_url": image_url or "",
        "created_at": _tweet_time(tid),
        "like_count": _like_count(s, tid),
        "reply_count": _reply_count(s, tid),
        "repost_count": _repost_count(s, tid),
    }
    if poll:
        resp["poll"] = poll
    if quote:
        resp["quote_tweet"] = quote
    return resp


# ---------- helpers: password ----------

def _hash_password(password: str) -> str:
    return bcrypt.hashpw(password.encode("utf-8"), bcrypt.gensalt()).decode("utf-8")


def _check_password(password: str, hashed: str) -> bool:
    return bcrypt.checkpw(password.encode("utf-8"), hashed.encode("utf-8"))


# ---------- register / login / verify ----------

@app.post("/register", status_code=201)
def register(body: RegisterIn):
    s = get_session()
    existing = s.execute(
        "SELECT user_id FROM users_by_username WHERE username=%s", (body.username,)
    ).one()
    if existing:
        raise HTTPException(409, "Bu kullanıcı adı zaten alınmış")

    email_lower = (body.email or "").strip().lower()
    pw_raw = body.password or ""

    if email_lower:
        existing_email = s.execute(
            "SELECT user_id FROM users_by_email WHERE email=%s", (email_lower,)
        ).one()
        if existing_email:
            raise HTTPException(409, "Bu e-posta adresi zaten kayıtlı")

    user_id = uuid.uuid4()
    now = datetime.now(timezone.utc)
    pw_hash = _hash_password(pw_raw) if pw_raw else ""
    code = generate_code() if email_lower else ""

    s.execute(
        "INSERT INTO users (user_id, username, email, password_hash, display_name, bio, avatar_url, banner_url, "
        "date_of_birth, location, website, email_verified, verification_code, is_verified, created_at) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)",
        (user_id, body.username, email_lower, pw_hash, body.display_name, body.bio or "",
         body.avatar_url or "", body.banner_url or "", body.date_of_birth or "", "", "",
         not email_lower, code, False, now),
    )
    s.execute(
        "INSERT INTO users_by_username (username, user_id, email, password_hash, display_name, bio, "
        "avatar_url, banner_url, date_of_birth, location, website, email_verified, is_verified, created_at) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s) IF NOT EXISTS",
        (body.username, user_id, email_lower, pw_hash, body.display_name, body.bio or "",
         body.avatar_url or "", body.banner_url or "", body.date_of_birth or "", "", "",
         not email_lower, False, now),
    )
    if email_lower:
        s.execute(
            "INSERT INTO users_by_email (email, user_id, username, password_hash, email_verified) "
            "VALUES (%s, %s, %s, %s, %s)",
            (email_lower, user_id, body.username, pw_hash, False),
        )

    sent = True
    if email_lower and code:
        sent = send_verification_email(email_lower, code, body.display_name)
        if not sent:
            log.warning("SMTP failed — verification code for %s: %s", email_lower, code)

    resp = {
        "user_id": str(user_id),
        "username": body.username,
        "email": email_lower,
        "display_name": body.display_name,
        "bio": body.bio or "",
        "avatar_url": body.avatar_url or "",
        "banner_url": body.banner_url or "",
        "email_verified": not email_lower,
    }
    if not sent:
        resp["fallback_code"] = code
    return resp


def _build_user_response(s, user):
    followers = s.execute("SELECT COUNT(*) AS c FROM followers WHERE user_id=%s", (user.user_id,)).one()
    following = s.execute("SELECT COUNT(*) AS c FROM following WHERE user_id=%s", (user.user_id,)).one()
    return {
        "user_id": str(user.user_id),
        "username": user.username,
        "display_name": user.display_name,
        "bio": user.bio or "",
        "avatar_url": user.avatar_url or "",
        "banner_url": user.banner_url or "",
        "location": getattr(user, "location", "") or "",
        "website": getattr(user, "website", "") or "",
        "email_verified": getattr(user, "email_verified", False) or False,
        "two_factor_enabled": getattr(user, "two_factor_enabled", False) or False,
        "is_verified": getattr(user, "is_verified", False) or False,
        "created_at": user.created_at.isoformat() if user.created_at else "",
        "followers_count": int(followers.c) if followers else 0,
        "following_count": int(following.c) if following else 0,
    }


@app.post("/login")
def login(body: LoginIn):
    s = get_session()
    login_val = body.login.strip()
    row = None

    if "@" in login_val:
        email_row = s.execute(
            "SELECT user_id, username, password_hash, email_verified FROM users_by_email WHERE email=%s",
            (login_val.lower(),)
        ).one()
        if email_row:
            row = email_row
    else:
        uname_row = s.execute(
            "SELECT user_id, email, password_hash, email_verified FROM users_by_username WHERE username=%s",
            (login_val,)
        ).one()
        if uname_row:
            row = uname_row

    if not row:
        raise HTTPException(401, "Kullanıcı bulunamadı")

    if not _check_password(body.password, row.password_hash):
        raise HTTPException(401, "Şifre hatalı")

    if not row.email_verified:
        user_data = _user_by_id(s, row.user_id)
        user_email = getattr(user_data, "email", "") if user_data else ""
        raise HTTPException(403, f"E-posta doğrulanmamış|{user_email}")

    user = _user_by_id(s, row.user_id)
    if not user:
        raise HTTPException(404, "Kullanıcı bulunamadı")

    if getattr(user, "two_factor_enabled", False):
        code = generate_code()
        s.execute("UPDATE users SET login_otp=%s WHERE user_id=%s", (code, user.user_id))
        user_email = getattr(user, "email", "")
        sent = send_verification_email(user_email, code, user.display_name)
        resp = {
            "requires_2fa": True,
            "user_id": str(user.user_id),
            "message": "Doğrulama kodu e-postanıza gönderildi",
        }
        if not sent:
            log.warning("SMTP failed — 2FA login code for %s: %s", user_email, code)
            resp["fallback_code"] = code
        return resp

    return _build_user_response(s, user)


@app.post("/login/verify-2fa")
def verify_2fa(body: LoginOtpVerifyIn):
    s = get_session()
    try:
        uid = uuid.UUID(body.user_id)
    except ValueError:
        raise HTTPException(400, "invalid user_id")

    user = s.execute(
        "SELECT user_id, login_otp, two_factor_enabled FROM users WHERE user_id=%s", (uid,)
    ).one()
    if not user:
        raise HTTPException(404, "Kullanıcı bulunamadı")

    if not user.login_otp or user.login_otp != body.code:
        raise HTTPException(400, "Doğrulama kodu hatalı")

    s.execute("UPDATE users SET login_otp='' WHERE user_id=%s", (uid,))
    full_user = _user_by_id(s, uid)
    return _build_user_response(s, full_user)


# ---------- 2FA settings ----------

@app.post("/settings/two-factor")
def toggle_two_factor(body: TwoFactorToggleIn):
    s = get_session()
    try:
        uid = uuid.UUID(body.user_id)
    except ValueError:
        raise HTTPException(400, "invalid user_id")

    user = _user_by_id(s, uid)
    if not user:
        raise HTTPException(404, "Kullanıcı bulunamadı")

    s.execute("UPDATE users SET two_factor_enabled=%s WHERE user_id=%s", (body.enabled, uid))
    s.execute("UPDATE users_by_username SET two_factor_enabled=%s WHERE username=%s", (body.enabled, user.username))

    return {"status": "ok", "two_factor_enabled": body.enabled}


@app.get("/settings/{user_id}")
def get_settings(user_id: str):
    s = get_session()
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(400, "invalid user_id")

    user = _user_by_id(s, uid)
    if not user:
        raise HTTPException(404, "Kullanıcı bulunamadı")

    return {
        "two_factor_enabled": getattr(user, "two_factor_enabled", False) or False,
    }


@app.post("/verify-email")
def verify_email(body: VerifyEmailIn):
    s = get_session()
    email_lower = body.email.lower()

    email_row = s.execute(
        "SELECT user_id, username FROM users_by_email WHERE email=%s", (email_lower,)
    ).one()
    if not email_row:
        raise HTTPException(404, "E-posta bulunamadı")

    user = s.execute(
        "SELECT verification_code, email_verified FROM users WHERE user_id=%s", (email_row.user_id,)
    ).one()
    if not user:
        raise HTTPException(404, "Kullanıcı bulunamadı")

    if user.email_verified:
        return {"status": "already_verified", "message": "E-posta zaten doğrulanmış"}

    if user.verification_code != body.code:
        raise HTTPException(400, "Doğrulama kodu hatalı")

    s.execute("UPDATE users SET email_verified=true, verification_code='' WHERE user_id=%s", (email_row.user_id,))
    s.execute("UPDATE users_by_username SET email_verified=true WHERE username=%s", (email_row.username,))
    s.execute("UPDATE users_by_email SET email_verified=true WHERE email=%s", (email_lower,))

    return {"status": "ok", "message": "E-posta başarıyla doğrulandı"}


@app.post("/resend-verification")
def resend_verification(body: ResendVerificationIn):
    s = get_session()
    email_lower = body.email.lower()

    email_row = s.execute(
        "SELECT user_id, username FROM users_by_email WHERE email=%s", (email_lower,)
    ).one()
    if not email_row:
        raise HTTPException(404, "E-posta bulunamadı")

    user = s.execute(
        "SELECT email_verified, display_name FROM users WHERE user_id=%s", (email_row.user_id,)
    ).one()
    if user.email_verified:
        return {"status": "already_verified"}

    code = generate_code()
    s.execute("UPDATE users SET verification_code=%s WHERE user_id=%s", (code, email_row.user_id))
    sent = send_verification_email(email_lower, code, user.display_name)

    resp = {"status": "ok", "message": "Doğrulama kodu tekrar gönderildi"}
    if not sent:
        log.warning("SMTP failed — resend code for %s: %s", email_lower, code)
        resp["fallback_code"] = code
    return resp


@app.get("/users/{username}")
def get_user(username: str):
    s = get_session()
    row = s.execute(
        "SELECT * FROM users_by_username WHERE username=%s", (username,),
    ).one()
    if not row:
        raise HTTPException(404, "user not found")
    followers = s.execute("SELECT COUNT(*) AS c FROM followers WHERE user_id=%s", (row.user_id,)).one()
    following = s.execute("SELECT COUNT(*) AS c FROM following WHERE user_id=%s", (row.user_id,)).one()

    # get pinned tweet
    pinned = s.execute("SELECT tweet_id FROM pinned_tweets WHERE user_id=%s", (row.user_id,)).one()
    pinned_tweet = None
    if pinned:
        pt = s.execute(
            "SELECT tweet_id, username, display_name, content, image_url FROM tweets_by_user WHERE user_id=%s AND tweet_id=%s",
            (row.user_id, pinned.tweet_id)
        ).one()
        if pt:
            pinned_tweet = _tweet_response(s, pt.tweet_id, row.user_id, pt.username, pt.display_name, pt.content, pt.image_url)

    return {
        "user_id": str(row.user_id),
        "username": row.username,
        "display_name": row.display_name,
        "bio": row.bio or "",
        "avatar_url": row.avatar_url or "",
        "banner_url": row.banner_url or "",
        "location": getattr(row, "location", "") or "",
        "website": getattr(row, "website", "") or "",
        "is_verified": getattr(row, "is_verified", False) or False,
        "created_at": row.created_at.isoformat() if row.created_at else "",
        "followers_count": int(followers.c) if followers else 0,
        "following_count": int(following.c) if following else 0,
        "pinned_tweet": pinned_tweet,
    }


# ---------- tweets ----------

@app.post("/tweets", status_code=201)
def create_tweet(body: TweetIn):
    if len(body.content) > 280:
        raise HTTPException(400, "tweet too long")
    s = get_session()
    try:
        author_uuid = uuid.UUID(body.user_id)
    except ValueError:
        raise HTTPException(400, "invalid user_id")

    author = _user_by_id(s, author_uuid)
    if not author:
        raise HTTPException(404, "user not found")

    now = datetime.now(timezone.utc)
    tweet_id = uuid_from_time(now)
    img = body.image_url or ""

    # handle quote tweet - embed reference in content
    content = body.content
    if body.quote_tweet_id:
        content = f"{body.content} [quote:{body.quote_tweet_id}]"

    # own tweets
    s.execute(
        "INSERT INTO tweets_by_user (user_id, tweet_id, username, display_name, content, image_url) "
        "VALUES (%s, %s, %s, %s, %s, %s)",
        (author_uuid, tweet_id, author.username, author.display_name, content, img),
    )
    # self timeline
    s.execute(
        "INSERT INTO home_timeline (user_id, tweet_id, author_id, author_username, author_display_name, content, image_url) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s)",
        (author_uuid, tweet_id, author_uuid, author.username, author.display_name, content, img),
    )
    # fan-out to followers
    followers = s.execute("SELECT follower_id FROM followers WHERE user_id=%s", (author_uuid,))
    for f in followers:
        s.execute(
            "INSERT INTO home_timeline (user_id, tweet_id, author_id, author_username, author_display_name, content, image_url) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s)",
            (f.follower_id, tweet_id, author_uuid, author.username, author.display_name, content, img),
        )
    # hashtags
    bucket = now.strftime("%Y-%m-%d")
    for tag in set(HASHTAG_RE.findall(body.content)):
        tag_lower = tag.lower()
        s.execute(
            "INSERT INTO tweets_by_hashtag (tag, bucket, tweet_id, author_id, author_username, author_display_name, content, image_url) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
            (tag_lower, bucket, tweet_id, author_uuid, author.username, author.display_name, content, img),
        )
        # update trending counter
        s.execute(
            "UPDATE hashtag_daily_counts SET tweet_count = tweet_count + 1 WHERE bucket=%s AND tag=%s",
            (bucket, tag_lower),
        )

    # handle quote tweet tracking
    if body.quote_tweet_id:
        try:
            qtid = uuid.UUID(body.quote_tweet_id)
            s.execute(
                "INSERT INTO quote_tweets (quoted_tweet_id, quote_tweet_id, quoter_id, quoter_username) "
                "VALUES (%s, %s, %s, %s)",
                (qtid, tweet_id, author_uuid, author.username),
            )
        except Exception:
            pass

    # handle poll
    if body.poll_options and len(body.poll_options) >= 2:
        options = body.poll_options[:4]  # max 4 options
        hours = min(body.poll_duration_hours or 24, 168)  # max 7 days
        ends_at = now + timedelta(hours=hours)
        votes = {str(i): 0 for i in range(len(options))}
        s.execute(
            "INSERT INTO polls (tweet_id, options, votes, ends_at, total_votes) VALUES (%s, %s, %s, %s, %s)",
            (tweet_id, json.dumps(options), json.dumps(votes), ends_at, 0),
        )

    return _tweet_response(s, tweet_id, author_uuid, author.username, author.display_name, content, img)


@app.get("/users/{username}/tweets")
def user_tweets(username: str, limit: int = 20, cursor: str | None = Query(default=None)):
    s = get_session()
    u = s.execute("SELECT user_id FROM users_by_username WHERE username=%s", (username,)).one()
    if not u:
        raise HTTPException(404, "user not found")
    if cursor:
        try:
            cursor_uuid = uuid.UUID(cursor)
        except ValueError:
            raise HTTPException(400, "invalid cursor")
        rows = s.execute(
            "SELECT tweet_id, username, display_name, content, image_url FROM tweets_by_user "
            "WHERE user_id=%s AND tweet_id < %s LIMIT %s",
            (u.user_id, cursor_uuid, limit),
        )
    else:
        rows = s.execute(
            "SELECT tweet_id, username, display_name, content, image_url FROM tweets_by_user "
            "WHERE user_id=%s LIMIT %s",
            (u.user_id, limit),
        )
    tweets = [_tweet_response(s, r.tweet_id, u.user_id, r.username, r.display_name, r.content, r.image_url) for r in rows]
    next_cursor = tweets[-1]["tweet_id"] if len(tweets) == limit else None
    return {"tweets": tweets, "next_cursor": next_cursor}


@app.get("/timeline/{user_id}")
def timeline(user_id: str, limit: int = 50, cursor: str | None = Query(default=None)):
    s = get_session()
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(400, "invalid user_id")

    # get muted user ids
    muted_rows = s.execute("SELECT muted_id FROM mutes WHERE user_id=%s", (uid,))
    muted_ids = {r.muted_id for r in muted_rows}

    # get blocked user ids
    blocked_rows = s.execute("SELECT blocked_id FROM blocks WHERE user_id=%s", (uid,))
    blocked_ids = {r.blocked_id for r in blocked_rows}

    exclude_ids = muted_ids | blocked_ids

    fetch_limit = limit + len(exclude_ids) * 5
    if cursor:
        try:
            cursor_uuid = uuid.UUID(cursor)
        except ValueError:
            raise HTTPException(400, "invalid cursor")
        rows = s.execute(
            "SELECT tweet_id, author_id, author_username, author_display_name, content, image_url "
            "FROM home_timeline WHERE user_id=%s AND tweet_id < %s LIMIT %s",
            (uid, cursor_uuid, fetch_limit),
        )
    else:
        rows = s.execute(
            "SELECT tweet_id, author_id, author_username, author_display_name, content, image_url "
            "FROM home_timeline WHERE user_id=%s LIMIT %s",
            (uid, fetch_limit),
        )
    out = []
    for r in rows:
        if r.author_id in exclude_ids:
            continue
        out.append(_tweet_response(s, r.tweet_id, r.author_id, r.author_username, r.author_display_name, r.content, r.image_url))
        if len(out) >= limit:
            break
    next_cursor = out[-1]["tweet_id"] if len(out) == limit else None
    return {"tweets": out, "next_cursor": next_cursor}


# ---------- follow ----------

@app.post("/follow", status_code=201)
def follow(body: FollowIn):
    s = get_session()
    try:
        follower = uuid.UUID(body.follower_id)
        followee = uuid.UUID(body.followee_id)
    except ValueError:
        raise HTTPException(400, "invalid ids")
    if follower == followee:
        raise HTTPException(400, "cannot follow yourself")

    # check block
    if _is_blocked(s, followee, follower):
        raise HTTPException(403, "Bu kullanıcıyı takip edemezsin")

    f_user = _user_by_id(s, follower)
    e_user = _user_by_id(s, followee)
    if not f_user or not e_user:
        raise HTTPException(404, "user not found")

    now = datetime.now(timezone.utc)
    s.execute(
        "INSERT INTO following (user_id, followee_id, followee_username, followed_at) VALUES (%s,%s,%s,%s)",
        (follower, followee, e_user.username, now),
    )
    s.execute(
        "INSERT INTO followers (user_id, follower_id, follower_username, followed_at) VALUES (%s,%s,%s,%s)",
        (followee, follower, f_user.username, now),
    )
    _notify(s, followee, "follow", f_user)

    recent = s.execute(
        "SELECT tweet_id, username, display_name, content, image_url FROM tweets_by_user "
        "WHERE user_id=%s LIMIT 50",
        (followee,),
    )
    for r in recent:
        s.execute(
            "INSERT INTO home_timeline (user_id, tweet_id, author_id, author_username, author_display_name, content, image_url) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s)",
            (follower, r.tweet_id, followee, r.username, r.display_name, r.content, r.image_url or ""),
        )
    return {"status": "ok"}


@app.delete("/follow", status_code=200)
def unfollow(body: FollowIn):
    s = get_session()
    try:
        follower = uuid.UUID(body.follower_id)
        followee = uuid.UUID(body.followee_id)
    except ValueError:
        raise HTTPException(400, "invalid ids")

    s.execute("DELETE FROM following WHERE user_id=%s AND followee_id=%s", (follower, followee))
    s.execute("DELETE FROM followers WHERE user_id=%s AND follower_id=%s", (followee, follower))

    rows = s.execute("SELECT tweet_id, author_id FROM home_timeline WHERE user_id=%s", (follower,))
    for r in rows:
        if r.author_id == followee:
            s.execute("DELETE FROM home_timeline WHERE user_id=%s AND tweet_id=%s", (follower, r.tweet_id))
    return {"status": "ok"}


@app.get("/users/{username}/is-following/{target_username}")
def is_following(username: str, target_username: str):
    s = get_session()
    u1 = s.execute("SELECT user_id FROM users_by_username WHERE username=%s", (username,)).one()
    u2 = s.execute("SELECT user_id FROM users_by_username WHERE username=%s", (target_username,)).one()
    if not u1 or not u2:
        raise HTTPException(404, "user not found")
    row = s.execute(
        "SELECT followee_id FROM following WHERE user_id=%s AND followee_id=%s", (u1.user_id, u2.user_id)
    ).one()
    return {"following": row is not None}


# ---------- likes ----------

@app.post("/tweets/{tweet_id}/like", status_code=201)
def like_tweet(tweet_id: str, liker_id: str | None = Query(default=None)):
    s = get_session()
    try:
        tid = uuid.UUID(tweet_id)
    except ValueError:
        raise HTTPException(400, "invalid tweet_id")
    s.execute("UPDATE tweet_likes SET like_count = like_count + 1 WHERE tweet_id=%s", (tid,))

    if liker_id:
        try:
            liker_uuid = uuid.UUID(liker_id)
            liker = _user_by_id(s, liker_uuid)
            if liker:
                # record who liked
                s.execute(
                    "INSERT INTO tweet_liked_by (tweet_id, user_id, username, display_name, avatar_url, liked_at) "
                    "VALUES (%s, %s, %s, %s, %s, %s)",
                    (tid, liker_uuid, liker.username, liker.display_name, liker.avatar_url or "",
                     datetime.now(timezone.utc)),
                )
                # notify tweet owner
                all_u = s.execute("SELECT user_id FROM users LIMIT 500")
                for u in all_u:
                    row = s.execute(
                        "SELECT content FROM tweets_by_user WHERE user_id=%s AND tweet_id=%s", (u.user_id, tid)
                    ).one()
                    if row:
                        _notify(s, u.user_id, "like", liker, tid, row.content)
                        break
        except Exception:
            pass

    return {"tweet_id": tweet_id, "like_count": _like_count(s, tid)}


@app.get("/tweets/{tweet_id}/likes")
def get_likes(tweet_id: str):
    s = get_session()
    try:
        tid = uuid.UUID(tweet_id)
    except ValueError:
        raise HTTPException(400, "invalid tweet_id")
    return {"tweet_id": tweet_id, "like_count": _like_count(s, tid)}


@app.get("/tweets/{tweet_id}/liked-by")
def liked_by(tweet_id: str, limit: int = 50):
    s = get_session()
    try:
        tid = uuid.UUID(tweet_id)
    except ValueError:
        raise HTTPException(400, "invalid tweet_id")
    rows = s.execute(
        "SELECT user_id, username, display_name, avatar_url FROM tweet_liked_by WHERE tweet_id=%s LIMIT %s",
        (tid, limit),
    )
    return [{"user_id": str(r.user_id), "username": r.username, "display_name": r.display_name,
             "avatar_url": r.avatar_url or ""} for r in rows]


@app.get("/tweets/{tweet_id}/reposted-by")
def reposted_by(tweet_id: str, limit: int = 50):
    s = get_session()
    try:
        tid = uuid.UUID(tweet_id)
    except ValueError:
        raise HTTPException(400, "invalid tweet_id")
    rows = s.execute(
        "SELECT user_id, username, display_name, avatar_url FROM tweet_reposted_by WHERE tweet_id=%s LIMIT %s",
        (tid, limit),
    )
    return [{"user_id": str(r.user_id), "username": r.username, "display_name": r.display_name,
             "avatar_url": r.avatar_url or ""} for r in rows]


# ---------- replies ----------

@app.post("/tweets/{tweet_id}/replies", status_code=201)
def create_reply(tweet_id: str, body: ReplyIn):
    s = get_session()
    try:
        tid = uuid.UUID(tweet_id)
        author_uuid = uuid.UUID(body.user_id)
    except ValueError:
        raise HTTPException(400, "invalid id")

    author = _user_by_id(s, author_uuid)
    if not author:
        raise HTTPException(404, "user not found")

    now = datetime.now(timezone.utc)
    reply_id = uuid_from_time(now)

    s.execute(
        "INSERT INTO replies (parent_tweet_id, reply_id, author_id, author_username, author_display_name, content, image_url) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s)",
        (tid, reply_id, author_uuid, author.username, author.display_name, body.content, ""),
    )
    s.execute("UPDATE tweet_reply_counts SET reply_count = reply_count + 1 WHERE tweet_id=%s", (tid,))

    # notify tweet owner
    all_u = s.execute("SELECT user_id FROM users LIMIT 500")
    for u in all_u:
        row = s.execute("SELECT content FROM tweets_by_user WHERE user_id=%s AND tweet_id=%s", (u.user_id, tid)).one()
        if row:
            _notify(s, u.user_id, "reply", author, tid, body.content)
            break

    return {
        "reply_id": str(reply_id),
        "parent_tweet_id": tweet_id,
        "author_id": str(author_uuid),
        "author_username": author.username,
        "author_display_name": author.display_name,
        "content": body.content,
        "created_at": now.isoformat(),
    }


@app.get("/tweets/{tweet_id}/replies")
def get_replies(tweet_id: str, limit: int = 50):
    s = get_session()
    try:
        tid = uuid.UUID(tweet_id)
    except ValueError:
        raise HTTPException(400, "invalid tweet_id")

    rows = s.execute(
        "SELECT reply_id, author_id, author_username, author_display_name, content FROM replies "
        "WHERE parent_tweet_id=%s LIMIT %s",
        (tid, limit),
    )
    return [{
        "reply_id": str(r.reply_id),
        "author_id": str(r.author_id),
        "author_username": r.author_username,
        "author_display_name": r.author_display_name,
        "content": r.content,
        "created_at": _tweet_time(r.reply_id),
    } for r in rows]


# ---------- reposts ----------

@app.post("/tweets/{tweet_id}/repost", status_code=201)
def repost_tweet(tweet_id: str, body: RepostIn):
    s = get_session()
    try:
        tid = uuid.UUID(tweet_id)
        user_uuid = uuid.UUID(body.user_id)
    except ValueError:
        raise HTTPException(400, "invalid id")

    user = _user_by_id(s, user_uuid)
    if not user:
        raise HTTPException(404, "user not found")

    existing = s.execute(
        "SELECT tweet_id FROM user_reposts WHERE user_id=%s AND tweet_id=%s", (user_uuid, tid)
    ).one()
    if existing:
        raise HTTPException(409, "already reposted")

    now = datetime.now(timezone.utc)
    repost_tweet_id = uuid_from_time(now)

    s.execute(
        "INSERT INTO user_reposts (user_id, tweet_id, reposted_at) VALUES (%s, %s, %s)",
        (user_uuid, tid, now),
    )
    s.execute("UPDATE tweet_reposts SET repost_count = repost_count + 1 WHERE tweet_id=%s", (tid,))

    # record who reposted
    s.execute(
        "INSERT INTO tweet_reposted_by (tweet_id, user_id, username, display_name, avatar_url, reposted_at) "
        "VALUES (%s, %s, %s, %s, %s, %s)",
        (tid, user_uuid, user.username, user.display_name, user.avatar_url or "", now),
    )

    orig = s.execute(
        "SELECT author_id, author_username, author_display_name, content, image_url FROM home_timeline WHERE user_id=%s AND tweet_id=%s",
        (user_uuid, tid),
    ).one()
    if not orig:
        raise HTTPException(404, "original tweet not found in your timeline")

    repost_content = f"🔁 @{user.username} yeniden paylaştı\n\n{orig.content}"

    s.execute(
        "INSERT INTO home_timeline (user_id, tweet_id, author_id, author_username, author_display_name, content, image_url) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s)",
        (user_uuid, repost_tweet_id, orig.author_id, orig.author_username, orig.author_display_name, repost_content, orig.image_url or ""),
    )

    followers = s.execute("SELECT follower_id FROM followers WHERE user_id=%s", (user_uuid,))
    for f in followers:
        s.execute(
            "INSERT INTO home_timeline (user_id, tweet_id, author_id, author_username, author_display_name, content, image_url) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s)",
            (f.follower_id, repost_tweet_id, orig.author_id, orig.author_username, orig.author_display_name, repost_content, orig.image_url or ""),
        )

    _notify(s, orig.author_id, "repost", user, tid, orig.content)

    return {"status": "ok", "repost_count": _repost_count(s, tid)}


# ---------- hashtags ----------

@app.get("/hashtags/{tag}")
def get_hashtag(tag: str, date: str | None = Query(default=None), limit: int = 50):
    s = get_session()
    tag = tag.lower().lstrip("#")
    bucket = date or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    rows = s.execute(
        "SELECT tweet_id, author_id, author_username, author_display_name, content, image_url "
        "FROM tweets_by_hashtag WHERE tag=%s AND bucket=%s LIMIT %s",
        (tag, bucket, limit),
    )
    out = [_tweet_response(s, r.tweet_id, r.author_id, r.author_username, r.author_display_name, r.content, r.image_url) for r in rows]
    return {"tag": tag, "bucket": bucket, "tweets": out}


# ---------- trending ----------

@app.get("/trending")
def get_trending(limit: int = 10):
    s = get_session()
    bucket = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    rows = s.execute(
        "SELECT tag, tweet_count FROM hashtag_daily_counts WHERE bucket=%s",
        (bucket,),
    )
    trends = []
    for r in rows:
        trends.append({"tag": r.tag, "tweet_count": int(r.tweet_count) if r.tweet_count else 0})
    trends.sort(key=lambda x: x["tweet_count"], reverse=True)
    return trends[:limit]


@app.get("/users/{username}/followers")
def list_followers(username: str, limit: int = 200):
    s = get_session()
    row = s.execute("SELECT user_id FROM users_by_username WHERE username=%s", (username,)).one()
    if not row:
        raise HTTPException(404, "user not found")
    rows = s.execute(
        "SELECT follower_id, follower_username FROM followers WHERE user_id=%s LIMIT %s",
        (row.user_id, limit),
    )
    out = []
    for r in rows:
        u = _user_by_id(s, r.follower_id)
        if not u:
            continue
        out.append({
            "user_id": str(u.user_id), "username": u.username,
            "display_name": u.display_name, "bio": u.bio or "",
            "avatar_url": u.avatar_url or "",
            "is_verified": getattr(u, "is_verified", False) or False,
        })
    return out


@app.get("/users/{username}/following")
def list_following(username: str, limit: int = 200):
    s = get_session()
    row = s.execute("SELECT user_id FROM users_by_username WHERE username=%s", (username,)).one()
    if not row:
        raise HTTPException(404, "user not found")
    rows = s.execute(
        "SELECT followee_id, followee_username FROM following WHERE user_id=%s LIMIT %s",
        (row.user_id, limit),
    )
    out = []
    for r in rows:
        u = _user_by_id(s, r.followee_id)
        if not u:
            continue
        out.append({
            "user_id": str(u.user_id), "username": u.username,
            "display_name": u.display_name, "bio": u.bio or "",
            "avatar_url": u.avatar_url or "",
            "is_verified": getattr(u, "is_verified", False) or False,
        })
    return out


# ---------- notifications ----------

@app.get("/notifications/{user_id}")
def list_notifications(user_id: str, limit: int = 50):
    s = get_session()
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(400, "invalid user_id")
    rows = s.execute(
        "SELECT notif_id, type, actor_id, actor_username, actor_display_name, tweet_id, tweet_content, is_read "
        "FROM notifications WHERE user_id=%s LIMIT %s", (uid, limit)
    )
    return [{
        "notif_id": str(r.notif_id), "type": r.type,
        "actor_id": str(r.actor_id), "actor_username": r.actor_username,
        "actor_display_name": r.actor_display_name,
        "tweet_id": str(r.tweet_id) if r.tweet_id else None,
        "tweet_content": r.tweet_content or "",
        "is_read": r.is_read, "created_at": _tweet_time(r.notif_id),
    } for r in rows]


@app.get("/notifications/{user_id}/unread-count")
def unread_count(user_id: str):
    s = get_session()
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(400, "invalid user_id")
    rows = s.execute("SELECT notif_id, is_read FROM notifications WHERE user_id=%s", (uid,))
    count = sum(1 for r in rows if not r.is_read)
    return {"count": count}


@app.post("/notifications/{user_id}/read-all")
def read_all_notifications(user_id: str):
    s = get_session()
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(400, "invalid user_id")
    rows = s.execute("SELECT notif_id FROM notifications WHERE user_id=%s", (uid,))
    for r in rows:
        s.execute("UPDATE notifications SET is_read=true WHERE user_id=%s AND notif_id=%s", (uid, r.notif_id))
    return {"status": "ok"}


# ---------- bookmarks ----------

@app.post("/bookmarks", status_code=201)
def add_bookmark(body: BookmarkIn):
    s = get_session()
    try:
        user_uuid = uuid.UUID(body.user_id)
        tid = uuid.UUID(body.tweet_id)
    except ValueError:
        raise HTTPException(400, "invalid id")

    tweet = s.execute(
        "SELECT author_id, author_username, author_display_name, content, image_url "
        "FROM home_timeline WHERE user_id=%s AND tweet_id=%s", (user_uuid, tid)
    ).one()
    if not tweet:
        all_users = s.execute("SELECT user_id FROM users LIMIT 500")
        for u in all_users:
            tweet = s.execute(
                "SELECT username AS author_username, display_name AS author_display_name, content, image_url "
                "FROM tweets_by_user WHERE user_id=%s AND tweet_id=%s", (u.user_id, tid)
            ).one()
            if tweet:
                tweet = type('obj', (object,), {
                    'author_id': u.user_id, 'author_username': tweet.author_username,
                    'author_display_name': tweet.author_display_name,
                    'content': tweet.content, 'image_url': tweet.image_url,
                })()
                break
    if not tweet:
        raise HTTPException(404, "tweet not found")

    now = datetime.now(timezone.utc)
    s.execute(
        "INSERT INTO bookmarks (user_id, tweet_id, author_id, author_username, author_display_name, content, image_url, bookmarked_at) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
        (user_uuid, tid, tweet.author_id, tweet.author_username, tweet.author_display_name, tweet.content, tweet.image_url or "", now),
    )
    return {"status": "ok"}


@app.delete("/bookmarks")
def remove_bookmark(body: BookmarkIn):
    s = get_session()
    try:
        user_uuid = uuid.UUID(body.user_id)
        tid = uuid.UUID(body.tweet_id)
    except ValueError:
        raise HTTPException(400, "invalid id")
    s.execute("DELETE FROM bookmarks WHERE user_id=%s AND tweet_id=%s", (user_uuid, tid))
    return {"status": "ok"}


@app.get("/bookmarks/{user_id}")
def list_bookmarks(user_id: str, limit: int = 100):
    s = get_session()
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(400, "invalid user_id")
    rows = s.execute(
        "SELECT tweet_id, author_id, author_username, author_display_name, content, image_url "
        "FROM bookmarks WHERE user_id=%s LIMIT %s", (uid, limit)
    )
    return [_tweet_response(s, r.tweet_id, r.author_id, r.author_username, r.author_display_name, r.content, r.image_url) for r in rows]


@app.get("/bookmarks/{user_id}/{tweet_id}")
def is_bookmarked(user_id: str, tweet_id: str):
    s = get_session()
    try:
        uid = uuid.UUID(user_id)
        tid = uuid.UUID(tweet_id)
    except ValueError:
        raise HTTPException(400, "invalid id")
    row = s.execute("SELECT tweet_id FROM bookmarks WHERE user_id=%s AND tweet_id=%s", (uid, tid)).one()
    return {"bookmarked": row is not None}


# ---------- profile edit / delete ----------

@app.patch("/users/{username}")
def update_user(username: str, body: UserUpdate):
    s = get_session()
    row = s.execute("SELECT user_id FROM users_by_username WHERE username=%s", (username,)).one()
    if not row:
        raise HTTPException(404, "user not found")
    uid = row.user_id

    sets = []
    vals = []
    for field in ("display_name", "bio", "avatar_url", "banner_url", "location", "website"):
        val = getattr(body, field)
        if val is not None:
            sets.append(f"{field}=%s")
            vals.append(val)
    if not sets:
        raise HTTPException(400, "nothing to update")

    s.execute(f"UPDATE users SET {', '.join(sets)} WHERE user_id=%s", (*vals, uid))
    s.execute(f"UPDATE users_by_username SET {', '.join(sets)} WHERE username=%s", (*vals, username))
    return get_user(username)


@app.delete("/users/{username}", status_code=204)
def delete_user(username: str):
    s = get_session()
    row = s.execute("SELECT user_id FROM users_by_username WHERE username=%s", (username,)).one()
    if not row:
        raise HTTPException(404, "user not found")
    uid = row.user_id

    # get email before deleting
    user_data = _user_by_id(s, uid)
    user_email = getattr(user_data, "email", "") if user_data else ""

    following_list = list(s.execute("SELECT followee_id FROM following WHERE user_id=%s", (uid,)))
    for f in following_list:
        s.execute("DELETE FROM followers WHERE user_id=%s AND follower_id=%s", (f.followee_id, uid))
    followers_rows = list(s.execute("SELECT follower_id FROM followers WHERE user_id=%s", (uid,)))
    for f in followers_rows:
        s.execute("DELETE FROM following WHERE user_id=%s AND followee_id=%s", (f.follower_id, uid))
    s.execute("DELETE FROM following WHERE user_id=%s", (uid,))
    s.execute("DELETE FROM followers WHERE user_id=%s", (uid,))
    s.execute("DELETE FROM tweets_by_user WHERE user_id=%s", (uid,))
    s.execute("DELETE FROM home_timeline WHERE user_id=%s", (uid,))
    s.execute("DELETE FROM notifications WHERE user_id=%s", (uid,))
    s.execute("DELETE FROM bookmarks WHERE user_id=%s", (uid,))
    s.execute("DELETE FROM conversations WHERE user_id=%s", (uid,))
    s.execute("DELETE FROM blocks WHERE user_id=%s", (uid,))
    s.execute("DELETE FROM mutes WHERE user_id=%s", (uid,))
    s.execute("DELETE FROM pinned_tweets WHERE user_id=%s", (uid,))
    s.execute("DELETE FROM users WHERE user_id=%s", (uid,))
    s.execute("DELETE FROM users_by_username WHERE username=%s", (username,))
    if user_email:
        s.execute("DELETE FROM users_by_email WHERE email=%s", (user_email,))
    return


# ---------- single tweet ----------

@app.get("/tweets/{tweet_id}")
def get_tweet(tweet_id: str):
    s = get_session()
    try:
        tid = uuid.UUID(tweet_id)
    except ValueError:
        raise HTTPException(400, "invalid tweet_id")

    all_users = s.execute("SELECT user_id FROM users LIMIT 500")
    for u in all_users:
        row = s.execute(
            "SELECT tweet_id, username, display_name, content, image_url FROM tweets_by_user WHERE user_id=%s AND tweet_id=%s",
            (u.user_id, tid),
        ).one()
        if row:
            return _tweet_response(s, row.tweet_id, u.user_id, row.username, row.display_name, row.content, row.image_url)
    raise HTTPException(404, "tweet not found")


# ---------- tweet edit ----------

@app.patch("/tweets/{tweet_id}")
def edit_tweet(tweet_id: str, body: TweetEditIn):
    s = get_session()
    try:
        tid = uuid.UUID(tweet_id)
        user_uuid = uuid.UUID(body.user_id)
    except ValueError:
        raise HTTPException(400, "invalid id")

    if len(body.content) > 280:
        raise HTTPException(400, "tweet too long")

    row = s.execute(
        "SELECT content FROM tweets_by_user WHERE user_id=%s AND tweet_id=%s", (user_uuid, tid)
    ).one()
    if not row:
        raise HTTPException(403, "tweet not found or not yours")

    s.execute(
        "UPDATE tweets_by_user SET content=%s WHERE user_id=%s AND tweet_id=%s",
        (body.content, user_uuid, tid),
    )

    all_users = s.execute("SELECT user_id FROM users LIMIT 500")
    for u in all_users:
        ht = s.execute(
            "SELECT tweet_id FROM home_timeline WHERE user_id=%s AND tweet_id=%s", (u.user_id, tid)
        ).one()
        if ht:
            s.execute(
                "UPDATE home_timeline SET content=%s WHERE user_id=%s AND tweet_id=%s",
                (body.content, u.user_id, tid),
            )

    all_users2 = s.execute("SELECT user_id FROM users LIMIT 500")
    for u in all_users2:
        bm = s.execute(
            "SELECT tweet_id FROM bookmarks WHERE user_id=%s AND tweet_id=%s", (u.user_id, tid)
        ).one()
        if bm:
            s.execute(
                "UPDATE bookmarks SET content=%s WHERE user_id=%s AND tweet_id=%s",
                (body.content, u.user_id, tid),
            )

    return {"status": "ok", "tweet_id": tweet_id, "content": body.content}


# ---------- tweet delete ----------

@app.delete("/tweets/{tweet_id}")
def delete_tweet(tweet_id: str, user_id: str = Query()):
    s = get_session()
    try:
        tid = uuid.UUID(tweet_id)
        user_uuid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(400, "invalid id")

    row = s.execute(
        "SELECT content FROM tweets_by_user WHERE user_id=%s AND tweet_id=%s", (user_uuid, tid)
    ).one()
    if not row:
        raise HTTPException(403, "tweet not found or not yours")

    s.execute("DELETE FROM tweets_by_user WHERE user_id=%s AND tweet_id=%s", (user_uuid, tid))

    all_users = s.execute("SELECT user_id FROM users LIMIT 500")
    for u in all_users:
        s.execute("DELETE FROM home_timeline WHERE user_id=%s AND tweet_id=%s", (u.user_id, tid))

    all_users2 = s.execute("SELECT user_id FROM users LIMIT 500")
    for u in all_users2:
        s.execute("DELETE FROM bookmarks WHERE user_id=%s AND tweet_id=%s", (u.user_id, tid))

    # clean pin
    s.execute("DELETE FROM pinned_tweets WHERE user_id=%s", (user_uuid,))

    return {"status": "ok"}


# ---------- tweet archive ----------

@app.post("/tweets/{tweet_id}/archive", status_code=201)
def archive_tweet(tweet_id: str, body: ArchiveIn):
    s = get_session()
    try:
        tid = uuid.UUID(tweet_id)
        user_uuid = uuid.UUID(body.user_id)
    except ValueError:
        raise HTTPException(400, "invalid id")

    row = s.execute(
        "SELECT username, display_name, content, image_url FROM tweets_by_user WHERE user_id=%s AND tweet_id=%s",
        (user_uuid, tid),
    ).one()
    if not row:
        raise HTTPException(403, "tweet not found or not yours")

    now = datetime.now(timezone.utc)
    s.execute(
        "INSERT INTO archived_tweets (user_id, tweet_id, username, display_name, content, image_url, archived_at) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s)",
        (user_uuid, tid, row.username, row.display_name, row.content, row.image_url or "", now),
    )
    s.execute("DELETE FROM tweets_by_user WHERE user_id=%s AND tweet_id=%s", (user_uuid, tid))
    all_users = s.execute("SELECT user_id FROM users LIMIT 500")
    for u in all_users:
        s.execute("DELETE FROM home_timeline WHERE user_id=%s AND tweet_id=%s", (u.user_id, tid))

    return {"status": "ok", "message": "Tweet arşivlendi"}


@app.post("/tweets/{tweet_id}/unarchive", status_code=200)
def unarchive_tweet(tweet_id: str, body: ArchiveIn):
    s = get_session()
    try:
        tid = uuid.UUID(tweet_id)
        user_uuid = uuid.UUID(body.user_id)
    except ValueError:
        raise HTTPException(400, "invalid id")

    row = s.execute(
        "SELECT username, display_name, content, image_url FROM archived_tweets WHERE user_id=%s AND tweet_id=%s",
        (user_uuid, tid),
    ).one()
    if not row:
        raise HTTPException(404, "archived tweet not found")

    s.execute(
        "INSERT INTO tweets_by_user (user_id, tweet_id, username, display_name, content, image_url) "
        "VALUES (%s, %s, %s, %s, %s, %s)",
        (user_uuid, tid, row.username, row.display_name, row.content, row.image_url or ""),
    )
    s.execute(
        "INSERT INTO home_timeline (user_id, tweet_id, author_id, author_username, author_display_name, content, image_url) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s)",
        (user_uuid, tid, user_uuid, row.username, row.display_name, row.content, row.image_url or ""),
    )
    followers = s.execute("SELECT follower_id FROM followers WHERE user_id=%s", (user_uuid,))
    for f in followers:
        s.execute(
            "INSERT INTO home_timeline (user_id, tweet_id, author_id, author_username, author_display_name, content, image_url) "
            "VALUES (%s, %s, %s, %s, %s, %s, %s)",
            (f.follower_id, tid, user_uuid, row.username, row.display_name, row.content, row.image_url or ""),
        )
    s.execute("DELETE FROM archived_tweets WHERE user_id=%s AND tweet_id=%s", (user_uuid, tid))

    return {"status": "ok", "message": "Tweet arşivden çıkarıldı"}


@app.get("/archive/{user_id}")
def list_archived(user_id: str, limit: int = 100):
    s = get_session()
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(400, "invalid user_id")

    rows = s.execute(
        "SELECT tweet_id, username, display_name, content, image_url, archived_at "
        "FROM archived_tweets WHERE user_id=%s LIMIT %s", (uid, limit)
    )
    out = []
    for r in rows:
        resp = _tweet_response(s, r.tweet_id, uid, r.username, r.display_name, r.content, r.image_url)
        resp["archived_at"] = r.archived_at.isoformat() if r.archived_at else ""
        out.append(resp)
    return out


# ---------- DM (Direct Messages) ----------

@app.post("/messages", status_code=201)
def send_message(body: SendMessageIn):
    s = get_session()
    try:
        sender = uuid.UUID(body.sender_id)
        receiver = uuid.UUID(body.receiver_id)
    except ValueError:
        raise HTTPException(400, "invalid id")

    if sender == receiver:
        raise HTTPException(400, "cannot message yourself")

    # check block
    if _is_blocked(s, receiver, sender):
        raise HTTPException(403, "Bu kullanıcıya mesaj gönderemezsin")

    sender_user = _user_by_id(s, sender)
    receiver_user = _user_by_id(s, receiver)
    if not sender_user or not receiver_user:
        raise HTTPException(404, "user not found")

    conv_id = _conversation_id(sender, receiver)
    now = datetime.now(timezone.utc)
    msg_id = uuid_from_time(now)

    s.execute(
        "INSERT INTO messages (conversation_id, message_id, sender_id, content, image_url, is_read) "
        "VALUES (%s, %s, %s, %s, %s, %s)",
        (conv_id, msg_id, sender, body.content, body.image_url or "", False),
    )

    # update conversation for sender
    s.execute(
        "INSERT INTO conversations (user_id, peer_id, peer_username, peer_display_name, peer_avatar_url, last_message, last_message_at, unread_count) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
        (sender, receiver, receiver_user.username, receiver_user.display_name,
         receiver_user.avatar_url or "", body.content[:100], now, 0),
    )

    # update conversation for receiver (increment unread)
    existing = s.execute(
        "SELECT unread_count FROM conversations WHERE user_id=%s AND peer_id=%s", (receiver, sender)
    ).one()
    unread = (existing.unread_count or 0) + 1 if existing else 1

    s.execute(
        "INSERT INTO conversations (user_id, peer_id, peer_username, peer_display_name, peer_avatar_url, last_message, last_message_at, unread_count) "
        "VALUES (%s, %s, %s, %s, %s, %s, %s, %s)",
        (receiver, sender, sender_user.username, sender_user.display_name,
         sender_user.avatar_url or "", body.content[:100], now, unread),
    )

    # notify
    _notify(s, receiver, "message", sender_user, None, body.content[:80])

    return {
        "message_id": str(msg_id),
        "conversation_id": conv_id,
        "sender_id": str(sender),
        "content": body.content,
        "image_url": body.image_url or "",
        "created_at": now.isoformat(),
    }


@app.get("/conversations/{user_id}")
def list_conversations(user_id: str):
    s = get_session()
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(400, "invalid user_id")

    rows = s.execute(
        "SELECT peer_id, peer_username, peer_display_name, peer_avatar_url, last_message, last_message_at, unread_count "
        "FROM conversations WHERE user_id=%s", (uid,)
    )
    out = []
    for r in rows:
        out.append({
            "peer_id": str(r.peer_id),
            "peer_username": r.peer_username,
            "peer_display_name": r.peer_display_name,
            "peer_avatar_url": r.peer_avatar_url or "",
            "last_message": r.last_message or "",
            "last_message_at": r.last_message_at.isoformat() if r.last_message_at else "",
            "unread_count": r.unread_count or 0,
        })
    out.sort(key=lambda x: x["last_message_at"], reverse=True)
    return out


@app.get("/messages/{user_id}/{peer_id}")
def get_messages(user_id: str, peer_id: str, limit: int = 100):
    s = get_session()
    try:
        uid = uuid.UUID(user_id)
        pid = uuid.UUID(peer_id)
    except ValueError:
        raise HTTPException(400, "invalid id")

    conv_id = _conversation_id(uid, pid)
    rows = s.execute(
        "SELECT message_id, sender_id, content, image_url, is_read FROM messages "
        "WHERE conversation_id=%s LIMIT %s", (conv_id, limit)
    )

    # mark as read
    s.execute(
        "UPDATE conversations SET unread_count=0 WHERE user_id=%s AND peer_id=%s", (uid, pid)
    )

    return [{
        "message_id": str(r.message_id),
        "sender_id": str(r.sender_id),
        "content": r.content,
        "image_url": r.image_url or "",
        "is_read": r.is_read,
        "created_at": _tweet_time(r.message_id),
    } for r in rows]


@app.get("/dm-unread/{user_id}")
def dm_unread_total(user_id: str):
    s = get_session()
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(400, "invalid user_id")
    rows = s.execute("SELECT unread_count FROM conversations WHERE user_id=%s", (uid,))
    total = sum(r.unread_count or 0 for r in rows)
    return {"count": total}


# ---------- Block / Mute ----------

@app.post("/block", status_code=201)
def block_user(body: BlockIn):
    s = get_session()
    try:
        uid = uuid.UUID(body.user_id)
        target = uuid.UUID(body.target_id)
    except ValueError:
        raise HTTPException(400, "invalid id")

    target_user = _user_by_id(s, target)
    if not target_user:
        raise HTTPException(404, "user not found")

    now = datetime.now(timezone.utc)
    s.execute(
        "INSERT INTO blocks (user_id, blocked_id, blocked_username, blocked_at) VALUES (%s, %s, %s, %s)",
        (uid, target, target_user.username, now),
    )

    # auto-unfollow both directions
    s.execute("DELETE FROM following WHERE user_id=%s AND followee_id=%s", (uid, target))
    s.execute("DELETE FROM followers WHERE user_id=%s AND follower_id=%s", (target, uid))
    s.execute("DELETE FROM following WHERE user_id=%s AND followee_id=%s", (target, uid))
    s.execute("DELETE FROM followers WHERE user_id=%s AND follower_id=%s", (uid, target))

    return {"status": "ok"}


@app.delete("/block")
def unblock_user(body: BlockIn):
    s = get_session()
    try:
        uid = uuid.UUID(body.user_id)
        target = uuid.UUID(body.target_id)
    except ValueError:
        raise HTTPException(400, "invalid id")
    s.execute("DELETE FROM blocks WHERE user_id=%s AND blocked_id=%s", (uid, target))
    return {"status": "ok"}


@app.get("/blocks/{user_id}")
def list_blocks(user_id: str):
    s = get_session()
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(400, "invalid user_id")
    rows = s.execute("SELECT blocked_id, blocked_username FROM blocks WHERE user_id=%s", (uid,))
    out = []
    for r in rows:
        u = _user_by_id(s, r.blocked_id)
        if u:
            out.append({"user_id": str(u.user_id), "username": u.username, "display_name": u.display_name,
                        "avatar_url": u.avatar_url or ""})
    return out


@app.get("/is-blocked/{user_id}/{target_id}")
def check_blocked(user_id: str, target_id: str):
    s = get_session()
    try:
        uid = uuid.UUID(user_id)
        tid = uuid.UUID(target_id)
    except ValueError:
        raise HTTPException(400, "invalid id")
    return {"blocked": _is_blocked(s, uid, tid)}


@app.post("/mute", status_code=201)
def mute_user(body: MuteIn):
    s = get_session()
    try:
        uid = uuid.UUID(body.user_id)
        target = uuid.UUID(body.target_id)
    except ValueError:
        raise HTTPException(400, "invalid id")

    target_user = _user_by_id(s, target)
    if not target_user:
        raise HTTPException(404, "user not found")

    now = datetime.now(timezone.utc)
    s.execute(
        "INSERT INTO mutes (user_id, muted_id, muted_username, muted_at) VALUES (%s, %s, %s, %s)",
        (uid, target, target_user.username, now),
    )
    return {"status": "ok"}


@app.delete("/mute")
def unmute_user(body: MuteIn):
    s = get_session()
    try:
        uid = uuid.UUID(body.user_id)
        target = uuid.UUID(body.target_id)
    except ValueError:
        raise HTTPException(400, "invalid id")
    s.execute("DELETE FROM mutes WHERE user_id=%s AND muted_id=%s", (uid, target))
    return {"status": "ok"}


@app.get("/mutes/{user_id}")
def list_mutes(user_id: str):
    s = get_session()
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(400, "invalid user_id")
    rows = s.execute("SELECT muted_id, muted_username FROM mutes WHERE user_id=%s", (uid,))
    out = []
    for r in rows:
        u = _user_by_id(s, r.muted_id)
        if u:
            out.append({"user_id": str(u.user_id), "username": u.username, "display_name": u.display_name,
                        "avatar_url": u.avatar_url or ""})
    return out


@app.get("/is-muted/{user_id}/{target_id}")
def check_muted(user_id: str, target_id: str):
    s = get_session()
    try:
        uid = uuid.UUID(user_id)
        tid = uuid.UUID(target_id)
    except ValueError:
        raise HTTPException(400, "invalid id")
    return {"muted": _is_muted(s, uid, tid)}


# ---------- Pin tweet ----------

@app.post("/pin-tweet")
def pin_tweet(body: PinTweetIn):
    s = get_session()
    try:
        uid = uuid.UUID(body.user_id)
        tid = uuid.UUID(body.tweet_id)
    except ValueError:
        raise HTTPException(400, "invalid id")

    # verify ownership
    row = s.execute(
        "SELECT content FROM tweets_by_user WHERE user_id=%s AND tweet_id=%s", (uid, tid)
    ).one()
    if not row:
        raise HTTPException(403, "tweet not found or not yours")

    s.execute("INSERT INTO pinned_tweets (user_id, tweet_id) VALUES (%s, %s)", (uid, tid))
    return {"status": "ok"}


@app.delete("/pin-tweet/{user_id}")
def unpin_tweet(user_id: str):
    s = get_session()
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(400, "invalid user_id")
    s.execute("DELETE FROM pinned_tweets WHERE user_id=%s", (uid,))
    return {"status": "ok"}


# ---------- Poll ----------

@app.post("/tweets/{tweet_id}/vote")
def vote_poll(tweet_id: str, body: PollVoteIn):
    s = get_session()
    try:
        tid = uuid.UUID(tweet_id)
        uid = uuid.UUID(body.user_id)
    except ValueError:
        raise HTTPException(400, "invalid id")

    # check if already voted
    existing = s.execute(
        "SELECT option_index FROM poll_votes WHERE tweet_id=%s AND user_id=%s", (tid, uid)
    ).one()
    if existing:
        raise HTTPException(409, "Zaten oy kullandın")

    poll = s.execute("SELECT options, votes, ends_at, total_votes FROM polls WHERE tweet_id=%s", (tid,)).one()
    if not poll:
        raise HTTPException(404, "poll not found")

    # check if poll ended
    if poll.ends_at and datetime.now(timezone.utc) > poll.ends_at.replace(tzinfo=timezone.utc):
        raise HTTPException(400, "Anket sona erdi")

    options = json.loads(poll.options)
    if body.option_index < 0 or body.option_index >= len(options):
        raise HTTPException(400, "invalid option")

    votes = json.loads(poll.votes)
    key = str(body.option_index)
    votes[key] = votes.get(key, 0) + 1
    total = (poll.total_votes or 0) + 1

    s.execute(
        "UPDATE polls SET votes=%s, total_votes=%s WHERE tweet_id=%s",
        (json.dumps(votes), total, tid),
    )
    s.execute(
        "INSERT INTO poll_votes (tweet_id, user_id, option_index) VALUES (%s, %s, %s)",
        (tid, uid, body.option_index),
    )

    return {
        "options": options,
        "votes": votes,
        "total_votes": total,
        "voted": body.option_index,
    }


@app.get("/tweets/{tweet_id}/poll")
def get_poll(tweet_id: str, user_id: str | None = Query(default=None)):
    s = get_session()
    try:
        tid = uuid.UUID(tweet_id)
    except ValueError:
        raise HTTPException(400, "invalid tweet_id")

    poll = s.execute("SELECT options, votes, ends_at, total_votes FROM polls WHERE tweet_id=%s", (tid,)).one()
    if not poll:
        raise HTTPException(404, "poll not found")

    voted = None
    if user_id:
        try:
            uid = uuid.UUID(user_id)
            v = s.execute("SELECT option_index FROM poll_votes WHERE tweet_id=%s AND user_id=%s", (tid, uid)).one()
            if v:
                voted = v.option_index
        except Exception:
            pass

    return {
        "options": json.loads(poll.options) if poll.options else [],
        "votes": json.loads(poll.votes) if poll.votes else {},
        "ends_at": poll.ends_at.isoformat() if poll.ends_at else None,
        "total_votes": poll.total_votes or 0,
        "voted": voted,
    }


# ---------- Search ----------

@app.get("/search")
def search(q: str = Query(min_length=1), type: str = Query(default="all")):
    s = get_session()
    query = q.strip().lower()
    results = {"users": [], "tweets": []}

    if type in ("all", "users"):
        # search users
        all_users = s.execute("SELECT user_id, username, display_name, bio, avatar_url, is_verified FROM users_by_username LIMIT 500")
        for u in all_users:
            if query in (u.username or "").lower() or query in (u.display_name or "").lower():
                results["users"].append({
                    "user_id": str(u.user_id),
                    "username": u.username,
                    "display_name": u.display_name,
                    "bio": u.bio or "",
                    "avatar_url": u.avatar_url or "",
                    "is_verified": getattr(u, "is_verified", False) or False,
                })
        results["users"] = results["users"][:20]

    if type in ("all", "tweets"):
        # search tweets via hashtag or content
        if query.startswith("#"):
            tag = query.lstrip("#")
            bucket = datetime.now(timezone.utc).strftime("%Y-%m-%d")
            rows = s.execute(
                "SELECT tweet_id, author_id, author_username, author_display_name, content, image_url "
                "FROM tweets_by_hashtag WHERE tag=%s AND bucket=%s LIMIT 20",
                (tag, bucket),
            )
            results["tweets"] = [_tweet_response(s, r.tweet_id, r.author_id, r.author_username, r.author_display_name, r.content, r.image_url) for r in rows]
        else:
            # scan recent tweets (limited)
            all_users = s.execute("SELECT user_id FROM users LIMIT 100")
            seen = set()
            for u in all_users:
                rows = s.execute(
                    "SELECT tweet_id, username, display_name, content, image_url FROM tweets_by_user WHERE user_id=%s LIMIT 50",
                    (u.user_id,)
                )
                for r in rows:
                    if query in (r.content or "").lower() and str(r.tweet_id) not in seen:
                        seen.add(str(r.tweet_id))
                        results["tweets"].append(
                            _tweet_response(s, r.tweet_id, u.user_id, r.username, r.display_name, r.content, r.image_url)
                        )
                        if len(results["tweets"]) >= 20:
                            break
                if len(results["tweets"]) >= 20:
                    break

    return results


# ---------- Suggested users (Who to follow) ----------

@app.get("/suggestions/{user_id}")
def suggestions(user_id: str, limit: int = 5):
    s = get_session()
    try:
        uid = uuid.UUID(user_id)
    except ValueError:
        raise HTTPException(400, "invalid user_id")

    # get who I already follow
    following_rows = s.execute("SELECT followee_id FROM following WHERE user_id=%s", (uid,))
    following_ids = {r.followee_id for r in following_rows}
    following_ids.add(uid)

    # get blocked
    blocked_rows = s.execute("SELECT blocked_id FROM blocks WHERE user_id=%s", (uid,))
    blocked_ids = {r.blocked_id for r in blocked_rows}

    all_users = s.execute("SELECT user_id, username, display_name, bio, avatar_url, is_verified FROM users_by_username LIMIT 200")
    out = []
    for u in all_users:
        if u.user_id not in following_ids and u.user_id not in blocked_ids:
            out.append({
                "user_id": str(u.user_id), "username": u.username,
                "display_name": u.display_name, "bio": u.bio or "",
                "avatar_url": u.avatar_url or "",
                "is_verified": getattr(u, "is_verified", False) or False,
            })
            if len(out) >= limit:
                break
    return out
