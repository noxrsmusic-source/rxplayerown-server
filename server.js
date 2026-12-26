// Termux / Android pe Playwright ko linux platform dikhane ke liye (sabse pehli line)
Object.defineProperty(process, "platform", { value: "linux" });

const express = require('express');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const crypto = require('crypto');

let chromium;
try {
  chromium = require('playwright-core').chromium;
} catch (e) {
  chromium = require('playwright').chromium;
}

const app = express();
app.use(cors());
app.use(express.json());
app.set('trust proxy', 1);

const PORT = process.env.PORT || 4000;
const RESOLVE_TIMEOUT = 45000;
const VALIDATE_FETCH_TIMEOUT = 6000;
const MULTI_GRACE_MS = 6000;
const CACHE_TTL = 10 * 60 * 1000;
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0';

// Cloudflare tunnel / Vercel / local sabke liye sahi protocol (http/https) detect karega
function getBaseUrl(req) {
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  const protoHeader = req.headers['x-forwarded-proto'] || '';
  const proto = protoHeader.split(',')[0].trim() || req.protocol || 'http';
  return `${proto}://${host}`;
}

// H.264 (HLS) wale providers pehle, Nxsha (HEVC/DASH ho sakta hai) baad me
const PROVIDERS = [
  { id: 'vidrift', name: 'VidRift', priority: 1, timeout: 30000, urls(t,q){
      if(t==='movie') return [`https://embed.vidrift.net/embed/movie/${q.id}`];
      if(t==='tv') return [`https://embed.vidrift.net/embed/tv/${q.id}/${q.s}/${q.e}`];
      return [];
  } },
  { id: 'vidnest', name: 'VidNest', priority: 2, timeout: 30000, urls(t,q){
      if(t==='movie') return [`https://vidnest.pro/movie/${q.id}`,`https://vidnest.fun/movie/${q.id}`];
      if(t==='tv') return [`https://vidnest.pro/tv/${q.id}/${q.s}/${q.e}`,`https://vidnest.fun/tv/${q.id}/${q.s}/${q.e}`];
      if(t==='anime') return [`https://vidnest.pro/anime/${q.id}/${q.e}/sub`];
      return [];
  } },
  { id: 'vidsrcbuzz', name: 'VidSrc.buzz', priority: 3, timeout: 30000, urls(t,q){
      if(t==='movie') return [`https://vidsrc.buzz/embed/movie/${q.id}`];
      if(t==='tv') return [`https://vidsrc.buzz/embed/tv/${q.id}/${q.s}/${q.e}`];
      return [];
  } },
  { id: 'moviepire', name: 'MoviePire', priority: 4, timeout: 30000, urls(t,q){
      if(t==='movie') return [`https://video.moviepire.co/embed/movie/${q.id}`];
      if(t==='tv') return [`https://video.moviepire.co/embed/tv/${q.id}/${q.s}/${q.e}`];
      return [];
  } },
  { id: 'nxsha', name: 'Nxsha', priority: 5, timeout: 45000, urls(t,q){
      if(t==='movie') return [`https://nxsha.space/embed/movie/${q.id}`];
      if(t==='tv') return [`https://nxsha.space/embed/tv/${q.id}/${q.s}/${q.e}`];
      return [];
  } },
  { id: 'zxcstream', name: 'ZXCStream', priority: 6, timeout: 12000, urls(t,q){
      if(t==='movie') return [`https://zxcstream.cc/player/movie/${q.id}`];
      if(t==='tv') return [`https://zxcstream.cc/player/tv/${q.id}/${q.s}/${q.e}`];
      return [];
  } },
  { id: 'vidbolt', name: 'VidBolt', priority: 7, timeout: 12000, urls(t,q){
      const b='https://vidbolt.pro'; const a=`autoPlay=true&title=false&fullscreenButton=false&audio=${q.audio||'hindi'}`;
      if(t==='movie') return [`${b}/movie/${q.id}?${a}`];
      if(t==='tv') return [`${b}/tv/${q.id}/${q.s}/${q.e}?${a}`];
      if(t==='anime') return [`${b}/anime/${q.id}/${q.e}?${a}`];
      if(t==='anime-mal') return [`${b}/anime/${q.id}/${q.e}?idType=mal&${a}`];
      return [];
  } },
  { id: 'embedmaster', name: 'EmbedMaster', priority: 8, timeout: 12000, urls(t,q){
      if(t==='movie') return [`https://embedmaster.com/embed/movie/${q.id}`];
      if(t==='tv') return [`https://embedmaster.com/embed/tv/${q.id}/${q.s}/${q.e}`];
      return [];
  } },
  { id: 'bingeapi', name: 'BingeAPI', priority: 9, timeout: 12000, urls(t,q){
      if(t==='movie') return [`https://bingeapi.com/embed/movie/${q.id}`];
      if(t==='tv') return [`https://bingeapi.com/embed/tv/${q.id}/${q.s}/${q.e}`];
      return [];
  } },
  { id: 'apiplayer', name: 'APIPlayer', priority: 10, timeout: 12000, urls(t,q){
      if(t==='movie') return [`https://apiplayer.ru/embed/movie/${q.id}?lang=en`];
      if(t==='tv') return [`https://apiplayer.ru/embed/tv/${q.id}/${q.s}/${q.e}?lang=en`];
      return [];
  } },
  { id: 'vidsrcsh', name: 'VidSrc.sh', priority: 11, timeout: 12000, urls(t,q){
      if(t==='movie') return [`https://vidsrc.sh/embed/movie/${q.id}`];
      if(t==='tv') return [`https://vidsrc.sh/embed/tv/${q.id}/${q.s}/${q.e}`];
      return [];
  } },
  { id: 'vidlux', name: 'VidLux', priority: 12, timeout: 12000, urls(t,q){
      if(t==='movie') return [`https://vidlux.xyz/embed/movie/${q.id}?color=16A085`];
      if(t==='tv') return [`https://vidlux.xyz/embed/tv/${q.id}/${q.s}/${q.e}?color=16A085`];
      return [];
  } },
];

const AD_HOST_RE = /(doubleclick|googlesyndication|googleadservices|scrivantath|adsterra|popads|popcash|propellerads|onclickads|exoclcik|juicyads|taboola|outbrain|mgid)/i;
const isAdUrl = u => AD_HOST_RE.test(String(u || ''));

const resolveCache = new Map();
const getCached = k => { const x = resolveCache.get(k); if (!x) return null; if (Date.now() > x.expires) { resolveCache.delete(k); return null; } return x.data; };
const setCached = (k, d) => resolveCache.set(k, { expires: Date.now() + CACHE_TTL, data: d });

const sessions = new Map();

function inferLabelFromUrl(url) {
  try {
    const u = new URL(url);
    const s = decodeURIComponent((u.pathname + ' ' + u.search).toLowerCase());
    if (/bigbang/.test(s)) {
      if (/hindi/.test(s)) return 'Hindi BigBang';
      if (/english/.test(s)) return 'English BigBang';
      return 'BigBang';
    }
    if (/hindi|\bhin\b|\bhi\b/.test(s)) return 'Hindi';
    if (/english|\beng\b|\ben\b/.test(s)) return 'English';
    if (/tamil|\btam\b|\bta\b/.test(s)) return 'Tamil';
    if (/telugu|\btel\b/.test(s)) return 'Telugu';
    if (/dual/.test(s)) return 'Dual Audio';
  } catch {}
  return '';
}

function streamText(s) {
  const parts = [s.label || ''];
  if (Array.isArray(s.hlsAudioTracks)) {
    for (const t of s.hlsAudioTracks) parts.push(t.name || '', t.rawName || '', t.language || '');
  }
  return parts.join(' ').toLowerCase();
}

