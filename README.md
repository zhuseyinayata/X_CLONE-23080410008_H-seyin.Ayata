# X_CLONE-23080410008_H-seyin.Ayata

## X Clone with ScyllaDB

Ogrenci: Huseyin Ayata
Okul No: 23080410008
Bolum: Bilgisayar Muhendisligi (3. Sinif)
Ders: NoSQL Veritabani Sistemleri — Hafta 7 Lab

## Proje Aciklamasi

X (Twitter) clone backend ve frontend uygulamasi. ScyllaDB uzerinde query-driven design, denormalizasyon, bucketing ve counter tablolari kullanarak sosyal ag ozelliklerini implemente eder. Backend FastAPI (Python), frontend React + TypeScript + Vite ile yazilmistir. Tum sistem `docker compose up -d` ile tek komutla ayaga kalkar.

**Teknolojiler:** Python 3.11, FastAPI, ScyllaDB (cassandra-driver), React 18, Vite, TypeScript, Docker Compose

## Hizli Baslangic

```bash
git clone https://github.com/<kullanici>/xclone.git
cd xclone
docker compose up -d --build
```

ScyllaDB ilk kalkista ~30-60 saniye surer. Backend otomatik olarak ScyllaDB hazir olana kadar bekler ve `schema.cql` dosyasini uygular.

```bash
# Sistem hazir mi kontrol et
curl http://localhost:3000/health
# Beklenen: {"status":"ok","scylla":"up"}
```

### Erisim Adresleri

| Servis | URL |
|--------|-----|
| Backend API | http://localhost:3000 |
| Frontend UI | http://localhost:5173 |
| Swagger Docs | http://localhost:3000/docs |
| ScyllaDB CQL | `docker exec -it xclone-scylla cqlsh` |

## Mimari

```
+-----------+       +----------+       +-----------+
|  Frontend | ----> | Backend  | ----> | ScyllaDB  |
| React+Vite|  HTTP | FastAPI  |  CQL  | :9042     |
| :5173     |       | :3000    |       | 27 tablo  |
+-----------+       +----------+       +-----------+

Fan-out on Write:
  Tweet atildiginda:
    1. tweets_by_user        (yazarin profili)
    2. home_timeline         (her takipcinin timeline'i)
    3. tweets_by_hashtag     (parse edilen #hashtagler)
    4. hashtag_daily_counts  (trending counter)
```

## API Endpoint Listesi

### Zorunlu Endpoint'ler

| Method | Path | Aciklama | Status |
|--------|------|----------|--------|
| GET | `/health` | ScyllaDB baglanti kontrolu | 200 |
| POST | `/register` | Kullanici kayit `{username, display_name, bio?}` | 201 |
| GET | `/users/:username` | Profil (display_name, bio, followers_count, following_count) | 200 |
| POST | `/tweets` | Tweet olustur `{user_id, content}` max 280 char | 201 |
| GET | `/users/:username/tweets` | Kullanicinin tweetleri (DESC sirali) | 200 |
| GET | `/timeline/:user_id` | Home timeline (fanout-on-write) | 200 |
| POST | `/follow` | Takip et `{follower_id, followee_id}` | 201 |
| DELETE | `/follow` | Takibi birak | 200 |
| POST | `/tweets/:tweet_id/like` | Like — COUNTER increment | 201 |
| GET | `/tweets/:tweet_id/likes` | Like sayisini dondur | 200 |
| GET | `/hashtags/:tag` | Bugunun hashtag tweetleri (bucketing) | 200 |
| GET | `/hashtags/:tag?date=YYYY-MM-DD` | Belirli gunun hashtag tweetleri | 200 |

### Ek Endpoint'ler

| Method | Path | Aciklama |
|--------|------|----------|
| GET | `/trending` | Gundemdeki hashtagler (counter tablosu) |
| GET | `/search?q=...` | Tweet ve kullanici arama |
| POST | `/tweets/:id/replies` | Yanit yaz |
| GET | `/tweets/:id/replies` | Yanitlari getir |
| POST | `/tweets/:id/repost` | Repost yap |
| GET | `/tweets/:id/liked-by` | Begenen kullanicilar |
| GET | `/tweets/:id/reposted-by` | Repost eden kullanicilar |
| POST | `/bookmarks` | Yer isareti ekle |
| GET | `/bookmarks/:user_id` | Yer isaretleri listele |
| POST | `/messages` | DM gonder |
| GET | `/conversations/:user_id` | DM konusmalari |
| GET | `/notifications/:user_id` | Bildirimler |
| POST | `/block` | Kullanici engelle |
| POST | `/mute` | Kullanici sessizlestir |

