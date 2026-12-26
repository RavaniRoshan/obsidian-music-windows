# Sources, protocols and endpoints

Reference of every network service the Windows app talks to, ported from the Android app.
All requests are made from the Electron **main process** except image loading in the renderer.

## Ranking

| Rank | Kind | Name | Enabled by default |
|---:|---|---|---|
| 1 | `addon` | Your addon servers (REST, OpenSubsonic, Jellyfin) | only if added |
| 2 | `monochrome` | Native Lossless (Monochrome) | only when playback quality = Native Lossless |
| 3 | `jiosaavn` | JioSaavn | off (`jiosaavn_enabled = false`) |
| 4 | `youtube` | YouTube Music | always |

`src/main/sources/SourceRegistry.ts` builds the active list in this order.
`src/main/sources/SourceResolver.ts` races non-YouTube sources for lossless/Dolby requests and falls back to YouTube.

## YouTube Music (catalogue + stream)

### Catalogue — `youtubei.js` 18.3.0 (`Innertube.music`, client `WEB_REMIX` / `YTMUSIC`)

| Action | youtubei.js call | Equivalent Android endpoint |
|---|---|---|
| Search (All/Songs/Videos/Albums/Artists/Playlists) | `innertube.music.search(query, { type })` | `POST https://music.youtube.com/youtubei/v1/search?prettyPrint=false` |
| Suggestions | `innertube.music.getSearchSuggestions(query)` | `POST https://music.youtube.com/youtubei/v1/music/get_search_suggestions` |
| Home | `innertube.music.getHomeFeed()` | `POST https://music.youtube.com/youtubei/v1/browse` (`browseId=FEmusic_home`) |
| Explore | `innertube.music.getExplore()` | `browse` (`FEmusic_moods_and_genres`) |
| Artist | `innertube.music.getArtist(browseId)` | `browse` with `UC…`/`FE…` browseId |
| Album | `innertube.music.getAlbum(browseId)` | `browse` with `MPRE…`/`OLAK5uy_…` |
| Playlist | `innertube.music.getPlaylist(browseId)` | `browse` with `VL…`/`PL…` |
| Lyrics (plain) | `innertube.music.getLyrics(videoId)` | `POST https://music.youtube.com/youtubei/v1/next` |
| Video metadata | `innertube.getBasicInfo(videoId, { client: 'IOS' })` | `POST https://www.youtube.com/youtubei/v1/player` |

Android search filter params (kept in the reverse-engineering doc): Songs `EgWKAQIIAWoKEAkQChAFEAMQBA==`,
Videos `EgWKAQIQAWoKEAkQChAFEAMQBA==`, Albums `EgWKAQIYAWoKEAkQChAFEAMQBA==`,
Artists `EgWKAQIgAWoKEAkQChAFEAMQBA==`, Playlists `EgWKAQIoAWoKEAkQChAFEAMQBA==` (`core/music/SearchFilter.kt`).

### Stream URLs — `yt-dlp.exe` sidecar (primary), `youtubei.js` clients (verified fallback)

- `src/main/sources/youtube/YouTubeStreamResolver.ts`
- Invocation: `yt-dlp.exe --no-warnings --no-playlist --skip-download -f bestaudio/best -J https://www.youtube.com/watch?v=<videoId>`
  - The JSON gives the selected format's `url`, `ext`, `acodec`, `abr`, `asr`, `audio_channels`, `duration`, `format_id`, `http_headers`.
  - Resolved URLs are cached for 4 hours (max 48 entries) and invalidated when the `expire` query parameter is within 2 minutes.
  - Every URL is range-probed before use: `Range: bytes=0-63` and a mid-file range, with retries
    (fresh googlevideo URLs often answer 403 for the first ~1 s). URLs that only serve the first 1 MB are rejected.
- Fallback clients in order: `IOS`, `ANDROID_VR`, `ANDROID`, `WEB`, `MWEB`, `YTMUSIC` via `youtubei.js` `getBasicInfo`.
  (At the time of writing, only `IOS` returns unauthenticated direct audio URLs, and they are capped to the
  first 1 MB, so the yt-dlp path is the one that actually serves full audio.)
- `yt-dlp.exe` location: `tools/yt-dlp.exe` in dev, `resources/bin/yt-dlp.exe` in packaged builds.
- Upstream reference: `core/sources/YouTubeInnertubeResolver.kt`, `core/sources/ObsidianPoTokenBridge.kt`, `core/sources/YouTubeSource.kt`.

## Monochrome — "Native Lossless"