function streamHasHindi(s) {
  return /hindi|\bhin\b|\bhi\b/.test(streamText(s));
}

function streamIsTamilOnly(s) {
  if (/tamil/i.test(s.label || '')) return true;
  if (Array.isArray(s.hlsAudioTracks) && s.hlsAudioTracks.length > 0) {
    return s.hlsAudioTracks.every(t => /tamil|\bta\b/i.test(((t.name || '') + ' ' + (t.language || ''))));
  }
  return false;
}

function normalizeUrlKey(u) {
  try { const url = new URL(u); return url.origin + url.pathname; } catch { return u; }
}

function buildCookieHeader(cookies, targetUrl) {
  if (!cookies || !cookies.length) return '';
  let host = '';
  try { host = new URL(targetUrl).hostname.toLowerCase(); } catch {}
  const matched = cookies.filter(c => {
    const dom = String(c.domain || '').replace(/^\./, '').toLowerCase();
    if (!dom) return true;
    return host === dom || host.endsWith('.' + dom);
  });
  return matched.map(c => `${c.name}=${c.value}`).join('; ');
}

function updateSessionCookies(session, setCookies, hostname) {
  if (!setCookies || !setCookies.length) return;
  for (const sc of setCookies) {
    const first = String(sc).split(';')[0];
    const idx = first.indexOf('=');
    if (idx === -1) continue;
    const name = first.slice(0, idx).trim();
    const value = first.slice(idx + 1).trim();
    const existing = session.cookies.find(c => c.name === name && (c.domain || '').includes(hostname));
    if (existing) existing.value = value;
    else session.cookies.push({ name, value, domain: hostname, path: '/' });
  }
}

function findChromiumExecutable() {
  const prefix = process.env.PREFIX || '/data/data/com.termux/files/usr';
  const candidates = [
    path.join(prefix, 'bin', 'chromium-browser'),
    path.join(prefix, 'bin', 'chromium'),
    path.join(prefix, 'bin', 'chrome'),
    path.join(prefix, 'opt', 'chromium', 'chromium'),
    '/usr/bin/chromium-browser',
    '/usr/bin/chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  ];
  for (const p of candidates) {
    try { if (fs.existsSync(p)) return p; } catch {}
  }
  return null;
}

let browserInstance = null;
let browserPromise = null;
let browserIdleTimer = null;
let activeResolves = 0;

function cancelBrowserClose() {
  if (browserIdleTimer) {
    clearTimeout(browserIdleTimer);
    browserIdleTimer = null;
  }
}

function scheduleBrowserClose(delay = 15000) {
  cancelBrowserClose();
  if (activeResolves > 0) return;
  browserIdleTimer = setTimeout(async () => {
    browserIdleTimer = null;
    if (activeResolves > 0) return;
    try {
      if (browserInstance) {
        await browserInstance.close();
        browserInstance = null;
        console.log('Browser closed (idle) to save phone RAM/CPU');
      }
    } catch {}
  }, delay);
}

async function getBrowser() {
  cancelBrowserClose();
  if (browserInstance && browserInstance.isConnected()) return browserInstance;
  if (browserPromise) return browserPromise;

  browserPromise = (async () => {
    try {
      const args = [
        '--no-sandbox',
        '--disable-setuid-sandbox',
        '--disable-dev-shm-usage',
        '--no-zygote',
        '--disable-gpu',
        '--blink-settings=imagesEnabled=false',
        '--autoplay-policy=no-user-gesture-required',
        '--disable-blink-features=AutomationControlled',
        '--mute-audio',
        '--disable-popup-blocking',
        '--disable-background-networking',
        '--disable-sync',
        '--disable-default-apps',
        '--disable-extensions',
        '--disable-component-update',
        '--no-first-run',
        '--disable-breakpad',
        '--disable-crash-reporter',
        '--disable-translate',
        '--disable-domain-reliability',
        '--metrics-recording-only',
        '--renderer-process-limit=1',
        '--js-flags=--max-old-space-size=256',
      ];

      const execPath = findChromiumExecutable();
      console.log('Detected Chromium:', execPath || 'not found (will try channels/default)');

      if (execPath) {
        try {
          browserInstance = await chromium.launch({
            executablePath: execPath,
            headless: true,
            args,
          });
          console.log('Browser launched:', execPath);
          browserInstance.on('disconnected', () => { browserInstance = null; });
          return browserInstance;
        } catch (e1) {
          console.log('Normal launch failed, trying --single-process...', e1.message);
          browserInstance = await chromium.launch({
            executablePath: execPath,
            headless: true,
            args: [...args, '--single-process'],
          });
          console.log('Browser launched (single-process):', execPath);
          browserInstance.on('disconnected', () => { browserInstance = null; });
          return browserInstance;
        }
      }

      const attempts = [
        { channel: 'msedge', headless: true, args },
        { channel: 'chrome', headless: true, args },
        { headless: true, args },
      ];
      for (const opt of attempts) {
        try {
          browserInstance = await chromium.launch(opt);
          console.log('Browser launched:', opt.channel || 'bundled chromium');
          browserInstance.on('disconnected', () => { browserInstance = null; });
          return browserInstance;
        } catch (e) {}
      }
      throw new Error('No browser could be launched');
    } finally {
      browserPromise = null;
    }
  })();

  return browserPromise;
}

function isStreamCandidate(url, ct = '') {
  if (!url || isAdUrl(url)) return null;
  const u = String(url);
  const c = String(ct).toLowerCase();
  if (/\.(m3u8)(\?|$)/i.test(u)) return 'hls';
  if (/\.(mpd)(\?|$)/i.test(u)) return 'dash';
  if (/\.(mp4|mkv|webm)(\?|$)/i.test(u) && !/\.(jpg|jpeg|png|gif|webp|css|js)(\?|$)/i.test(u)) return 'mp4';
  if (c.includes('mpegurl')) return 'hls';
  if (c.includes('dash+xml')) return 'dash';
  if (c.includes('video/mp4') || c.includes('video/webm')) return 'mp4';
  return null;
}

function isSubtitleCandidate(url, ct = '') {
  if (!url || isAdUrl(url)) return false;
  const u = String(url);
  const c = String(ct).toLowerCase();
  if (/\.(vtt|srt)(\?|$)/i.test(u)) return true;
  if (c.includes('text/vtt') || c.includes('x-subrip') || c.includes('application/ttml')) return true;
  return false;
}

function extractStreamsFromJsonText(text, baseUrl = '') {
  const results = [];
  if (!text) return results;
  let parsed;
  try { parsed = JSON.parse(text); } catch { return results; }

  const walk = (node, inheritedLabel = '') => {
    if (!node) return;
    if (Array.isArray(node)) { node.forEach(item => walk(item, inheritedLabel)); return; }
    if (typeof node === 'object') {
      const label = node.label || node.name || node.title || node.audio || node.language || node.lang || node.server || inheritedLabel || '';
      for (const [k, v] of Object.entries(node)) {
        const kl = k.toLowerCase();
        if (typeof v === 'string') {
          const looksStream = /\.(m3u8|mpd|mp4|mkv|webm)(\?|$)/i.test(v) ||
            ((kl === 'url' || kl === 'file' || kl === 'src' || kl === 'link' || kl === 'stream' || kl === 'playlist' || kl === 'source' || kl === 'manifest') &&
             (/^https?:\/\//i.test(v) || v.startsWith('/')) &&
             !/\.(jpg|jpeg|png|gif|webp|css|js|woff2?|svg|ico)(\?|$)/i.test(v));
          if (looksStream) {
            const cleaned = v.replace(/\\\//g, '/');
            const abs = baseUrl ? safeAbs(cleaned, baseUrl) : cleaned;
            if (abs) {
              const inferred = inferLabelFromUrl(abs);
              let kind = 'hls';
              if (/\.mpd(\?|$)/i.test(abs)) kind = 'dash';
              else if (/\.(mp4|mkv|webm)(\?|$)/i.test(abs) && !/\.m3u8/i.test(abs)) kind = 'mp4';
              results.push({ url: abs, kind, label: String(label || inferred || '').trim() });
            }
          }
        } else if (v && typeof v === 'object') {
          walk(v, label);
        }
      }
    }
  };
  walk(parsed);
  return results;
}

function extractSubtitlesFromJsonText(text, baseUrl = '') {
  const results = [];
  if (!text) return results;
  let parsed;
  try { parsed = JSON.parse(text); } catch { return results; }

  const walk = (node, inheritedLabel = '') => {
    if (!node) return;
    if (Array.isArray(node)) { node.forEach(item => walk(item, inheritedLabel)); return; }
    if (typeof node === 'object') {
      const label = node.label || node.name || node.language || node.lang || node.srclang || inheritedLabel || '';
      for (const v of Object.values(node)) {
        if (typeof v === 'string' && /\.(vtt|srt)(\?|$)/i.test(v)) {
          const cleaned = v.replace(/\\\//g, '/');
          const abs = baseUrl ? safeAbs(cleaned, baseUrl) : cleaned;
          if (abs) results.push({ url: abs, label: String(label || 'Subtitle').trim() });
        } else if (v && typeof v === 'object') {
          walk(v, label);
        }
      }
    }
  };
  walk(parsed);
  return results;
}

function safeAbs(u, base) {
  try { return new URL(u, base).href; } catch { return null; }
}

async function fetchWithTimeout(url, options, timeoutMs = VALIDATE_FETCH_TIMEOUT) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...options, signal: ctrl.signal });
    clearTimeout(timer);
    return res;
  } catch (e) {
    clearTimeout(timer);
    throw e;
  }
}

