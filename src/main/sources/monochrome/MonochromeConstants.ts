/**
 * Constants shared by the Monochrome ("Native Lossless") source, session manager and proxy.
 * Mirrors com.varun.obsidian.core.sources.monochrome.MonochromeSource companion object.
 */
export const MONOCHROME_API_V2_DEFAULT_BASE = 'https://apiv2.monochrome.st/default'
export const MONOCHROME_API_V2_CATALOG_BASE = 'https://apiv2.monochrome.st/catalog'
export const MONOCHROME_API_V2_LISTEN_BASE = 'https://apiv2.monochrome.st/listen'
export const MONOCHROME_SESSION_ENDPOINT = 'https://apiv2.monochrome.st/session'
export const MONOCHROME_CHALLENGE_URL = 'https://monochrome.st/challenge'
export const MONOCHROME_USER_AGENT = 'ObsidianMusic/3.5.4 (Android)'
export const MONOCHROME_TAG = 'Monochrome'

export const VALIDITY_SAFETY_MARGIN_SEC = 60
export const REFRESH_BEFORE_EXPIRY_SEC = 120
export const CHALLENGE_TIMEOUT_MS = 20_000
export const INTERACTIVE_TIMEOUT_MS = 180_000

export function normalizeSessionExpiryEpochSec(rawExpires: number, nowEpochSec: number = Math.floor(Date.now() / 1000)): number {
  if (!rawExpires || rawExpires <= 0) return 0
  if (rawExpires > 10_000_000_000) return Math.floor(rawExpires / 1000)
  if (rawExpires < 100_000_000) return nowEpochSec + rawExpires
  return rawExpires
}

export function hasValidMonochromeSession(
  token: string | null | undefined,
  expiresAtSec: number | null | undefined,
  nowEpochSec: number = Math.floor(Date.now() / 1000)
): boolean {
  if (!token || !token.trim()) return false
  if (!expiresAtSec || expiresAtSec <= 0) return true
  return expiresAtSec > nowEpochSec + VALIDITY_SAFETY_MARGIN_SEC
}

/** HTML served on the local proxy and loaded by the hidden challenge BrowserWindow. */
export const MONOCHROME_CHALLENGE_HTML = `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<title>Native Lossless Session Check</title>
<style>
  html, body { margin: 0; padding: 0; background: #141414; display: flex; align-items: center; justify-content: center; min-height: 110px; color: #fff; font-family: 'Segoe UI', sans-serif; }
  #frameWrap { width: 100%; height: 110px; }
  iframe { border: 0; width: 100%; height: 110px; background: transparent; }
  #status { padding: 18px; text-align: center; font-size: 13px; color: #c8c8d0; }
</style>
</head>
<body>
<div id="frameWrap"><iframe id="obsidian-monochrome-frame" src="${MONOCHROME_CHALLENGE_URL}" title="Monochrome Check"></iframe></div>
<div id="status" style="display:none">Waiting for verification…</div>
<script>
  window.addEventListener('message', function (e) {
    var frame = document.getElementById('obsidian-monochrome-frame');
    if (!frame || e.origin !== 'https://monochrome.st' || e.source !== frame.contentWindow) return;
    if (!e.data || e.data.type !== 'monochrome-challenge') return;
    if (!window.obsidianChallenge || typeof window.obsidianChallenge.send !== 'function') return;
    if (e.data.state === 'interactive') {
      window.obsidianChallenge.send({ state: 'interactive' });
    } else if (e.data.state === 'done' && e.data.token) {
      window.obsidianChallenge.send({ state: 'done', token: String(e.data.token) });
    } else if (e.data.state === 'error') {
      window.obsidianChallenge.send({ state: 'error', message: 'Verification failed, please try again.' });
    }
  });
</script>
</body>
</html>`