Implemented in `src/main/sources/monochrome/`.
User-Agent: `ObsidianMusic/3.5.4 (Android)` (same as Android, kept for compatibility).

| Purpose | Request |
|---|---|
| Search | `GET https://apiv2.monochrome.st/catalog/search/tracks?q=<encoded>&limit=<1..25>` |
| Stream / listen | `GET https://apiv2.monochrome.st/listen/<id>?q=lossless\|high\|low&s=<session>[&n=1]` |
| Stream (default/api_v2) | `GET https://apiv2.monochrome.st/default/track/<id>?s=<session>` |
| Session exchange | `POST https://apiv2.monochrome.st/session` · body `{"token":"<turnstile token>"}` · response `{"session":"…","expires":…}` |
| Challenge | iframe `https://monochrome.st/challenge`; posts `{type:'monochrome-challenge', state:'interactive'\|'done'\|'error', token}` to the parent |

- The challenge iframe only calls `window.parent.postMessage()` for a fixed list of origins
  (`tauri://localhost`, `http://tauri.localhost`, `https://tauri.localhost`). The Windows app intercepts
  `http://tauri.localhost` in a dedicated Electron session and serves the wrapper page there, so the iframe
  recognises `location.ancestorOrigins[0]` and broadcasts its token.
- Session token stored in settings (`monochrome_session_token`, `monochrome_session_expires_sec`),
  validated with a 60 s safety margin, renewed 120 s before expiry.
- Tiers: `HI_RES_LOSSLESS`, `LOSSLESS`, `DOLBY_ATMOS` (`DOLBY_ATMOS_EAC3_HIGH`), `HIGH`, `LOW`;
  `fallbackChain()` (see `src/main/sources/monochrome/MonochromeQuality.ts`).
- Stream probe: `Range: bytes=0-63`, format inference from content type + magic bytes, FLAC STREAMINFO parser
  (`src/main/sources/audio/FlacInfo.ts`).
- Upstream reference: `core/sources/monochrome/MonochromeSource.kt`, `MonochromeSessionManager.kt`, `MonochromeQuality.kt`.

## JioSaavn

Implemented in `src/main/sources/jiosaavn/`.

| Purpose | Request |
|---|---|
| Search | `GET https://www.jiosaavn.com/api.php?__call=search.getResults&_format=json&_marker=0&api_version=4&ctx=android&q=<q>&p=1&n=10` |
| Track details | `GET https://www.jiosaavn.com/api.php?__call=song.getDetails&_format=json&_marker=0&api_version=4&ctx=android&pids=<id>` |

Headers: `User-Agent: Mozilla/5.0 (Windows NT 10.0; Win64; x64)`, `Accept: application/json`,
`X-Forwarded-For: 49.36.0.1`.
`more_info.encrypted_media_url` is DES/ECB/PKCS5 with key `38346591` (implemented with 3DES-EDE and
K1=K2=K3 because OpenSSL 3 dropped single DES). When `more_info["320kbps"] == "true"` the
`_(48|96|160|320).(mp4|aac|mp3)` rendition is rewritten to `_320.<ext>`. Streams ≤ 160 kbps are rejected.
3 consecutive failures → 45 s cooldown. Disabled by default.
Upstream reference: `core/sources/jiosaavn/JioSaavnService.kt`, `JioSaavnSource.kt`.

## Addon servers

Implemented in `src/main/sources/addon/`.

### Identification (first success wins)

`<base>/manifest.json` → `<base>` → `<base>/info` → `<base>/health` → `<base>/rest/ping.view?f=json&v=1.16.1&c=Obsidian`
→ `<base>/System/Info/Public` → direct `GET <base>/search?q=test` (synthesises a manifest).
`<base>` is the pasted URL without trailing slash and without `/manifest.json`; query strings are preserved as base
query params.

### REST manifest

```json
{
  "id": "my-addon",
  "name": "My Addon",
  "version": "1.0.0",
  "resources": ["search", "stream"],
  "settings": [{ "key": "quality", "default": "FLAC", "options": ["128", "320", "FLAC", "Hi-Res"] }],
  "allowDownloads": true,
  "lossless": true,
  "hiRes": true,
  "dolbyAtmos": false,
  "checkValidLossless": false
}
```