async function fetchWithModes(url, baseHeaders, cookie, modesCount = 4) {
  let urlObj;
  try { urlObj = new URL(url); } catch { return null; }
  const origin = urlObj.origin;

  for (let mode = 0; mode < modesCount; mode++) {
    const headers = { ...baseHeaders };
    if (mode === 1) { headers['referer'] = origin + '/'; headers['origin'] = origin; }
    else if (mode === 2) { delete headers['origin']; headers['referer'] = origin + '/'; }
    else if (mode === 3) { delete headers['origin']; delete headers['referer']; }
    if (cookie) headers['cookie'] = cookie;
    headers['accept-encoding'] = 'identity';

    try {
      const res = await fetchWithTimeout(url, { method: 'GET', headers, redirect: 'follow' }, VALIDATE_FETCH_TIMEOUT);
      if ([401, 403, 404].includes(res.status)) {
        try { await res.body?.cancel(); } catch {}
        continue;
      }
      return { res, mode };
    } catch (e) {}
  }
  return null;
}

async function validateMPD(url, baseHeaders, cookie) {
  const r1 = await fetchWithModes(url, baseHeaders, cookie);
  if (!r1) return { ok: false, reason: 'mpd fetch failed' };
  const { res: res1 } = r1;
  if (!res1.ok) return { ok: false, reason: 'mpd http ' + res1.status };

  const text1 = await res1.text();
  if (!/<MPD[\s>]/i.test(text1)) return { ok: false, reason: 'not valid mpd' };
  if (/<ContentProtection/i.test(text1)) return { ok: false, reason: 'DRM protected (MPD)' };

  // HEVC / AV1 only video ko reject karo (Chrome/Edge HW support ke bina black screen deta hai)
  const videoSets = [...text1.matchAll(/<AdaptationSet[^>]*mimeType=["']video[^"']*["'][^>]*>([\s\S]*?)<\/AdaptationSet>/gi)];
  let hasSupportedVideo = false;
  let hasAnyVideo = false;
  for (const vs of videoSets) {
    const block = (vs[0] || '') + ' ' + (vs[1] || '');
    const codecs = (block.match(/codecs=["']([^"']+)["']/g) || []).join(' ').toLowerCase();
    if (codecs) hasAnyVideo = true;
    if (/avc1|avc3|vp09/.test(codecs)) {
      hasSupportedVideo = true;
      break;
    }
  }
  if (hasAnyVideo && !hasSupportedVideo) {
    return { ok: false, reason: 'HEVC/AV1 only video (browser unsupported)' };
  }

  return { ok: true, finalUrl: res1.url || url };
}

