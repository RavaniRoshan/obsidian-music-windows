/**
 * SQLite schema. Tables mirror the Android Room database (AppDatabase v15) columns 1:1
 * where they exist, plus desktop-only tables (local_tracks, local_folders, lyrics_cache, stream_cache).
 */

export const SCHEMA_VERSION = 1

export const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS playlists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  isLikedSongs INTEGER NOT NULL DEFAULT 0,
  isDownloadFolder INTEGER NOT NULL DEFAULT 0,
  coverArtUrl TEXT,
  trackCount INTEGER NOT NULL DEFAULT 0,
  spotifyPlaylistId TEXT,
  syncState TEXT NOT NULL DEFAULT 'IDLE',
  syncProgress INTEGER NOT NULL DEFAULT 0,
  syncTotal INTEGER NOT NULL DEFAULT 0,
  lastPlayedTimestamp INTEGER NOT NULL DEFAULT 0,
  customCoverUri TEXT
);

CREATE TABLE IF NOT EXISTS playlist_tracks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  playlistId INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  videoId TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  thumbnailUrl TEXT NOT NULL DEFAULT '',
  timestamp INTEGER NOT NULL,
  occurrence INTEGER NOT NULL DEFAULT 0,
  sourcePosition INTEGER NOT NULL DEFAULT 2147483647,
  recordingLanguage TEXT,
  durationSec INTEGER,
  UNIQUE (playlistId, videoId, occurrence)
);
CREATE INDEX IF NOT EXISTS idx_playlist_tracks_playlist ON playlist_tracks(playlistId);

CREATE TABLE IF NOT EXISTS tracks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  thumbnailUrl TEXT NOT NULL DEFAULT '',
  spotifyTrackId TEXT UNIQUE,
  videoId TEXT
);

CREATE TABLE IF NOT EXISTS playlist_track_cross_ref (
  playlistId INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
  trackId TEXT NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
  orderIndex INTEGER NOT NULL,
  PRIMARY KEY (playlistId, trackId)
);

CREATE TABLE IF NOT EXISTS downloads (
  videoId TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  thumbnailUrl TEXT NOT NULL DEFAULT '',
  localArtworkPath TEXT,
  localFilePath TEXT,
  progress REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'PENDING',
  addedAt INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS history (
  videoId TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  uploader TEXT NOT NULL DEFAULT '',
  thumbnailUrl TEXT NOT NULL DEFAULT '',
  timestampMs INTEGER NOT NULL,
  timestampStr TEXT NOT NULL DEFAULT '',
  playCount INTEGER NOT NULL DEFAULT 1,
  lastSource TEXT NOT NULL DEFAULT 'home'
);

CREATE TABLE IF NOT EXISTS search_history (
  videoId TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  uploader TEXT NOT NULL DEFAULT '',
  thumbnailUrl TEXT NOT NULL DEFAULT '',
  timestampMs INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS home_shelves (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  subtitle TEXT NOT NULL DEFAULT '',
  displayOrder INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS home_tracks (
  videoId TEXT NOT NULL,
  shelfId TEXT NOT NULL,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  thumbnailUrl TEXT NOT NULL DEFAULT '',
  durationSeconds INTEGER NOT NULL DEFAULT 0,
  isOfficial INTEGER NOT NULL DEFAULT 0,
  type TEXT NOT NULL DEFAULT 'song',
  browseId TEXT,
  displayOrder INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (videoId, shelfId)
);

CREATE TABLE IF NOT EXISTS local_tracks (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  artist TEXT NOT NULL,
  album TEXT,
  albumArtist TEXT,
  durationSec REAL,
  trackNo INTEGER,
  discNo INTEGER,
  year TEXT,
  genre TEXT,
  artworkPath TEXT,
  fileSize INTEGER NOT NULL DEFAULT 0,
  mtimeMs INTEGER NOT NULL DEFAULT 0,
  addedAt INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS local_folders (
  path TEXT PRIMARY KEY,
  addedAt INTEGER NOT NULL,
  lastScanAt INTEGER
);

CREATE TABLE IF NOT EXISTS lyrics_cache (
  key TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  payload TEXT NOT NULL,
  updatedAt INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS stream_cache (
  key TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  updatedAt INTEGER NOT NULL
);
`