- Search: `GET <base>/search?q=<query>&quality=<matched option>&atmos=<matched option|auto>`
  - `quality` option matching: lossless → hi-res/hi_res/hires/24-bit/max/master/studio/ultra then
    lossless/flac/alac/wav/aiff/cd; high → high/320; low → low/128; else exact match.
  - `atmos` → `always`/`true`/`on` (first declared) when Dolby Atmos is requested, else `auto`.
  - Response: JSON array, or object with `tracks`, `items`, `results`, `songs`, `records`, `entries`, `list`,
    or a wrapper `data`/`result`/`payload`/`response` containing one of those.
    Track fields: `id`/`trackId`/`songId`/`videoId`, `title`/`name`, `artist`/`artistName`/`artists`/`author`, `album`, `duration`/`durationMs`/`durationSec`/`length`, `artworkURL`/`cover`/`thumbnail`/`image`, `format`, `audioQuality`, `isrc`, `isDolbyAtmos`/`atmos`.
- Stream: `GET <base>/stream/<id>?<settings>` (falls back to `GET <base>/stream?id=<id>&<settings>` on 404/405).
  Response JSON: `{ "url": "…" }` or a list under `streams`/`sources`/`urls`/`formats`/`qualities`; optional
  `format`, `quality`, `codec`, `sampleRate`, `bitDepth`, `bitrate`, `headers`. Embedded `manifest` (HLS/DASH) is
  recognised but not playable in the Windows port.

### OpenSubsonic

- Ping: `GET <base>/rest/ping.view?f=json&v=1.16.1&c=Obsidian`
- Search: `GET <base>/rest/search3.view?f=json&v=1.16.1&c=Obsidian&query=<q>&songCount=20`
  - Reads `subsonic-response.searchResult3.song` (array or object).
- Stream: `GET <base>/rest/stream.view?v=1.16.1&c=Obsidian&id=<id>&format=raw` (lossless) or `maxBitRate=128` (low).

### Jellyfin / Emby

- Info: `GET <base>/System/Info/Public` (requires `ServerName`, `Id`, `Version`)
- Search: `GET <base>/Items?searchTerm=<q>&IncludeItemTypes=Audio&Recursive=true&Limit=20&Fields=MediaSources`
  - Reads `Items[]` (`Id`, `Name`, `Artists`, `RunTimeTicks`).
- Stream: `GET <base>/Audio/<encoded id>/stream?static=true`

Upstream reference: `core/sources/addon/AddonClient.kt`, `AddonModels.kt`, `SourceFormats.kt`, `AddonSource.kt`.

## Lyrics providers

Implemented in `src/main/lyrics/providers.ts`. All requests use `User-Agent: Obsidian/1.0` and a 6 s timeout unless noted.
Provider key → endpoint:

| Key | Label | Request(s) |
|---|---|---|
| `LRC_RED` | lrc.red | `GET https://lrc.red/search.json?q=<title> <artist>` then `GET https://lrc.red/s/<ISRC>.ttml` |
| `BINI_LYRICS` | BiniLyrics | `GET https://lyrics-api.binimum.org/?track=<t>&artist=<a>&album=<al>&duration=<s>` (or `?isrc=`) → `results[0].lyricsUrl` → TTML |
| `BETTER_LYRICS` | BetterLyrics | `GET https://lyrics-api.boidu.dev/getLyrics?s=<t>&a=<a>&d=<s>&al=<al>` |
| `BETTER_LYRICS_PORTATO` | BetterLyrics Portato | `GET https://lyrics-api.boidu.dev/qq/getLyrics?s=<t>&a=<a>&d=<s>&al=<al>` |
| `PAXSENIX` | PaxSenix | Apple Music token scrape (`https://music.apple.com/us/browse` → `/assets/index-*.js` → `developerToken|jwt`) → `GET https://amp-api.music.apple.com/v1/catalog/us/search?term=<t a>&types=songs&limit=10&l=en-US` → `GET https://lyrics.paxsenix.org/apple-music/lyrics?id=<id>&ttml=true` |
| `PAXSENIX_SPOTIFY` | PaxSenix: Spotify | needs `PAXSENIX_API_KEY` env var (or setting) → `https://api.paxsenix.org/lyrics…` |
| `PAXSENIX_MUSIXMATCH` | PaxSenix: Musixmatch | needs `PAXSENIX_API_KEY` → `https://api.paxsenix.org/lyrics/musixmatch?t=&a=&d=` |
| `LYRICS_PLUS` | LyricsPlus | Mirrors: `https://lyricsplus.prjktla.my.id`, `https://lyricsplus.atomix.one`, `https://lyricsplus.binimum.org`, `https://lyricsplus.prjktla.workers.dev`, `https://lyricsplus-seven.vercel.app`, `https://lyrics-plus-backend.vercel.app` → `GET <mirror>/v2/lyrics/get?title=&artist=&duration=&album=&isrc=` |
| `UNISON` | Unison | `GET https://unison.boidu.dev/lyrics?song=<t>&artist=<a>&album=<al>&duration=<s>` |
| `YOUTUBE_TRANSCRIPT` | YouTube captions | `youtubei.js` `getBasicInfo(videoId).captions.caption_tracks[].base_url` + `&fmt=json3` |
| `YOUTUBE_MUSIC` | YouTube Music | `youtubei.js` `music.getLyrics(videoId)` |
| `MEGALOBIZ` | Megalobiz (hidden) | `GET https://www.megalobiz.com/searchall?qry=<artist> <title>` → `/lrc/maker/download/…` page scrape |
| `KUGOU` | KuGou | `GET https://mobileservice.kugou.com/api/v3/search/song?version=9108&plat=0&pagesize=8&showtype=0&keyword=…` → `GET https://lyrics.kugou.com/search?ver=1&man=yes&client=pc&hash=…` → `GET https://lyrics.kugou.com/download?fmt=lrc&charset=utf8&client=pc&ver=1&id=&accesskey=` (base64 content) |
| `LRCLIB` | LRCLIB | `GET https://lrclib.net/api/get?track_name=&artist_name=&duration=` then `GET https://lrclib.net/api/search?track_name=&artist_name=` → `syncedLyrics` |
| `MUSIXMATCH` | Musixmatch | secret scrape from `https://www.musixmatch.com/search` scripts, `https://apic.musixmatch.com/ws/1.1/token.get`, `track.search`, `track.richsync.get`, `track.subtitle.get` (HMAC-SHA1 signed with `yyyyMMdd` UTC date) |
| `GENIUS` | Genius | `GET https://genius.com/api/search/multi?q=` → song hit URL → HTML scrape (`div[data-lyrics-container=true]`) |
| `LOCAL` | Local .lrc file | reads `<audio basename>.lrc` next to a local file |