async function validateM3U8(url, baseHeaders, cookie) {
  const r1 = await fetchWithModes(url, baseHeaders, cookie);
  if (!r1) return { ok: false, reason: 'master fetch failed' };
  const { res: res1 } = r1;
  if (!res1.ok) return { ok: false, reason: 'master http ' + res1.status };

  const text1 = await res1.text();
  if (!text1.includes('#EXTM3U')) return { ok: false, reason: 'not m3u8' };
  if (/METHOD=SAMPLE-AES|skd:\/\//i.test(text1)) return { ok: false, reason: 'DRM protected' };

  const finalMasterUrl = res1.url || url;
  let variantText = text1;
  let variantUrl = finalMasterUrl;
  const childVariantUrls = new Set();
  const audioTrackUris = new Set();
  const hlsAudioTracks = [];
  const hlsSubtitleTracks = [];
  const extraSubtitles = [];

  const mediaRe = /#EXT-X-MEDIA:([^\r\n]+)/gi;
  let mm;
  while ((mm = mediaRe.exec(text1)) !== null) {
    const attrs = mm[1];
    const typeM = attrs.match(/TYPE=([^,\s]+)/i);
    const nameM = attrs.match(/NAME="([^"]+)"/i) || attrs.match(/NAME=([^,\s]+)/i);
    const langM = attrs.match(/LANGUAGE="([^"]+)"/i) || attrs.match(/LANGUAGE=([^,\s]+)/i);
    const defM = attrs.match(/DEFAULT=(YES|NO)/i);
    const uriM = attrs.match(/URI="([^"]+)"/i);
    const groupM = attrs.match(/GROUP-ID="([^"]+)"/i);

    if (typeM) {
      const tp = typeM[1].toUpperCase();
      const name = nameM ? nameM[1] : (tp === 'AUDIO' ? 'Audio' : 'Subtitle');
      const language = langM ? langM[1] : '';
      const isDefault = defM ? /YES/i.test(defM[1]) : false;
      const groupId = groupM ? groupM[1] : '';
      const absUri = uriM ? safeAbs(uriM[1].replace(/\\\//g, '/'), finalMasterUrl) : null;

      if (tp === 'AUDIO' && absUri) {
        audioTrackUris.add(normalizeUrlKey(absUri));
        hlsAudioTracks.push({
          name: inferLabelFromUrl(absUri) || name,
          rawName: name,
          language,
          default: isDefault,
          groupId,
          uri: absUri
        });
      } else if (tp === 'SUBTITLES') {
        hlsSubtitleTracks.push({
          name: inferLabelFromUrl(absUri || '') || name,
          rawName: name,
          language,
          default: isDefault,
          uri: absUri || ''
        });
        if (absUri) extraSubtitles.push({ url: absUri, label: name || language || 'Subtitle' });
      }
    }
  }

  if (/#EXT-X-STREAM-INF/i.test(text1)) {
    const lines = text1.split(/\r?\n/);
    let firstVariant = null;
    for (let i = 0; i < lines.length; i++) {
      if (lines[i].trim().startsWith('#EXT-X-STREAM-INF')) {
        for (let j = i + 1; j < lines.length; j++) {
          const l = lines[j].trim();
          if (l && !l.startsWith('#')) {
            const abs = safeAbs(l, finalMasterUrl);
            if (abs) {
              childVariantUrls.add(abs);
              childVariantUrls.add(normalizeUrlKey(abs));
              if (!firstVariant) firstVariant = abs;
            }
            break;
          }
        }
      }
    }
    if (!firstVariant) return { ok: false, reason: 'no variant found' };
    variantUrl = firstVariant;

    const r2 = await fetchWithModes(variantUrl, baseHeaders, cookie);
    if (!r2) return { ok: false, reason: 'variant fetch failed' };
    if (!r2.res.ok) return { ok: false, reason: 'variant http ' + r2.res.status };
    variantText = await r2.res.text();
    if (!variantText.includes('#EXTM3U')) return { ok: false, reason: 'variant not m3u8' };
    if (/METHOD=SAMPLE-AES|skd:\/\//i.test(variantText)) return { ok: false, reason: 'DRM protected' };
  }

  const uriMatches = [...variantText.matchAll(/URI="([^"]+)"/g)].map(m => m[1]);
  for (const uri of uriMatches) {
    if (/^(data:|blob:)/i.test(uri)) continue;
    const abs = safeAbs(uri, variantUrl);
    if (!abs) continue;
    const r = await fetchWithModes(abs, baseHeaders, cookie);
    if (!r || !r.res.ok) return { ok: false, reason: 'uri fetch failed' };
    try { await r.res.body?.cancel(); } catch {}
  }

  const segLines = variantText.split(/\r?\n/).map(s => s.trim()).filter(s => s && !s.startsWith('#'));
  if (!segLines.length) return { ok: false, reason: 'no segments' };
  const segAbs = safeAbs(segLines[0], variantUrl);
  if (!segAbs) return { ok: false, reason: 'bad segment url' };

  try {
    const headers = { ...baseHeaders, 'accept-encoding': 'identity', 'range': 'bytes=0-2047' };
    if (cookie) headers['cookie'] = cookie;
    const sr = await fetchWithTimeout(segAbs, { headers }, VALIDATE_FETCH_TIMEOUT);
    if (!sr.ok && sr.status !== 206) return { ok: false, reason: 'segment http ' + sr.status };
    try { await sr.body?.cancel(); } catch {}
  } catch (e) {
    return { ok: false, reason: 'segment fetch failed' };
  }

  return {
    ok: true,
    finalUrl: finalMasterUrl,
    hlsAudioTracks,
    hlsSubtitleTracks,
    extraSubtitles,
    childVariantUrls,
    audioTrackUris
  };
}

async function validateCandidate(candidate, cookies) {
  const cookieHdr = buildCookieHeader(cookies, candidate.streamUrl);
  const baseHeaders = {
    'user-agent': UA,
    'accept': '*/*',
    'accept-language': 'en-US,en;q=0.9,hi;q=0.8',
    'referer': candidate.headers?.referer || candidate.pageUrl,
  };
  if (candidate.headers?.origin) baseHeaders['origin'] = candidate.headers.origin;

  if (candidate.kind === 'hls') {
    const v = await validateM3U8(candidate.streamUrl, baseHeaders, cookieHdr);
    if (!v.ok) return { ok: false, reason: v.reason };
    return {
      ok: true,
      finalUrl: v.finalUrl,
      hlsAudioTracks: v.hlsAudioTracks,
      hlsSubtitleTracks: v.hlsSubtitleTracks,
      extraSubtitles: v.extraSubtitles,
      childVariantUrls: v.childVariantUrls,
      audioTrackUris: v.audioTrackUris
    };
  }

  if (candidate.kind === 'dash') {
    const v = await validateMPD(candidate.streamUrl, baseHeaders, cookieHdr);
    if (!v.ok) return { ok: false, reason: v.reason };
    return { ok: true, finalUrl: v.finalUrl };
  }

  const r = await fetchWithModes(candidate.streamUrl, baseHeaders, cookieHdr);
  if (!r || !r.res.ok) return { ok: false, reason: 'http fail' };
  const _ct = (r.res.headers.get('content-type') || '').toLowerCase();
  if (_ct.includes('text/html') || _ct.includes('application/json')) {
    return { ok: false, reason: 'not media (html/json)' };
  }
  return { ok: true, finalUrl: r.res.url || candidate.streamUrl };
}

async function sniffProviderUrl(provider, targetUrl, timeoutMs) {
  const browser = await getBrowser();
  const context = await browser.newContext({
    userAgent: UA,
    viewport: { width: 1280, height: 720 },
    locale: 'en-IN',
    timezoneId: 'Asia/Kolkata',
    extraHTTPHeaders: {
      'Accept-Language': 'en-IN,en;q=0.9,hi-IN;q=0.8,hi;q=0.7',
      'sec-ch-ua': '"Microsoft Edge";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
      'sec-ch-ua-mobile': '?0',
      'sec-ch-ua-platform': '"Windows"',
    },
  });

  await context.addInitScript(() => {
    try { Object.defineProperty(navigator, 'webdriver', { get: () => false }); } catch (e) {}
    try {
      const fakeWin = () => {
        const w = { closed: false, focus(){}, blur(){}, close(){ w.closed = true; }, postMessage(){}, location: { href: '', replace(){}, assign(){} }, document: { write(){}, close(){}, body: {} } };
        return w;
      };
      window.open = function(){ return fakeWin(); };
    } catch (e) {}
    try { window.alert = () => {}; } catch (e) {}
    try { window.confirm = () => false; } catch (e) {}
    try { window.prompt = () => null; } catch (e) {}
  });

  const page = await context.newPage();

  // Phone CPU/RAM bachane ke liye images, fonts, stylesheets block karo
  await page.route('**/*', (route) => {
    const rt = route.request().resourceType();
    if (rt === 'image' || rt === 'font' || rt === 'stylesheet') {
      return route.abort().catch(() => {});
    }
    return route.continue().catch(() => {});
  }).catch(() => {});

  const validStreams = [];
  const validSubtitles = [];
  const seenStreamUrls = new Set();
  const seenSubUrls = new Set();
  const pendingCandidates = new Set();
  const childVariantKeys = new Set();
  const audioOnlyKeys = new Set();
  let firstFoundAt = 0;
  let anyHlsAudioTracks = [];
  let anyHlsSubtitleTracks = [];
  let activeLabelHint = '';

  context.on('page', async (popup) => {
    if (popup === page) return;
    setTimeout(() => popup.close().catch(() => {}), 2500);
  });

  const addSubtitleCandidate = async (url, headers, pageUrl, label = '') => {
    if (!url) return;
    const norm = normalizeUrlKey(url);
    if (seenSubUrls.has(url) || seenSubUrls.has(norm)) return;
    seenSubUrls.add(url);
    seenSubUrls.add(norm);
    validSubtitles.push({
      subtitleUrl: url,
      label: label || 'Subtitle',
      headers: {
        referer: headers?.referer || pageUrl,
        origin: headers?.origin || new URL(pageUrl).origin,
      },
    });
    console.log(`[${provider.id}] SUBTITLE: ${url} ${label ? '['+label+']' : ''}`);
  };

  const addStreamCandidate = async (url, kind, headers, pageUrl, label = '') => {
    if (!url) return;
    const normKey = normalizeUrlKey(url);
    if (childVariantKeys.has(url) || childVariantKeys.has(normKey)) return;
    if (audioOnlyKeys.has(url) || audioOnlyKeys.has(normKey)) return;
    if (seenStreamUrls.has(url) || seenStreamUrls.has(normKey) || pendingCandidates.has(url)) return;

    pendingCandidates.add(url);

    let inferred = label || inferLabelFromUrl(url) || '';
    if (activeLabelHint) {
      if (!inferred) inferred = activeLabelHint;
      else if (!inferred.toLowerCase().includes(activeLabelHint.toLowerCase()) && !activeLabelHint.toLowerCase().includes(inferred.toLowerCase())) {
        inferred = `${activeLabelHint} - ${inferred}`;
      } else inferred = activeLabelHint;
    }

    const cand = {
      provider: provider.id,
      providerName: provider.name,
      streamUrl: url,
      kind,
      label: inferred || '',
      headers: {
        referer: headers?.referer || pageUrl,
        origin: headers?.origin || new URL(pageUrl).origin,
      },
      pageUrl,
    };

    const cookies = await context.cookies().catch(() => []);
    const valid = await validateCandidate(cand, cookies);
    pendingCandidates.delete(url);

    if (valid.ok) {
      if (valid.childVariantUrls) for (const cv of valid.childVariantUrls) childVariantKeys.add(cv);
      if (valid.audioTrackUris) for (const au of valid.audioTrackUris) audioOnlyKeys.add(au);

      if (valid.hlsAudioTracks && valid.hlsAudioTracks.length) anyHlsAudioTracks = valid.hlsAudioTracks;
      if (valid.hlsSubtitleTracks && valid.hlsSubtitleTracks.length) anyHlsSubtitleTracks = valid.hlsSubtitleTracks;
      if (valid.extraSubtitles && valid.extraSubtitles.length) {
        for (const s of valid.extraSubtitles) await addSubtitleCandidate(s.url, headers, pageUrl, s.label);
      }

      const finalU = valid.finalUrl || url;
      const finalKey = normalizeUrlKey(finalU);
      if (seenStreamUrls.has(finalU) || seenStreamUrls.has(finalKey)) return;
      seenStreamUrls.add(url);
      seenStreamUrls.add(normKey);
      seenStreamUrls.add(finalU);
      seenStreamUrls.add(finalKey);

      if (!firstFoundAt) firstFoundAt = Date.now();
      const lbl = inferred || inferLabelFromUrl(finalU) || '';
      const item = {
        ...cand,
        label: lbl,
        finalUrl: finalU,
        cookies,
        hlsAudioTracks: valid.hlsAudioTracks || [],
        hlsSubtitleTracks: valid.hlsSubtitleTracks || [],
      };
      validStreams.push(item);
      console.log(`[${provider.id}] VALID STREAM (${validStreams.length}) [${item.kind}]: ${finalU} ${lbl ? '['+lbl+']' : ''}`);
    } else {
      console.log(`[${provider.id}] rejected (${valid.reason}): ${url.slice(0, 100)}`);
    }
  };

  const attachListeners = (target) => {
    target.on('response', async (res) => {
      try {
        const url = res.url();
        const status = res.status();
        if (status < 200 || status >= 400) return;
        const ct = (res.headers()['content-type'] || '').toLowerCase();
        let hdrs = {};
        try { hdrs = await res.request().allHeaders(); } catch { hdrs = res.request().headers(); }

        if (isSubtitleCandidate(url, ct)) {
          await addSubtitleCandidate(url, hdrs, targetUrl);
          return;
        }

        const kind = isStreamCandidate(url, ct);
        if (kind) {
          await addStreamCandidate(url, kind, hdrs, targetUrl);
          return;
        }

        if (ct.includes('json')) {
          const txt = await res.text().catch(() => '');
          if (txt && txt.length < 800000) {
            const streams = extractStreamsFromJsonText(txt, url);
            for (const s of streams) await addStreamCandidate(s.url, s.kind, hdrs, targetUrl, s.label);
            const subs = extractSubtitlesFromJsonText(txt, url);
            for (const s of subs) await addSubtitleCandidate(s.url, hdrs, targetUrl, s.label);
          }
        }
      } catch (e) {}
    });

    target.on('request', (req) => {
      try {
        const url = req.url();
        const rt = req.resourceType();
        if (rt === 'media' || rt === 'xhr' || rt === 'fetch') {
          const kind = isStreamCandidate(url, '');
          if (kind) addStreamCandidate(url, kind, req.headers(), targetUrl).catch(() => {});
        }
      } catch (e) {}
    });
  };

  attachListeners(page);
  attachListeners(context);

  const effectiveTimeout = timeoutMs;
  const deadline = Date.now() + effectiveTimeout;

  try {
    console.log(`[${provider.id}] opening ${targetUrl} (timeout ${effectiveTimeout}ms)`);
    await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: Math.min(effectiveTimeout, 12000) }).catch(() => {});

    let lastClick = 0;
    let lastExtraAttempt = 0;
    let extraDoneAt = 0;
    const start = Date.now();

    const nxshaTargets = ['CastVid', 'Multi-bill', 'Multi-Bill', 'Multi-Language', 'Multi-Lang', 'Nitro', 'StreamFX'];
    const nxshaTried = new Set();
    let nxshaPhaseDone = false;

    const tryClickPlayInFrames = async () => {
      for (const fr of page.frames()) {
        await fr.locator('video').first().click({ timeout: 250 }).catch(() => {});
        await fr.locator('.vjs-big-play-button, .jw-icon-playback, .plyr__control--overlaid, [class*="play" i], [aria-label*="play" i], button:has-text("Play")').first().click({ timeout: 250 }).catch(() => {});
      }
    };

    const tryClickSidebarText = async (targets) => {
      for (const txt of targets) {
        if (nxshaTried.has(txt)) continue;
        try {
          const exact = page.getByText(txt, { exact: true }).first();
          if (await exact.isVisible({ timeout: 300 }).catch(() => false)) {
            const box = await exact.boundingBox().catch(() => null);
            if (!box || box.x < 340) {
              await exact.click({ timeout: 800 }).catch(() => {});
              return txt;
            }
          }
          const locs = await page.getByText(txt, { exact: false }).all();
          for (const loc of locs) {
            if (!(await loc.isVisible().catch(() => false))) continue;
            const box = await loc.boundingBox().catch(() => null);
            if (box && box.x < 340 && box.width < 380) {
              await loc.click({ timeout: 800 }).catch(() => {});
              return txt;
            }
          }
        } catch {}
      }
      return null;
    };

    while (Date.now() < deadline) {
      if (provider.id === 'nxsha') {
        if (nxshaPhaseDone && Date.now() - extraDoneAt > 4000 && validStreams.length > 0) break;
        if (Date.now() - start > effectiveTimeout - 3000 && validStreams.length > 0) break;
      } else if (provider.id === 'vidrift') {
        if (extraDoneAt && Date.now() - extraDoneAt > 4000 && validStreams.length > 0) break;
      } else {
        if (validStreams.length > 0 && Date.now() - firstFoundAt > MULTI_GRACE_MS) break;
      }

      if (Date.now() - lastClick > 2000) {
        lastClick = Date.now();
        await page.mouse.click(640, 360).catch(() => {});
        await tryClickPlayInFrames().catch(() => {});
      }

      if (provider.id === 'vidrift' && !extraDoneAt && Date.now() - lastExtraAttempt > 2500) {
        lastExtraAttempt = Date.now();
        let clickedAny = false;
        try {
          const panelVisible = async () => await page.locator('text=Audio').first().isVisible({ timeout: 200 }).catch(() => false);

          const openMenu = async () => {
            if (await panelVisible()) return true;
            const btns = await page.locator('button, [role="button"], svg').all();
            for (let i = btns.length - 1; i >= 0; i--) {
              const el = btns[i];
              const box = await el.boundingBox().catch(() => null);
              if (!box) continue;
              if (box.x > 700 && box.y > 400) {
                await el.click({ timeout: 300 }).catch(() => {});
                await page.waitForTimeout(350);
                if (await panelVisible()) return true;
              }
            }
            const gear = page.locator('[aria-label*="setting" i], [title*="setting" i], [aria-label*="audio" i], [title*="audio" i]');
            if (await gear.first().isVisible({ timeout: 300 }).catch(() => false)) {
              await gear.first().click({ timeout: 500 }).catch(() => {});
              await page.waitForTimeout(450);
              if (await panelVisible()) return true;
            }
            return await panelVisible();
          };

          const targets = [
            { text: 'Hindi BigBang', wait: 3000 },
            { text: 'Hindi', wait: 3000 },
            { text: 'English BigBang', wait: 1800 },
          ];

          for (const t of targets) {
            await openMenu();
            activeLabelHint = t.text;
            const el = page.locator(`text="${t.text}"`).first();
            if (await el.isVisible({ timeout: 400 }).catch(() => false)) {
              await el.click({ timeout: 600 }).catch(() => {});
              clickedAny = true;
              await page.waitForTimeout(t.wait);
              await tryClickPlayInFrames().catch(() => {});
            }
            activeLabelHint = '';
          }
        } catch (e) {}
        if (clickedAny) extraDoneAt = Date.now();
      }

      if (provider.id === 'nxsha' && !nxshaPhaseDone && Date.now() - lastExtraAttempt > 2600) {
        lastExtraAttempt = Date.now();
        if (Date.now() - start > 4500) {
          const clicked = await tryClickSidebarText(nxshaTargets);
          if (clicked) {
            nxshaTried.add(clicked);
            activeLabelHint = clicked;
            await page.waitForTimeout(2600);
            await tryClickPlayInFrames().catch(() => {});
            activeLabelHint = '';
            if (nxshaTried.size >= 3 || Date.now() - start > 19000) {
              nxshaPhaseDone = true;
              extraDoneAt = Date.now();
            }
          } else {
            if (Date.now() - start > 15000) {
              nxshaPhaseDone = true;
              extraDoneAt = Date.now();
            }
          }
        }
      }

      await page.waitForTimeout(450).catch(() => {});
    }

    if (!validStreams.length) {
      console.log(`[${provider.id}] FAILED: no valid stream within ${effectiveTimeout}ms`);
      return null;
    }

    let primary = validStreams.find(s => streamHasHindi(s) && !streamIsTamilOnly(s))
      || validStreams.find(s => /castvid/i.test(s.label || '') && !streamIsTamilOnly(s))
      || validStreams.find(s => (s.hlsAudioTracks && s.hlsAudioTracks.length > 1) && !streamIsTamilOnly(s))
      || validStreams.find(s => /hindi/i.test(s.label) && !/tamil/i.test(s.label))
      || validStreams.find(s => /multi/i.test(s.label))
      || validStreams.find(s => /english/i.test(s.label))
      || validStreams[0];

    const ordered = [];
    const seenKey = new Set();
    const pushUnique = (s) => {
      if (!s) return;
      const key = (s.finalUrl || s.streamUrl) + '|' + (s.label || '');
      if (seenKey.has(key)) return;
      seenKey.add(key);
      ordered.push(s);
    };

    pushUnique(primary);
    for (const s of validStreams) {
      if (s !== primary && (/castvid/i.test(s.label || '') || streamHasHindi(s)) && !streamIsTamilOnly(s)) pushUnique(s);
    }
    for (const s of validStreams) {
      if (!ordered.includes(s) && !streamIsTamilOnly(s)) pushUnique(s);
    }
    for (const s of validStreams) {
      if (!ordered.includes(s)) pushUnique(s);
    }

    return {
      provider: provider.id,
      providerName: provider.name,
      streamUrl: primary.streamUrl,
      finalUrl: primary.finalUrl || primary.streamUrl,
      kind: primary.kind,
      headers: primary.headers,
      cookies: primary.cookies || [],
      streams: ordered,
      subtitles: validSubtitles.slice(0, 80),
      hlsAudioTracks: (primary.hlsAudioTracks && primary.hlsAudioTracks.length ? primary.hlsAudioTracks : anyHlsAudioTracks) || [],
      hlsSubtitleTracks: (primary.hlsSubtitleTracks && primary.hlsSubtitleTracks.length ? primary.hlsSubtitleTracks : anyHlsSubtitleTracks) || [],
    };
  } catch (e) {
    console.log(`[${provider.id}] ERROR: ${e.message}`);
    return null;
  } finally {
    await page.close().catch(() => {});
    await context.close().catch(() => {});
  }
}