## Ornek curl Istekleri

```bash
# 1. Health check
curl http://localhost:3000/health

# 2. Kullanici kayit (basit format)
curl -sX POST http://localhost:3000/register \
  -H "Content-Type: application/json" \
  -d '{"username":"alice","display_name":"Alice"}'
# Donus: {"user_id":"...","username":"alice",...}

# 3. Kullanici kayit (email + sifre ile)
curl -sX POST http://localhost:3000/register \
  -H "Content-Type: application/json" \
  -d '{"username":"bob","display_name":"Bob Yilmaz","email":"bob@test.com","password":"sifre123","bio":"Yazilimci"}'

# 4. Duplicate username (409 hatasi)
curl -sX POST http://localhost:3000/register \
  -H "Content-Type: application/json" \
  -d '{"username":"alice","display_name":"Alice2"}'
# Donus: 409 - "Bu kullanici adi zaten alinmis"

# 5. Profil goruntule
curl http://localhost:3000/users/alice
# Donus: {"user_id":"...","username":"alice","display_name":"Alice","followers_count":0,"following_count":0,...}

# 6. Tweet at (user_id'yi register'dan al)
curl -sX POST http://localhost:3000/tweets \
  -H "Content-Type: application/json" \
  -d '{"user_id":"<ALICE_UUID>","content":"Merhaba NoSQL! #scylladb #yazilim"}'
# Donus: 201 - {"tweet_id":"...","content":"...","like_count":0,...}

# 7. Kullanici tweetleri (DESC sirali)
curl http://localhost:3000/users/alice/tweets

# 8. Kullanici tweetleri (cursor pagination)
curl "http://localhost:3000/users/alice/tweets?limit=5&cursor=<TWEET_ID>"

# 9. Follow: bob -> alice
curl -sX POST http://localhost:3000/follow \
  -H "Content-Type: application/json" \
  -d '{"follower_id":"<BOB_UUID>","followee_id":"<ALICE_UUID>"}'

# 10. Home timeline (bob, alice'in tweetlerini gorur)
curl http://localhost:3000/timeline/<BOB_UUID>

# 11. Like (COUNTER)
curl -sX POST http://localhost:3000/tweets/<TWEET_ID>/like
curl -sX POST http://localhost:3000/tweets/<TWEET_ID>/like
curl http://localhost:3000/tweets/<TWEET_ID>/likes
# Donus: {"tweet_id":"...","like_count":2}

# 12. Hashtag (bugun — bucketing)
curl http://localhost:3000/hashtags/scylladb

# 13. Hashtag (belirli gun)
curl "http://localhost:3000/hashtags/scylladb?date=2026-04-09"

# 14. Trending
curl http://localhost:3000/trending
```

## ScyllaDB Sema Aciklamasi

`schema.cql` dosyasinda 27 tablo tanimlidir. Backend ilk kalktiginda `CREATE KEYSPACE IF NOT EXISTS` + `CREATE TABLE IF NOT EXISTS` ile idempotent migration uygular.

### Temel Tablolar

| Tablo | Partition Key | Clustering Key | Amac |
|-------|--------------|----------------|------|
| `users` | `user_id (UUID)` | — | Kullanici canonical kaydi |
| `users_by_username` | `username (TEXT)` | — | Username unique kontrolu + login lookup |
| `users_by_email` | `email (TEXT)` | — | Email ile login lookup |
| `tweets_by_user` | `user_id` | `tweet_id DESC` | Kullanicinin kendi tweetleri |
| `home_timeline` | `user_id` | `tweet_id DESC` | Fanout-on-write home timeline |
| `following` | `user_id` | `followee_id` | Kimi takip ediyorum |
| `followers` | `user_id` | `follower_id` | Beni kim takip ediyor |
| `tweets_by_hashtag` | `(tag, bucket)` | `tweet_id DESC` | Hashtag akisi — **BUCKETING** |
| `tweet_likes` | `tweet_id` | — | **COUNTER** tablo — like sayaci |
| `tweet_reposts` | `tweet_id` | — | **COUNTER** tablo — repost sayaci |
| `tweet_reply_counts` | `tweet_id` | — | **COUNTER** tablo — reply sayaci |
| `hashtag_daily_counts` | `bucket` | `tag` | **COUNTER** tablo — trending icin gunluk sayac |

