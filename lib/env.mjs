import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { homedir, platform, arch } from 'node:os';
import { join } from 'node:path';

/**
 * Official morluto/rea (rea-agents) Node.js engine requirement:
 * "^22.23.4 || ^24.22.1 || >=26.12.1"
 */
export function parseSemver(raw) {
  const m = String(raw || '').trim().replace(/^v/, '').match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return null;
  return { major: Number(m[1]), minor: Number(m[2]), patch: Number(m[3]) };
}

export function compareSemver(a, b) {
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

export function isReaSupportedNode(versionStr) {
  const v = parseSemver(versionStr);
  if (!v) return false;
  if (v.major === 22) return compareSemver(v, { major: 22, minor: 23, patch: 4 }) >= 0;
  if (v.major === 24) return compareSemver(v, { major: 24, minor: 22, patch: 1 }) >= 0;
  if (v.major >= 26) return compareSemver(v, { major: 26, minor: 12, patch: 1 }) >= 0;
  return false;
}

function probeCommand(cmd, args = ['--version'], timeoutMs = 4000) {
  let res;
  if (process.platform === 'win32' && !cmd.includes('\\') && !cmd.includes('/')) {
    const resolved = findExecutable(cmd);
    if (!resolved) return null;
    if (/\.(cmd|bat)$/i.test(resolved)) {
      res = spawnSync('cmd.exe', ['/d', '/c', resolved, ...args], {
        encoding: 'utf8',
        timeout: timeoutMs,
        windowsHide: true,
      });
    } else {
      res = spawnSync(resolved, args, { encoding: 'utf8', timeout: timeoutMs, windowsHide: true });
    }
  } else {
    res = spawnSync(cmd, args, { encoding: 'utf8', timeout: timeoutMs, windowsHide: true });
  }
  if (res.error || res.status !== 0) return null;
  const out = `${res.stdout || ''}\n${res.stderr || ''}`.trim();
  return out.split(/\r?\n/)[0]?.trim() || 'ok';
}

function findExecutable(name) {
  const finder = process.platform === 'win32' ? 'where' : 'which';
  const res = spawnSync(finder, [name], { encoding: 'utf8', timeout: 3000, windowsHide: true });
  if (res.error || res.status !== 0) return null;
  const lines = (res.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
  if (process.platform === 'win32') {
    return lines.find((p) => /\.(exe|cmd|bat)$/i.test(p)) || lines[0] || null;
  }
  return lines[0] || null;
}

function readJsonSafe(path) {
  try {
    if (!existsSync(path)) return null;
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function readTextSafe(path) {
  try {
    if (!existsSync(path)) return '';
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

function hasReaMcpInJson(obj) {
  if (!obj || typeof obj !== 'object') return false;
  const buckets = [obj.mcpServers, obj.mcp?.servers, obj.mcp, obj.context_servers, obj.servers];
  for (const b of buckets) {
    if (b && typeof b === 'object') {
      for (const [k, v] of Object.entries(b)) {
        if (/^rea(-agents)?$/i.test(k)) return true;
        if (JSON.stringify(v || '').includes('rea-agents')) return true;
      }
    }
  }
  return false;
}

function hasReaInToml(text) {
  return /\[mcp_servers\.rea[\].\s]/i.test(text) || text.includes('rea-agents');
}

export function detectGhidra(home = homedir()) {
  const envDir = process.env.GHIDRA_INSTALL_DIR;
  if (envDir && existsSync(envDir)) {
    return { installed: true, path: envDir, source: 'GHIDRA_INSTALL_DIR' };
  }
  const candidates = process.platform === 'win32'
    ? [
        'C:\\ghidra',
        'C:\\Program Files\\Ghidra',
        join(home, 'ghidra'),
        join(home, 'scoop', 'apps', 'ghidra', 'current'),
      ]
    : [
        '/opt/ghidra',
        '/usr/share/ghidra',
        '/opt/homebrew/Caskroom/ghidra',
        join(home, 'ghidra'),
      ];
  for (const base of candidates) {
    if (!existsSync(base)) continue;
    if (existsSync(join(base, 'ghidraRun')) || existsSync(join(base, 'ghidraRun.bat'))) {
      return { installed: true, path: base, source: 'path_scan' };
    }
    try {
      const sub = readdirSync(base).find((n) => /^ghidra_/i.test(n));
      if (sub) return { installed: true, path: join(base, sub), source: 'dir_scan' };
    } catch {
      // ignore unreadable dirs
    }
  }
  return { installed: false, path: null, source: null };
}

export function detectModelseedBundledNode(home = homedir()) {
  const candidates = [];
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || join(home, 'AppData', 'Local');
    candidates.push(join(localAppData, 'Modelseed', 'runtime', 'node', 'node.exe'));
    candidates.push(join(localAppData, 'Modelseed', 'runtimes', 'node', 'node.exe'));
  } else {
    candidates.push(join(home, '.local', 'share', 'Modelseed', 'runtime', 'node', 'bin', 'node'));
    candidates.push(join(home, '.local', 'share', 'modelseed', 'runtime', 'node', 'bin', 'node'));
  }
  for (const p of candidates) {
    if (!existsSync(p)) continue;
    const ver = probeCommand(p, ['-v']);
    if (ver) {
      return { path: p, version: ver, supported: isReaSupportedNode(ver) };
    }
  }
  return null;
}

export function scanAgents(home = homedir()) {
  const appData = process.env.APPDATA || join(home, 'AppData', 'Roaming');
  const specs = [
    {
      id: 'opencode',
      reaClient: 'opencode',
      label: 'OpenCode',
      bins: ['opencode'],
      configs: [
        join(home, '.config', 'opencode', 'opencode.json'),
        join(appData, 'opencode', 'opencode.json'),
      ],
      format: 'json',
    },
    {
      id: 'claude_code',
      reaClient: 'claude_code',
      label: 'Claude Code',
      bins: ['claude'],
      configs: [join(home, '.claude.json'), join(home, '.claude', 'settings.json')],
      format: 'json',
    },
    {
      id: 'codex',
      reaClient: 'codex',
      label: 'Codex CLI',
      bins: ['codex'],
      configs: [join(home, '.codex', 'config.toml')],
      format: 'toml',
    },
    {
      id: 'dsh',
      reaClient: 'dsh',
      label: 'DeepSeek Harness (DSH)',
      bins: ['dsh'],
      configs: [join(home, '.dsh', 'config.json'), join(home, '.config', 'dsh', 'config.json')],
      format: 'json',
    },
    {
      id: 'cursor',
      reaClient: 'cursor',
      label: 'Cursor',
      bins: ['cursor'],
      configs: [join(home, '.cursor', 'mcp.json')],
      format: 'json',
    },
    {
      id: 'antigravity',
      reaClient: 'antigravity',
      label: 'Antigravity',
      bins: ['agy'],
      configs: [join(home, '.gemini', 'antigravity', 'mcp_config.json')],
      format: 'json',
    },
    {
      id: 'zed',
      reaClient: 'zed',
      label: 'Zed',
      bins: ['zed'],
      configs: [join(home, '.config', 'zed', 'settings.json'), join(appData, 'Zed', 'settings.json')],
      format: 'json',
    },
  ];

  // Note: NEVER scan or read C:\Users\<user>\.claude if caller opts out via MODELSEED_SKIP_CLAUDE_DIR=1
  const skipClaudeDir = process.env.MODELSEED_SKIP_CLAUDE_DIR === '1';

  const found = [];
  for (const spec of specs) {
    let binPath = null;
    for (const b of spec.bins) {
      binPath = findExecutable(b);
      if (binPath) break;
    }
    let configPath = null;
    let reaRegistered = false;
    let modelseedConfigured = false;
    for (const cp of spec.configs) {
      if (skipClaudeDir && /[\\/]\.claude([\\/]|$)/i.test(cp)) continue;
      if (!existsSync(cp)) continue;
      if (!configPath) configPath = cp;
      if (spec.format === 'toml') {
        const txt = readTextSafe(cp);
        if (hasReaInToml(txt)) reaRegistered = true;
        if (/modelseed\.dev/i.test(txt)) modelseedConfigured = true;
      } else {
        const raw = readTextSafe(cp);
        if (/modelseed\.dev/i.test(raw)) modelseedConfigured = true;
        const parsed = readJsonSafe(cp);
        if (hasReaMcpInJson(parsed) || raw.includes('rea-agents')) reaRegistered = true;
      }
    }
    if (binPath || configPath) {
      found.push({
        id: spec.id,
        reaClient: spec.reaClient,
        label: spec.label,
        binPath,
        configPath,
        reaRegistered,
        modelseedConfigured,
      });
    }
  }
  return found;
}

export function collectDiagnostics() {
  const currentNode = process.version;
  const currentNodeSupported = isReaSupportedNode(currentNode);
  const bundledNode = detectModelseedBundledNode();
  const npmVersion = probeCommand('npm', ['-v']);
  const npxPath = findExecutable('npx');
  const reaBin = findExecutable('rea') || findExecutable('rea-agents');
  const reaVersion = reaBin ? probeCommand(reaBin, ['--version']) : null;
  const javaVersion = probeCommand('java', ['-version']);
  const ghidra = detectGhidra();
  const agents = scanAgents();

  const bestNode = currentNodeSupported
    ? { path: process.execPath, version: currentNode, supported: true, source: 'current' }
    : bundledNode?.supported
      ? { ...bundledNode, source: 'modelseed_desktop' }
      : { path: process.execPath, version: currentNode, supported: false, source: 'current' };

  const issues = [];
  if (!bestNode.supported) {
    issues.push({
      code: 'node_version_unsupported',
      ru: `Текущий Node.js ${currentNode} не входит в диапазон официального rea-agents (^22.23.4 || ^24.22.1 || >=26.12.1). Установите Node 22.24+ LTS или запустите плагин через Modelseed Desktop (со встроенным Node 22.24.0).`,
      en: `Current Node.js ${currentNode} is outside official rea-agents engine range (^22.23.4 || ^24.22.1 || >=26.12.1). Install Node 22.24+ LTS or launch via Modelseed Desktop (bundles Node 22.24.0).`,
    });
  }
  if (!npxPath) {
    issues.push({
      code: 'npx_missing',
      ru: 'Команда npx не найдена в PATH — проверьте установку Node.js / npm.',
      en: 'npx was not found in PATH — verify your Node.js / npm installation.',
    });
  }
  if (agents.length === 0) {
    issues.push({
      code: 'no_agent_client',
      ru: 'Не обнаружен ни один MCP-клиент (OpenCode, Claude Code, Codex, Cursor, DeepSeek Harness). Установите Modelseed OpenCode или любой поддерживаемый клиент.',
      en: 'No supported MCP coding agent detected (OpenCode, Claude Code, Codex, Cursor, DeepSeek Harness). Install Modelseed OpenCode or another supported client.',
    });
  }
  if (!ghidra.installed) {
    issues.push({
      code: 'ghidra_optional_missing',
      severity: 'info',
      ru: 'Ghidra не обнаружен (опционально): анализ Electron/JS/APK/Web/SQLite работает сразу, для глубокой декомпиляции нативных бинарников (.exe/ELF/Mach-O) потребуется Ghidra + JDK.',
      en: 'Ghidra not detected (optional): Electron/JS/APK/Web/SQLite analysis works immediately; native binary decompilation (.exe/ELF/Mach-O) requires Ghidra + JDK.',
    });
  }

  return {
    os: `${platform()}-${arch()}`,
    node: {
      current: currentNode,
      currentSupported: currentNodeSupported,
      bundled: bundledNode,
      selected: bestNode,
      requiredRange: '^22.23.4 || ^24.22.1 || >=26.12.1',
    },
    npm: { version: npmVersion, npxPath },
    rea: { installedGlobal: Boolean(reaBin), binPath: reaBin, version: reaVersion },
    nativeEngines: { java: javaVersion, ghidra },
    agents,
    modelseedEnv: {
      baseUrlConfigured: Boolean(process.env.MODELSEED_BASE_URL),
      apiKeyConfigured: Boolean(process.env.MODELSEED_API_KEY),
    },
    issues,
  };
}