// Cache se ya fresh winner se current tunnel URL ke saath response banao
function buildResolvedResponse(winner, req) {
  const sid = crypto.randomUUID();
  sessions.set(sid, {
    cookies: winner.cookies || [],
    referer: winner.headers?.referer || '',
    origin: winner.headers?.origin || '',
  });

  const baseUrl = getBaseUrl(req);

  const makeProxy = (streamUrl, ref, origin) => {
    const params = new URLSearchParams({ sid, url: streamUrl });
    if (ref) params.set('ref', ref);
    if (origin) params.set('origin', origin);
    return `${baseUrl}/api/proxy?${params.toString()}`;
  };
  const makeDashProxy = (streamUrl) => `${baseUrl}/dash/${sid}/${streamUrl}`;

  const streamsOut = winner.streams.map((s, idx) => {
    const finalU = s.finalUrl || s.streamUrl;
    const lbl = s.label || inferLabelFromUrl(finalU) || (s.hlsAudioTracks && s.hlsAudioTracks.length > 1 ? 'Multi-audio' : `Source ${idx + 1}`);
    const audioText = (s.hlsAudioTracks || []).map(t => `${t.name || ''} ${t.language || ''}`).join(' ');
    const combined = `${lbl} ${audioText}`.toLowerCase();
    return {
      id: `${winner.provider}-${idx}`,
      label: lbl,
      language: /hindi|\bhin\b|\bhi\b/.test(combined) ? 'hi' : /english|\ben\b/.test(combined) ? 'en' : /tamil|\bta\b/.test(combined) ? 'ta' : '',
      kind: s.kind,
      streamUrl: finalU,
      proxyUrl: s.kind === 'dash' ? makeDashProxy(finalU) : makeProxy(finalU, s.headers?.referer, s.headers?.origin),
      hlsAudioTracks: s.hlsAudioTracks || [],
    };
  });

  const subsOut = winner.subtitles.map((s, idx) => ({
    id: `${winner.provider}-sub-${idx}`,
    label: s.label || `Subtitle ${idx + 1}`,
    lang: s.label ? s.label.slice(0, 2).toLowerCase() : 'en',
    subtitleUrl: s.subtitleUrl,
    proxyUrl: makeProxy(s.subtitleUrl, s.headers?.referer, s.headers?.origin),
  }));

  const finalPrimaryUrl = winner.finalUrl || winner.streamUrl;
  const primaryProxy = winner.kind === 'dash'
    ? makeDashProxy(finalPrimaryUrl)
    : makeProxy(finalPrimaryUrl, winner.headers?.referer, winner.headers?.origin);

  return {
    ok: true,
    sid,
    provider: winner.provider,
    providerName: winner.providerName,
    kind: winner.kind,
    streamUrl: finalPrimaryUrl,
    proxyUrl: primaryProxy,
    streams: streamsOut,
    subtitles: subsOut,
    hlsAudioTracks: winner.hlsAudioTracks || [],
    hlsSubtitleTracks: winner.hlsSubtitleTracks || [],
  };
}