### Tasarim Kararlari

#### 1. Query-Driven Design
Her tablo belirli bir sorgu icin optimize edilmistir. JOIN yoktur.

- `tweets_by_user` → "Kullanicinin son N tweeti" → `WHERE user_id=? LIMIT N`
- `home_timeline` → "Takip ettiklerimin tweetleri" → `WHERE user_id=? LIMIT 50`
- `tweets_by_hashtag` → "#scylladb tweetleri" → `WHERE tag=? AND bucket=? LIMIT 50`

#### 2. Denormalizasyon
Ayni tweet verisi birden fazla tabloda tutulur:
- `tweets_by_user` — yazarin profil sayfasi
- `home_timeline` — her takipcinin timeline'i (fanout-on-write)
- `tweets_by_hashtag` — hashtag akisi

Her tabloda yazar bilgisi (username, display_name) denormalize saklanir — okuma aninda tek partition scan yeterli, JOIN yok.

#### 3. Bucketing — Hot Partition Onleme
`tweets_by_hashtag` tablosunda partition key `(tag, bucket)` seklindedir:
```sql
PRIMARY KEY ((tag, bucket), tweet_id)
```
`bucket` = gunluk tarih (YYYY-MM-DD). Populer bir hashtag tek partition'da milyonlarca satir biriktirmez — her gun yeni partition olusur.

#### 4. COUNTER Tablosu
ScyllaDB'de counter column'lar non-counter column'larla ayni tabloda bulunamaz. Bu yuzden ayri tablolar:
```sql
CREATE TABLE tweet_likes (
    tweet_id TIMEUUID PRIMARY KEY,
    like_count COUNTER
);
```
Atomik arttirma: `UPDATE tweet_likes SET like_count = like_count + 1 WHERE tweet_id = ?`

#### 5. TIMEUUID + CLUSTERING ORDER DESC
`tweet_id` tipi `TIMEUUID` — hem unique ID hem dogal zaman siralamasi. `CLUSTERING ORDER BY (tweet_id DESC)` ile en yeni tweet partition basinda durur — verimli okuma.

#### 6. Fanout-on-Write
Tweet atildiginda yazarin tum takipcilerinin `home_timeline` tablosuna ayri satirlar yazilir. Okuma O(1) partition scan. Kucuk-orta olcekte optimal; cok buyuk takipci sayisinda hibrit stratejiye gecilebilir.

## Pagination (Bonus C)

Tweet ve timeline endpoint'lerinde cursor-based pagination desteklenir:

```bash
# Ilk sayfa
GET /users/alice/tweets?limit=5

# Sonraki sayfa (next_cursor degerini kullan)
GET /users/alice/tweets?limit=5&cursor=<tweet_id>
```

Response formati:
```json
{
  "tweets": [...],
  "next_cursor": "cfcd903e-33f9-11f1-be67-199a2c75d2ea"
}
```
`next_cursor` null ise son sayfadasiniz.

## Bonus Ozellikler

| Bonus | Aciklama |
|-------|----------|
| **A: Frontend UI (+1p)** | Tam X/Twitter benzeri koyu temali React SPA — timeline, tweet compose, profil, hashtag, DM, bildirimler, arama |
| **B: requests.http (+1p)** | Tum endpoint'ler icin VS Code REST Client formati test dosyasi |
| **C: Pagination (+1p)** | `?cursor=<tweet_id>&limit=N` ile cursor-based pagination |

## Durdurma / Sifirlama

```bash
# Container'lari durdur
docker compose down

# Container + verileri sil (temiz baslangic)
docker compose down -v

# Loglari izle
docker compose logs -f backend
docker compose logs -f scylla
```

## Varsayimlar ve Trade-Off'lar

- **Replication Factor:** `SimpleStrategy` RF=1, tek node gelistirme icin. Uretimde `NetworkTopologyStrategy` + RF>=3.
- **Fanout-on-Write:** Takipci sayisi dusuk oldugu surece optimal. Yuksek takipci sayisinda hibrit stratejiye gecilebilir.
- **Follower Count:** `SELECT COUNT(*)` ile — kucuk olcek icin yeterli, uretimde ayri counter tablosu onerililr.
- **Hashtag Regex:** `#(\w+)` — Python `\w` Unicode modunda Turkce karakterleri de yakalar.
- **CORS:** `*` — gelistirme kolayligi icin, uretimde kisitlanmali.
