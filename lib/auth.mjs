import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { DEFAULT_MODEL_PRESETS } from './prompts.mjs';

export const DEFAULT_CONSOLE_ORIGIN = 'https://console.modelseed.dev';

export function authProfilePath(home = homedir()) {
  return join(home, '.modelseed', 'rea-deepseek', 'auth.json');
}

export function loadAuthProfile({ home = homedir() } = {}) {
  const path = authProfilePath(home);
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveAuthProfile({ apiKey, baseUrl, account = null, deviceId = '', home = homedir() } = {}) {
  const path = authProfilePath(home);
  mkdirSync(dirname(path), { recursive: true });
  const doc = {
    version: 1,
    savedAt: new Date().toISOString(),
    baseUrl: baseUrl || 'https://ruapi.modelseed.dev/v1',
    apiKey: String(apiKey || ''),
    deviceId: String(deviceId || ''),
    ...(account ? { account } : {}),
  };
  writeFileSync(path, JSON.stringify(doc, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  return { path, profile: doc };
}

export function resolveDevicePlatform() {
  if (process.platform === 'win32') return 'windows-x64';
  if (process.platform === 'darwin') {
    return process.arch === 'arm64' ? 'macos-aarch64' : 'macos-x86_64';
  }
  return 'linux-x64';
}

export function openBrowserUrl(url) {
  try {
    if (process.platform === 'win32') {
      spawn('cmd.exe', ['/d', '/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
      return true;
    }
    if (process.platform === 'darwin') {
      spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
      return true;
    }
    spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
    return true;
  } catch {
    return false;
  }
}

export async function startDeviceLogin({
  consoleOrigin = DEFAULT_CONSOLE_ORIGIN,
  label = 'REA x DeepSeek CLI',
  platform = resolveDevicePlatform(),
  fetcher = fetch,
} = {}) {
  const res = await fetcher(`${consoleOrigin.replace(/\/+$/, '')}/api/installer/device/start`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Modelseed-Surface': 'user',
    },
    body: JSON.stringify({ platform, label }),
    signal: AbortSignal.timeout(15_000),
  });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.success || !body?.data?.device_code) {
    throw new Error(body?.code || `device_start_failed_http_${res.status}`);
  }
  const d = body.data;
  const verifyUrl = `${d.verification_uri}?code=${encodeURIComponent(d.user_code)}`;
  return {
    deviceCode: d.device_code,
    userCode: d.user_code,
    verificationUri: d.verification_uri,
    verifyUrl,
    expiresIn: Number(d.expires_in) || 600,
    interval: Math.max(5, Number(d.interval) || 5),
  };
}

export async function pollDeviceLogin({
  consoleOrigin = DEFAULT_CONSOLE_ORIGIN,
  deviceCode,
  intervalSec = 5,
  expiresInSec = 600,
  fetcher = fetch,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  onTick = null,
} = {}) {
  const origin = consoleOrigin.replace(/\/+$/, '');
  const deadline = Date.now() + expiresInSec * 1000;
  let waitMs = Math.max(5000, intervalSec * 1000);

  while (Date.now() < deadline) {
    await sleep(waitMs);
    if (typeof onTick === 'function') onTick();

    const res = await fetcher(`${origin}/api/installer/device/poll`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Modelseed-Surface': 'user',
      },
      body: JSON.stringify({ device_code: deviceCode }),
      signal: AbortSignal.timeout(15_000),
    });
    const body = await res.json().catch(() => null);
    if (res.status === 202 || body?.data?.state === 'pending') {
      continue;
    }
    if (res.status === 429) {
      waitMs = Math.min(10_000, waitMs + 1000);
      continue;
    }
    if (res.ok && body?.success && body?.data?.state === 'approved' && body?.data?.api_key) {
      // Best-effort ack so encrypted key is immediately cleared on server
      await fetcher(`${origin}/api/installer/device/ack`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Modelseed-Surface': 'user',
        },
        body: JSON.stringify({ device_code: deviceCode }),
        signal: AbortSignal.timeout(10_000),
      }).catch(() => {});

      const rawKey = String(body.data.api_key);
      return {
        apiKey: rawKey.startsWith('sk-') ? rawKey : `sk-${rawKey}`,
        deviceId: body.data.device_id || '',
        account: body.data.account || null,
      };
    }
    throw new Error(body?.code || `device_poll_failed_http_${res.status}`);
  }
  throw new Error('login_timeout');
}

function isChatModelId(id) {
  const lower = String(id || '').toLowerCase();
  if (!lower) return false;
  return !(
    lower.includes('embed') ||
    lower.includes('whisper') ||
    lower.includes('tts') ||
    lower.includes('dall-e') ||
    lower.includes('seedream') ||
    lower.includes('seedance') ||
    lower.includes('imagen') ||
    lower.includes('veo') ||
    lower.includes('sora') ||
    lower.includes('kling') ||
    lower.includes('rerank') ||
    lower.includes('moderation') ||
    lower.includes('audio-transcribe')
  );
}

/**
 * Merge live `/v1/models` response with built-in DeepSeek + Gemini 4 presets,
 * prioritizing DeepSeek and Gemini series models for REA reverse-engineering loops.
 */
export function mergeModelCatalog(liveIds = [], presets = DEFAULT_MODEL_PRESETS) {
  const seen = new Set();
  const out = [];
  const presetMap = new Map(presets.map((m) => [m.id.toLowerCase(), m]));

  // 1. Always preserve curated DeepSeek + Gemini 4 presets first (using live casing when present)
  const liveByLower = new Map(
    liveIds
      .map((x) => String(x || '').trim())
      .filter(isChatModelId)
      .map((id) => [id.toLowerCase(), id]),
  );

  for (const p of presets) {
    const k = p.id.toLowerCase();
    const id = liveByLower.get(k) || p.id;
    if (!seen.has(k)) {
      seen.add(k);
      out.push({ id, name: p.name });
    }
  }

  // 2. Append any additional live DeepSeek / Gemini models discovered on the user's account
  const extras = [...liveByLower.values()].filter((id) => !seen.has(id.toLowerCase()));
  const priorityExtras = extras.filter((id) => /^(deepseek|gemini)/i.test(id));
  const otherExtras = extras.filter((id) => !/^(deepseek|gemini)/i.test(id));

  for (const id of [...priorityExtras, ...otherExtras].slice(0, 20)) {
    const k = id.toLowerCase();
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ id, name: presetMap.get(k)?.name || `${id} (Modelseed)` });
  }
  return out;
}

export async function fetchLiveModels({ baseUrl, apiKey, fetcher = fetch } = {}) {
  if (!baseUrl || !apiKey) return [];
  try {
    const clean = String(baseUrl).trim().replace(/\/+$/, '');
    const url = clean.endsWith('/v1') ? `${clean}/models` : `${clean}/v1/models`;
    const res = await fetcher(url, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return [];
    const data = await res.json().catch(() => null);
    const items = Array.isArray(data?.data) ? data.data : [];
    return items.map((m) => String(m?.id || '').trim()).filter(Boolean);
  } catch {
    return [];
  }
}