app.get('/api/resolve', async (req, res) => {
  activeResolves++;
  cancelBrowserClose();
  try {
    const type = String(req.query.type || 'movie');
    const id = String(req.query.id || '').trim();
    const season = Math.max(1, parseInt(req.query.season || '1', 10));
    const episode = Math.max(1, parseInt(req.query.episode || '1', 10));
    const audio = String(req.query.audio || 'hindi');
    const forceProvider = req.query.provider ? String(req.query.provider) : null;
    const nocache = req.query.nocache === '1';
    const timeout = Math.min(45000, Math.max(6000, parseInt(req.query.timeout || String(RESOLVE_TIMEOUT), 10)));

    if (!/^\d+$/.test(id)) return res.status(400).json({ ok: false, error: 'valid numeric id required' });

    const cacheKey = `${type}:${id}:${season}:${episode}:${audio}:${forceProvider || 'auto'}`;
    const cachedWinner = getCached(cacheKey);
    if (cachedWinner && !nocache) {
      return res.json({ ...buildResolvedResponse(cachedWinner, req), cached: true });
    }

    const q = { id, s: season, e: episode, audio };
    let providers = PROVIDERS.slice().sort((a, b) => a.priority - b.priority);
    if (forceProvider) providers = providers.filter(p => p.id === forceProvider);
    if (!providers.length) return res.status(404).json({ ok: false, error: 'unknown provider' });

    let winner = null;
    const tried = [];

    for (const p of providers) {
      const urls = p.urls(type, q) || [];
      if (!urls.length) { tried.push({ provider: p.id, ok: false, error: 'not supported' }); continue; }
      for (const url of urls) {
        const providerTimeout = p.timeout || timeout;
        const result = await sniffProviderUrl(p, url, providerTimeout);
        tried.push({ provider: p.id, url, ok: !!result, error: result ? null : 'no valid stream found' });
        if (result) { winner = result; break; }
      }
      if (winner) break;
    }

    if (!winner) {
      return res.status(404).json({
        ok: false,
        error: forceProvider ? `Provider ${forceProvider} failed: stream nahi mila` : 'koi stream nahi mila kisi bhi provider se',
        tried
      });
    }

    // Cache me sirf raw winner rakho; proxy URLs har request pe current req host se banenge
    setCached(cacheKey, winner);
    if (!forceProvider) {
      const pKey = `${type}:${id}:${season}:${episode}:${audio}:${winner.provider}`;
      setCached(pKey, winner);
    }

    res.json(buildResolvedResponse(winner, req));
  } catch (e) {
    res.status(500).json({ ok: false, error: e.message });
  } finally {
    activeResolves = Math.max(0, activeResolves - 1);
    if (activeResolves === 0) scheduleBrowserClose(15000);
  }
});

