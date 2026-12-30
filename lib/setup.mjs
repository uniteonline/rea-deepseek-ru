import { spawn, spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { loadAuthProfile, mergeModelCatalog } from './auth.mjs';
import { collectDiagnostics, isReaSupportedNode } from './env.mjs';
import { buildEnglishPromptPack, buildRussianPromptPack, DEFAULT_MODEL_PRESETS, RECOMMENDED_MODELS } from './prompts.mjs';

export function normalizeBaseUrl(raw) {
  const cleaned = String(raw || '').trim().replace(/\/+$/, '');
  if (!cleaned) return 'https://ruapi.modelseed.dev/v1';
  return cleaned.endsWith('/v1') ? cleaned : `${cleaned}/v1`;
}

export function installPromptPacks({ baseUrl, home = homedir() } = {}) {
  const dir = join(home, '.modelseed', 'rea-deepseek');
  mkdirSync(dir, { recursive: true });
  const ruPath = join(dir, 'PROMPT_RU.md');
  const enPath = join(dir, 'PROMPT_EN.md');
  writeFileSync(ruPath, buildRussianPromptPack({ baseUrl }), 'utf8');
  writeFileSync(enPath, buildEnglishPromptPack({ baseUrl }), 'utf8');
  return { dir, ruPath, enPath };
}

/**
 * Safely merge official `rea-agents` MCP server + Modelseed DeepSeek provider
 * into OpenCode v2 config (~/.config/opencode/opencode.json) with atomic backup.
 */
export function buildOpenCodeConfigPatch(
  existing = {},
  { baseUrl, apiKey, model = RECOMMENDED_MODELS.fast, liveModels = [] } = {},
) {
  const next = JSON.parse(JSON.stringify(existing && typeof existing === 'object' ? existing : {}));
  if (!next.$schema) next.$schema = 'https://opencode.ai/config.json';

  if (baseUrl) {
    const cleanUrl = normalizeBaseUrl(baseUrl);
    // OpenCode v2 schema (`providers.modelseed.settings.baseURL`) — canonical format
    next.providers = next.providers && typeof next.providers === 'object' ? next.providers : {};
    const prevV2 = next.providers.modelseed && typeof next.providers.modelseed === 'object'
      ? next.providers.modelseed
      : {};
    const prevSettings = prevV2.settings && typeof prevV2.settings === 'object' ? prevV2.settings : {};
    const existingIds = Array.isArray(prevV2.models)
      ? prevV2.models.map((m) => (typeof m === 'string' ? m : m?.id)).filter(Boolean)
      : [];
    const mergedModels = mergeModelCatalog([...liveModels, ...existingIds], DEFAULT_MODEL_PRESETS);

    next.providers.modelseed = {
      ...prevV2,
      name: prevV2.name || 'Modelseed (DeepSeek & Gemini · RU No-VPN)',
      type: prevV2.type || 'openai-compat',
      settings: {
        ...prevSettings,
        baseURL: cleanUrl,
        ...(apiKey ? { apiKey } : {}),
      },
      models: mergedModels,
    };
    if (!next.model) {
      next.model = `modelseed/${model}`;
    }
  }

  next.mcp = next.mcp && typeof next.mcp === 'object' ? next.mcp : {};
  const existingRea = next.mcp.rea || next.mcp.servers?.rea;
  if (!existingRea) {
    next.mcp.rea = {
      type: 'local',
      command: ['npx', '-y', 'rea-agents@latest', 'mcp'],
      enabled: true,
    };
  }
  return next;
}

export function writeOpenCodeConfig({ baseUrl, apiKey, model, liveModels = [], home = homedir(), dryRun = false } = {}) {
  const cfgPath = join(home, '.config', 'opencode', 'opencode.json');
  let existing = {};
  if (existsSync(cfgPath)) {
    try {
      existing = JSON.parse(readFileSync(cfgPath, 'utf8'));
    } catch {
      existing = {};
    }
  }
  const merged = buildOpenCodeConfigPatch(existing, { baseUrl, apiKey, model, liveModels });
  if (dryRun) {
    return { path: cfgPath, dryRun: true, written: false };
  }
  mkdirSync(dirname(cfgPath), { recursive: true });
  if (existsSync(cfgPath)) {
    copyFileSync(cfgPath, `${cfgPath}.bak-${Date.now()}`);
  }
  writeFileSync(cfgPath, JSON.stringify(merged, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
  return { path: cfgPath, dryRun: false, written: true };
}

export function buildOfficialReaCommand(client, extraArgs = []) {
  const args = ['--yes', 'rea-agents@latest', 'setup'];
  if (client && client !== 'auto') {
    args.push('--client', client);
  }
  return { command: 'npx', args: [...args, ...extraArgs] };
}

/**
 * Resolve a zero-shell, zero-DEP0190 invocation for `npx` bound to the exact
 * selected Node binary (e.g. Modelseed Desktop portable Node v22.24.0), so
 * official `rea-agents@latest` never crashes on an incompatible system Node.
 */
export function resolveNpxInvocation(nodePath = process.execPath, npxArgs = []) {
  const nodeBin = nodePath || process.execPath;
  const nodeDir = dirname(nodeBin);
  const sep = process.platform === 'win32' ? ';' : ':';
  const env = {
    ...process.env,
    PATH: `${nodeDir}${sep}${process.env.PATH || ''}`,
  };

  // Official Node.js Windows zips & POSIX installs ship npx-cli.js alongside node
  const npxCliCandidates = [
    join(nodeDir, 'node_modules', 'npm', 'bin', 'npx-cli.js'),
    join(nodeDir, '..', 'lib', 'node_modules', 'npm', 'bin', 'npx-cli.js'),
  ];
  const npxCli = npxCliCandidates.find((p) => existsSync(p));
  if (npxCli) {
    return { command: nodeBin, args: [npxCli, ...npxArgs], env };
  }

  if (process.platform === 'win32') {
    const npxCmd = join(nodeDir, 'npx.cmd');
    const target = existsSync(npxCmd) ? npxCmd : 'npx.cmd';
    return { command: 'cmd.exe', args: ['/d', '/c', target, ...npxArgs], env };
  }
  return { command: 'npx', args: npxArgs, env };
}

export function runOfficialReaSetup({ client, nodePath, dryRun = false } = {}) {
  const spec = buildOfficialReaCommand(client);
  if (dryRun) {
    return { ok: true, dryRun: true, command: `${spec.command} ${spec.args.join(' ')}` };
  }
  const inv = resolveNpxInvocation(nodePath || process.execPath, spec.args);
  const res = spawnSync(inv.command, inv.args, {
    stdio: 'inherit',
    env: inv.env,
  });
  return {
    ok: !res.error && res.status === 0,
    status: res.status ?? 1,
    command: `${spec.command} ${spec.args.join(' ')}`,
    error: res.error?.message || null,
  };
}

/**
 * Transparent MCP stdio proxy: binds PATH to the verified Node (>=22.23.4) runtime
 * and forwards stdin/stdout/stderr directly to unmodified official `rea-agents@latest mcp`.
 */
export function runOfficialReaMcp({ nodePath, extraArgs = [] } = {}) {
  const selectedNode = nodePath && existsSync(nodePath) ? nodePath : process.execPath;
  if (!isReaSupportedNode(process.version) && selectedNode === process.execPath) {
    const diag = collectDiagnostics();
    if (diag.node.selected?.supported && diag.node.selected?.path) {
      return runOfficialReaMcp({ nodePath: diag.node.selected.path, extraArgs });
    }
  }
  const inv = resolveNpxInvocation(selectedNode, ['-y', 'rea-agents@latest', 'mcp', ...extraArgs]);
  return new Promise((resolve) => {
    const child = spawn(inv.command, inv.args, {
      stdio: 'inherit',
      env: inv.env,
    });
    const forward = (sig) => {
      try {
        child.kill(sig);
      } catch {
        // ignore if already exited
      }
    };
    process.on('SIGINT', forward);
    process.on('SIGTERM', forward);
    child.on('error', (err) => {
      console.error('[rea-deepseek mcp] launch error:', err?.message || err);
      resolve(1);
    });
    child.on('exit', (code) => {
      process.off('SIGINT', forward);
      process.off('SIGTERM', forward);
      resolve(code ?? 0);
    });
  });
}

export function runSetupFlow(opts = {}) {
  const diag = collectDiagnostics();
  const savedAuth = loadAuthProfile({ home: opts.home });
  const baseUrl = normalizeBaseUrl(
    opts.baseUrl || process.env.MODELSEED_BASE_URL || savedAuth?.baseUrl || 'https://ruapi.modelseed.dev/v1',
  );
  const apiKey = opts.apiKey || process.env.MODELSEED_API_KEY || savedAuth?.apiKey || '';
  const model = opts.model || RECOMMENDED_MODELS.fast;

  const prompts = installPromptPacks({ baseUrl, home: opts.home });

  let opencodeResult = null;
  const shouldConfigureOpenCode =
    opts.configureOpenCode === true ||
    opts.client === 'opencode' ||
    (opts.preset === 'modelseed' && diag.agents.some((a) => a.id === 'opencode'));

  if (shouldConfigureOpenCode) {
    opencodeResult = writeOpenCodeConfig({
      baseUrl,
      apiKey,
      model,
      liveModels: opts.liveModels || [],
      home: opts.home,
      dryRun: opts.dryRun,
    });
  }

  let reaResult = null;
  if (!opts.skipReaInstall) {
    const targetClient =
      opts.client && opts.client !== 'auto'
        ? opts.client
        : diag.agents[0]?.reaClient || null;
    reaResult = runOfficialReaSetup({
      client: targetClient,
      nodePath: diag.node.selected?.path,
      dryRun: opts.dryRun || !diag.node.selected?.supported,
    });
  }

  return { diag, baseUrl, model, prompts, opencodeResult, reaResult };
}
