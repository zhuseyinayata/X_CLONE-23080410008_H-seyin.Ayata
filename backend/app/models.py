from pydantic import BaseModel, Field
from typing import Optional, List


class RegisterIn(BaseModel):
    username: str = Field(min_length=2, max_length=32)
    email: Optional[str] = ""
    password: Optional[str] = ""
    display_name: str = Field(min_length=1, max_length=64)
    bio: Optional[str] = ""
    date_of_birth: Optional[str] = ""
    avatar_url: Optional[str] = ""
    banner_url: Optional[str] = ""


class LoginIn(BaseModel):
    login: str = Field(min_length=2)  # email or username
    password: str = Field(min_length=1)


class VerifyEmailIn(BaseModel):
    email: str
    code: str


class ResendVerificationIn(BaseModel):
    email: str


class UserOut(BaseModel):
    user_id: str
    username: str
    display_name: str
    bio: str = ""
    avatar_url: str = ""
    followers_count: int = 0
    following_count: int = 0


class TweetIn(BaseModel):
    user_id: str
    content: str = Field(min_length=1, max_length=280)
    image_url: Optional[str] = ""
    quote_tweet_id: Optional[str] = ""
    poll_options: Optional[List[str]] = None
    poll_duration_hours: Optional[int] = 24


class UserUpdate(BaseModel):
    display_name: Optional[str] = None
    bio: Optional[str] = None
    avatar_url: Optional[str] = None
    banner_url: Optional[str] = None
    location: Optional[str] = None
    website: Optional[str] = None


class TweetOut(BaseModel):
    tweet_id: str
    author_id: str
    author_username: str
    author_display_name: str
    content: str
    created_at: str
    like_count: int = 0


class FollowIn(BaseModel):
    follower_id: str
    followee_id: str


class ReplyIn(BaseModel):
    user_id: str
    content: str = Field(min_length=1, max_length=280)


class RepostIn(BaseModel):
    user_id: str


class BookmarkIn(BaseModel):
    user_id: str
    tweet_id: str


class TweetEditIn(BaseModel):
    user_id: str
    content: str = Field(min_length=1, max_length=280)


class TweetDeleteIn(BaseModel):
    user_id: str


class ArchiveIn(BaseModel):
    user_id: str


class TwoFactorToggleIn(BaseModel):
    user_id: str
    enabled: bool


class LoginOtpVerifyIn(BaseModel):
    user_id: str
    code: str


# --- DM ---

class SendMessageIn(BaseModel):
    sender_id: str
    receiver_id: str
    content: str = Field(min_length=1, max_length=1000)
    image_url: Optional[str] = ""


# --- Block / Mute ---

class BlockIn(BaseModel):
    user_id: str
    target_id: str


class MuteIn(BaseModel):
    user_id: str
    target_id: str


# --- Pin ---

class PinTweetIn(BaseModel):
    user_id: str
    tweet_id: str


# --- Poll vote ---

class PollVoteIn(BaseModel):
    user_id: str
    option_index: int


# --- Search ---

class SearchIn(BaseModel):
    query: str = Field(min_length=1, max_length=200)