function rewriteM3U8(text, baseUrl, proxyBase, sid, ref, origin) {
  const base = new URL(baseUrl);
  const lines = text.split(/\r?\n/);
  const out = [];
  const proxify = (abs) => {
    const params = { sid, url: abs };
    if (ref) params.ref = ref;
    if (origin) params.origin = origin;
    return `${proxyBase}?${new URLSearchParams(params).toString()}`;
  };

  for (let line of lines) {
    const trimmed = line.trim();
    if (!trimmed) { out.push(line); continue; }
    if (trimmed.startsWith('#')) {
      const rewritten = trimmed.replace(/URI="([^"]+)"/g, (match, uri) => {
        if (/^(data:|blob:|skd:)/i.test(uri)) return match;
        try { return `URI="${proxify(new URL(uri, base).href)}"`; } catch { return match; }
      });
      out.push(rewritten);
      continue;
    }
    try { out.push(proxify(new URL(trimmed, base).href)); } catch { out.push(trimmed); }
  }
  return out.join('\n');
}

function rewriteMPD(text, baseUrl, dashBase) {
  const base = new URL(baseUrl);
  let out = text;

  const resolveToDashProxy = (u) => {
    try {
      const decoded = String(u).replace(/&amp;/g, '&');
      const abs = new URL(decoded, base).href;
      return `${dashBase}${abs}`;
    } catch { return u; }
  };

  const escapeXmlText = (s) => String(s).replace(/&/g, '&amp;');
  const escapeXmlAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;');

  out = out.replace(/<BaseURL>([^<]+)<\/BaseURL>/gi, (match, u) => `<BaseURL>${escapeXmlText(resolveToDashProxy(u.trim()))}</BaseURL>`);
  out = out.replace(/<Location>([^<]+)<\/Location>/gi, (match, u) => `<Location>${escapeXmlText(resolveToDashProxy(u.trim()))}</Location>`);

  const attrRe = /\b(media|initialization|index|sourceURL|bitstreamSwitching)\s*=\s*(?:"([^"]*)"|'([^']*)')/gi;
  out = out.replace(attrRe, (match, attr, dqVal, sqVal) => {
    const val = dqVal !== undefined ? dqVal : sqVal;
    if (!val) return match;
    const trimmed = val.trim();
    if (!/^(https?:)?\/\//i.test(trimmed) && !trimmed.startsWith('/')) return match;
    return `${attr}="${escapeXmlAttr(resolveToDashProxy(trimmed))}"`;
  });

  return out;
}

function srtToVtt(text) {
  let vtt = String(text).replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  vtt = vtt.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2');
  if (!vtt.startsWith('WEBVTT')) vtt = 'WEBVTT\n\n' + vtt;
  return vtt;
}

app.use('/dash', (req, res, next) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': '*',
      'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS',
    });
    return res.end();
  }
  next();
});

app.get(/^\/dash\/([^/]+)\/(.+)$/, async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,OPTIONS');

  const clientAbort = new AbortController();
  const onResClose = () => {
    if (!res.writableEnded) {
      try { clientAbort.abort(); } catch {}
    }
  };
  res.on('close', onResClose);

  try {
    const raw = req.originalUrl || req.url || '';
    const dashIdx = raw.indexOf('/dash/');
    if (dashIdx === -1) return res.status(400).send('bad dash proxy url');

    const afterDash = raw.slice(dashIdx + 6);
    const slashIdx = afterDash.indexOf('/');
    if (slashIdx === -1) return res.status(400).send('bad dash proxy url');

    const sid = afterDash.slice(0, slashIdx);
    let upstreamStr = afterDash.slice(slashIdx + 1).replace(/&amp;/g, '&');

    let targetUrl;
    try {
      targetUrl = new URL(upstreamStr);
    } catch {
      try {
        upstreamStr = decodeURIComponent(upstreamStr).replace(/&amp;/g, '&');
        targetUrl = new URL(upstreamStr);
      } catch {
        return res.status(400).send('bad upstream url');
      }
    }
    if (!/^https?:$/i.test(targetUrl.protocol)) return res.status(400).send('invalid protocol');

    const session = sid ? sessions.get(sid) : null;
    const cookieHdr = buildCookieHeader(session?.cookies || [], targetUrl.href);

    const baseHeaders = {
      'user-agent': UA,
      'accept': '*/*',
      'accept-language': 'en-US,en;q=0.9,hi;q=0.8',
      'referer': session?.referer || targetUrl.origin + '/',
    };
    if (session?.origin) baseHeaders['origin'] = session.origin;

    let upstream = null;
    let lastStatus = 502;

    for (let mode = 0; mode < 4; mode++) {
      if (clientAbort.signal.aborted) return;
      const headers = { ...baseHeaders, 'accept-encoding': 'identity' };
      if (mode === 1) { headers['referer'] = targetUrl.origin + '/'; headers['origin'] = targetUrl.origin; }
      else if (mode === 2) { delete headers['origin']; headers['referer'] = targetUrl.origin + '/'; }
      else if (mode === 3) { delete headers['origin']; delete headers['referer']; }
      if (cookieHdr) headers['cookie'] = cookieHdr;
      if (req.headers.range) headers['range'] = req.headers.range;

      const resFetch = await fetch(targetUrl.href, { method: 'GET', headers, redirect: 'follow', signal: clientAbort.signal });
      lastStatus = resFetch.status;
      if ([401, 403, 404].includes(resFetch.status)) {
        try { await resFetch.body?.cancel(); } catch {}
        continue;
      }
      upstream = resFetch;
      break;
    }

    if (!upstream) {
      res.writeHead(lastStatus || 403, { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'text/plain' });
      return res.end('upstream failed ' + (lastStatus || 403));
    }

    const finalUrl = upstream.url || targetUrl.href;
    const ct = (upstream.headers.get('content-type') || '').toLowerCase();

    if (session) {
      const setCookies = typeof upstream.headers.getSetCookie === 'function'
        ? upstream.headers.getSetCookie()
        : (upstream.headers.get('set-cookie') ? [upstream.headers.get('set-cookie')] : []);
      updateSessionCookies(session, setCookies, targetUrl.hostname);
    }

    const isMPD = /\.mpd(\?|$)/i.test(finalUrl) || ct.includes('dash+xml');

    if (isMPD) {
      const text = await upstream.text();
      const dashBase = `${getBaseUrl(req)}/dash/${sid}/`;
      const rewritten = rewriteMPD(text, finalUrl, dashBase);
      res.writeHead(200, {
        'Content-Type': 'application/dash+xml; charset=utf-8',
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
      });
      return res.end(rewritten);
    }

    const outHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
      'Cache-Control': 'no-store',
    };

    ['content-type', 'content-range', 'accept-ranges'].forEach(h => { const v = upstream.headers.get(h); if (v) outHeaders[h] = v; });
    const cl = upstream.headers.get('content-length');
    if (cl) outHeaders['content-length'] = cl;

    if (clientAbort.signal.aborted || res.writableEnded) return;
    res.writeHead(upstream.status, outHeaders);

    if (upstream.body) {
      const nodeStream = Readable.fromWeb(upstream.body, { highWaterMark: 1024 * 1024 });
      nodeStream.on('error', () => { try { res.end(); } catch {} });
      res.on('close', () => { try { nodeStream.destroy(); } catch {} });
      nodeStream.pipe(res);
    } else res.end();
  } catch (e) {
    if (!clientAbort.signal.aborted && !res.headersSent) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.status(502).send('dash proxy error: ' + e.message);
    }
  } finally {
    res.off('close', onResClose);
  }
});