Order and enabled set come from settings (`lyrics_source_order`, `lyrics_sources`); by default all offered sources are enabled
in the order above. Translation: `POST https://translate.googleapis.com/translate_a/single` with
`client=dict-chrome-ex&sl=auto&tl=<lang>&dt=t&q=<batch>`.
Upstream reference: `core/data/lyrics/*.kt`.

## Spotify import

Implemented in `src/main/imports/SpotifyScraper.ts`.

- `GET https://open.spotify.com/embed/<playlist|album|track>/<id>` → parse `__NEXT_DATA__`
  (`props.pageProps.state.data.entity`).
- Anonymous token: from `__NEXT_DATA__` (`props.pageProps.state.settings.session.accessToken`), from the HTML regex
  `"accessToken":"…"`, or `GET https://open.spotify.com/get_access_token?reason=transport&productType=embed`.
- Full playlist paging: `GET https://api-partner.spotify.com/pathfinder/v1/query?operationName=fetchPlaylist&variables=<...>&extensions={"persistedQuery":{"version":1,"sha256Hash":"91d4c2bc3e0cd1bc672281c4f1f59f43ff55ba726ca04a45810d99bd091f3f0e"}}`
  with `Authorization: Bearer <token>`, `limit=100`, `offset` paging; reads `data.playlistV2.content.items[].itemV2.data`.
- Tracks are then matched to YouTube Music with `TrackMatcher` (`src/main/imports/SpotifyImporter.ts`).
- Short links: `spotify.link` / `spotify.app.link` followed for up to 5 redirects.
- Upstream reference: `core/data/repository/SpotifyScraper.kt`, `SpotifyRepository.kt`.

## Other services

- **Google Translate** (lyrics translation): `POST https://translate.googleapis.com/translate_a/single`.
- **GitHub release check**: `GET https://api.github.com/repos/Varun7009/Obsidian-Music/releases/latest`.
- **Thumbnails / artwork**: `https://yt3.googleusercontent.com/...`, `https://lh3.googleusercontent.com/...`,
  `https://i.ytimg.com/vi/<id>/hqdefault.jpg`, or whatever URL an addon/Monochrome search returns.
- **Electron default session**: only for the app's own `obsidian://artwork` protocol and the localhost stream proxy.

## Local endpoints

- Stream proxy: `http://127.0.0.1:<random port>/audio/<token>` (range requests, CORS `*`),
  `/health` → `{"ok":true}`, `/challenge` → Monochrome challenge wrapper HTML.
- Artwork protocol: `obsidian://artwork?path=<url-encoded absolute path inside userData/artwork>`.
