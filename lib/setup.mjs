import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { collectDiagnostics } from './env.mjs';
import { buildEnglishPromptPack, buildRussianPromptPack, RECOMMENDED_MODELS } from './prompts.mjs';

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
export function buildOpenCodeConfigPatch(existing = {}, { baseUrl, apiKey, model = RECOMMENDED_MODELS.fast } = {}) {
  const next = JSON.parse(JSON.stringify(existing && typeof existing === 'object' ? existing : {}));
  if (!next.$schema) next.$schema = 'https://opencode.ai/config.json';

  if (baseUrl) {
    next.provider = next.provider && typeof next.provider === 'object' ? next.provider : {};
    const prevMs = next.provider.modelseed && typeof next.provider.modelseed === 'object'
      ? next.provider.modelseed
      : {};
    const prevOpts = prevMs.options && typeof prevMs.options === 'object' ? prevMs.options : {};
    const prevModels = prevMs.models && typeof prevMs.models === 'object' ? prevMs.models : {};

    next.provider.modelseed = {
      ...prevMs,
      npm: prevMs.npm || '@ai-sdk/openai-compatible',
      name: prevMs.name || 'Modelseed (DeepSeek · RU No-VPN)',
      options: {
        ...prevOpts,
        baseURL: normalizeBaseUrl(baseUrl),
        ...(apiKey ? { apiKey } : {}),
      },
      models: {
        ...prevModels,
        [RECOMMENDED_MODELS.fast]: prevModels[RECOMMENDED_MODELS.fast] || {
          name: 'DeepSeek V4.1 Flash (Modelseed · REA Fast)',
        },
        [RECOMMENDED_MODELS.deep]: prevModels[RECOMMENDED_MODELS.deep] || {
          name: 'DeepSeek V4 Pro (Modelseed · REA Deep)',
        },
      },
    };
    if (!next.model) {
      next.model = `modelseed/${model}`;
    }
  }

  next.mcp = next.mcp && typeof next.mcp === 'object' ? next.mcp : {};
  const existingRea = next.mcp.rea;
  if (!existingRea) {
    next.mcp.rea = {
      type: 'local',
      command: ['npx', '-y', 'rea-agents@latest', 'mcp'],
      enabled: true,
    };
  }
  return next;
}

export function writeOpenCodeConfig({ baseUrl, apiKey, model, home = homedir(), dryRun = false } = {}) {
  const cfgPath = join(home, '.config', 'opencode', 'opencode.json');
  let existing = {};
  if (existsSync(cfgPath)) {
    try {
      existing = JSON.parse(readFileSync(cfgPath, 'utf8'));
    } catch {
      existing = {};
    }
  }
  const merged = buildOpenCodeConfigPatch(existing, { baseUrl, apiKey, model });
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

export function runOfficialReaSetup({ client, nodePath, dryRun = false } = {}) {
  const spec = buildOfficialReaCommand(client);
  if (dryRun) {
    return { ok: true, dryRun: true, command: `${spec.command} ${spec.args.join(' ')}` };
  }
  const env = { ...process.env };
  if (nodePath) {
    const nodeDir = dirname(nodePath);
    const sep = process.platform === 'win32' ? ';' : ':';
    env.PATH = `${nodeDir}${sep}${env.PATH || ''}`;
  }
  const res = spawnSync(spec.command, spec.args, {
    stdio: 'inherit',
    env,
    shell: process.platform === 'win32',
  });
  return {
    ok: !res.error && res.status === 0,
    status: res.status ?? 1,
    command: `${spec.command} ${spec.args.join(' ')}`,
    error: res.error?.message || null,
  };
}

export function runSetupFlow(opts = {}) {
  const diag = collectDiagnostics();
  const baseUrl = normalizeBaseUrl(opts.baseUrl || process.env.MODELSEED_BASE_URL || 'https://ruapi.modelseed.dev/v1');
  const apiKey = opts.apiKey || process.env.MODELSEED_API_KEY || '';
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