app.options('/api/proxy', (req, res) => {
  res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*', 'Access-Control-Allow-Methods': 'GET,HEAD,OPTIONS' });
  res.end();
});

app.get('/api/proxy', async (req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,OPTIONS');

  const clientAbort = new AbortController();
  const onResClose = () => {
    if (!res.writableEnded) {
      try { clientAbort.abort(); } catch {}
    }
  };
  res.on('close', onResClose);

  try {
    const sid = req.query.sid;
    const target = req.query.url;
    const qRef = req.query.ref || '';
    const qOrigin = req.query.origin || '';
    if (!target) return res.status(400).send('url required');

    let targetUrl;
    try { targetUrl = new URL(target); } catch { return res.status(400).send('bad url'); }

    const session = sid ? sessions.get(sid) : null;
    const cookieHdr = buildCookieHeader(session?.cookies || [], targetUrl.href);

    const baseHeaders = {
      'user-agent': UA,
      'accept': '*/*',
      'accept-language': 'en-US,en;q=0.9,hi;q=0.8',
      'referer': qRef || session?.referer || targetUrl.origin + '/',
    };
    if (qOrigin || session?.origin) baseHeaders['origin'] = qOrigin || session.origin;

    let upstream = null;
    let lastStatus = 502;

    for (let mode = 0; mode < 4; mode++) {
      if (clientAbort.signal.aborted) return;
      const headers = { ...baseHeaders, 'accept-encoding': 'identity' };
      if (mode === 1) { headers['referer'] = targetUrl.origin + '/'; headers['origin'] = targetUrl.origin; }
      else if (mode === 2) { delete headers['origin']; headers['referer'] = targetUrl.origin + '/'; }
      else if (mode === 3) { delete headers['origin']; delete headers['referer']; }
      if (cookieHdr) headers['cookie'] = cookieHdr;
      if (req.headers.range) headers['range'] = req.headers.range;

      const resFetch = await fetch(targetUrl.href, { method: 'GET', headers, redirect: 'follow', signal: clientAbort.signal });
      lastStatus = resFetch.status;
      if ([401, 403, 404].includes(resFetch.status)) {
        try { await resFetch.body?.cancel(); } catch {}
        continue;
      }
      upstream = resFetch;
      break;
    }

    if (!upstream) {
      res.writeHead(lastStatus || 403, { 'Access-Control-Allow-Origin': '*' });
      return res.end();
    }

    const finalUrl = upstream.url || targetUrl.href;
    const ct = (upstream.headers.get('content-type') || '').toLowerCase();

    if (session) {
      const setCookies = typeof upstream.headers.getSetCookie === 'function'
        ? upstream.headers.getSetCookie()
        : (upstream.headers.get('set-cookie') ? [upstream.headers.get('set-cookie')] : []);
      updateSessionCookies(session, setCookies, targetUrl.hostname);
    }

    const baseUrl = getBaseUrl(req);

    const looksM3U8 = /\.m3u8(\?|$)/i.test(finalUrl) || ct.includes('mpegurl') || ct.includes('x-mpegurl');
    if (looksM3U8) {
      const text = await upstream.text();
      const proxyBase = `${baseUrl}/api/proxy`;
      const rewritten = rewriteM3U8(text, finalUrl, proxyBase, sid, qRef, qOrigin);
      res.writeHead(200, { 'Content-Type': 'application/vnd.apple.mpegurl; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
      return res.end(rewritten);
    }

    const looksMPD = /\.mpd(\?|$)/i.test(finalUrl) || ct.includes('dash+xml');
    if (looksMPD) {
      const text = await upstream.text();
      const dashBase = `${baseUrl}/dash/${sid}/`;
      const rewritten = rewriteMPD(text, finalUrl, dashBase);
      res.writeHead(200, { 'Content-Type': 'application/dash+xml; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
      return res.end(rewritten);
    }

    if (/\.(vtt|srt)(\?|$)/i.test(finalUrl) || ct.includes('text/vtt') || ct.includes('x-subrip')) {
      const text = await upstream.text();
      const isSrt = /\.srt(\?|$)/i.test(finalUrl) || ct.includes('x-subrip') || !text.trim().startsWith('WEBVTT');
      const vtt = isSrt ? srtToVtt(text) : text;
      res.writeHead(200, { 'Content-Type': 'text/vtt; charset=utf-8', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
      return res.end(vtt);
    }

    const outHeaders = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges', 'Cache-Control': 'no-store' };
    ['content-type', 'content-range', 'accept-ranges'].forEach(h => { const v = upstream.headers.get(h); if (v) outHeaders[h] = v; });
    const cl = upstream.headers.get('content-length');
    if (cl) outHeaders['content-length'] = cl;

    if (clientAbort.signal.aborted || res.writableEnded) return;
    res.writeHead(upstream.status, outHeaders);

    if (upstream.body) {
      const nodeStream = Readable.fromWeb(upstream.body, { highWaterMark: 1024 * 1024 });
      nodeStream.on('error', () => { try { res.end(); } catch {} });
      res.on('close', () => { try { nodeStream.destroy(); } catch {} });
      nodeStream.pipe(res);
    } else res.end();
  } catch (e) {
    if (!clientAbort.signal.aborted && !res.headersSent) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.status(502).send('proxy error: ' + e.message);
    }
  } finally {
    res.off('close', onResClose);
  }
});

app.get('/health', (req, res) => res.json({ ok: true }));
app.get('/', (req, res) => res.send('RX Player Backend is running. Use /health or /api/resolve endpoints.'));

app.listen(PORT, () => {
  console.log(`Backend running: http://localhost:${PORT}`);
});
