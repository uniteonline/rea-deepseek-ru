import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadAuthProfile, mergeModelCatalog, saveAuthProfile } from '../lib/auth.mjs';
import { isReaSupportedNode, parseSemver } from '../lib/env.mjs';
import { buildRussianPromptPack, DEFAULT_MODEL_PRESETS, RECOMMENDED_MODELS } from '../lib/prompts.mjs';
import {
  buildOfficialReaCommand,
  buildOpenCodeConfigPatch,
  installPromptPacks,
  normalizeBaseUrl,
  resolveNpxInvocation,
  writeOpenCodeConfig,
} from '../lib/setup.mjs';

test('isReaSupportedNode enforces official morluto/rea engines (^22.23.4 || ^24.22.1 || >=26.12.1)', () => {
  assert.equal(isReaSupportedNode('v20.19.0'), false);
  assert.equal(isReaSupportedNode('v22.23.3'), false);
  assert.equal(isReaSupportedNode('v22.23.4'), true);
  assert.equal(isReaSupportedNode('v22.24.0'), true);
  assert.equal(isReaSupportedNode('v24.13.0'), false);
  assert.equal(isReaSupportedNode('v24.22.1'), true);
  assert.equal(isReaSupportedNode('v25.0.0'), false);
  assert.equal(isReaSupportedNode('v26.12.0'), false);
  assert.equal(isReaSupportedNode('v26.12.1'), true);
  assert.equal(parseSemver('invalid'), null);
});

test('normalizeBaseUrl appends /v1 cleanly', () => {
  assert.equal(normalizeBaseUrl('https://ruapi.modelseed.dev'), 'https://ruapi.modelseed.dev/v1');
  assert.equal(normalizeBaseUrl('https://ruapi.modelseed.dev/v1/'), 'https://ruapi.modelseed.dev/v1');
  assert.equal(normalizeBaseUrl(''), 'https://ruapi.modelseed.dev/v1');
});

test('buildOpenCodeConfigPatch merges modelseed DeepSeek + official rea-agents MCP without clobbering existing config', () => {
  const existing = {
    theme: 'dark',
    mcp: {
      other: { type: 'local', command: ['echo', 'hi'] },
    },
  };
  const patched = buildOpenCodeConfigPatch(existing, {
    baseUrl: 'https://ruapi.modelseed.dev',
    apiKey: 'sk-test-placeholder',
  });
  assert.equal(patched.theme, 'dark');
  assert.deepEqual(patched.mcp.other, existing.mcp.other);
  assert.deepEqual(patched.mcp.rea.command, ['npx', '-y', 'rea-agents@latest', 'mcp']);
  assert.equal(patched.providers.modelseed.settings.baseURL, 'https://ruapi.modelseed.dev/v1');
  assert.equal(patched.providers.modelseed.settings.apiKey, 'sk-test-placeholder');
  assert.equal(patched.model, `modelseed/${RECOMMENDED_MODELS.fast}`);
  const modelIds = patched.providers.modelseed.models.map((m) => m.id);
  assert.ok(modelIds.includes('DeepSeek-V4.1-Flash-1214'));
  assert.ok(modelIds.includes('deepseek-v4-pro'));
  assert.ok(modelIds.includes('gemini-4-neon'));
  assert.ok(modelIds.includes('gemini-4-carbon'));
  assert.ok(modelIds.includes('gemini-4-hydrogen'));
});

test('mergeModelCatalog prioritizes DeepSeek & Gemini 4 and filters non-chat media/embed models', () => {
  const merged = mergeModelCatalog(
    ['seedance-2.5', 'seedream-5-0-pro', 'text-embedding-3-large', 'gemini-4-ultra', 'claude-sonnet-5-6'],
    DEFAULT_MODEL_PRESETS,
  );
  const ids = merged.map((m) => m.id);
  assert.ok(ids.includes('DeepSeek-V4.1-Flash-1214'));
  assert.ok(ids.includes('gemini-4-neon'));
  assert.ok(ids.includes('gemini-4-ultra'));
  assert.ok(ids.includes('claude-sonnet-5-6'));
  assert.ok(!ids.includes('seedance-2.5'));
  assert.ok(!ids.includes('seedream-5-0-pro'));
  assert.ok(!ids.includes('text-embedding-3-large'));
});

test('saveAuthProfile & loadAuthProfile persist Modelseed account profile safely in isolated temp home', () => {
  const tmpHome = mkdtempSync(join(tmpdir(), 'rea-auth-test-'));
  try {
    saveAuthProfile({
      apiKey: 'sk-unit-test-only',
      baseUrl: 'https://ruapi.modelseed.dev/v1',
      account: { username: 'tester', email: 't@example.invalid' },
      deviceId: 'dev123',
      home: tmpHome,
    });
    const loaded = loadAuthProfile({ home: tmpHome });
    assert.equal(loaded.apiKey, 'sk-unit-test-only');
    assert.equal(loaded.account.username, 'tester');
  } finally {
    rmSync(tmpHome, { recursive: true, force: true });
  }
});

test('buildOfficialReaCommand always invokes official rea-agents@latest', () => {
  assert.deepEqual(buildOfficialReaCommand('opencode'), {
    command: 'npx',
    args: ['--yes', 'rea-agents@latest', 'setup', '--client', 'opencode'],
  });
  assert.deepEqual(buildOfficialReaCommand('auto'), {
    command: 'npx',
    args: ['--yes', 'rea-agents@latest', 'setup'],
  });
});

test('resolveNpxInvocation binds PATH to selected Node dir without shell:true', () => {
  const inv = resolveNpxInvocation(process.execPath, ['-y', 'rea-agents@latest', 'mcp']);
  assert.ok(inv.command);
  assert.ok(Array.isArray(inv.args) && inv.args.includes('rea-agents@latest'));
  assert.ok(inv.env.PATH.startsWith(join(process.execPath, '..')));
});

test('installPromptPacks & writeOpenCodeConfig write valid UTF-8 files in isolated temp home', () => {
  const tmpHome = mkdtempSync(join(tmpdir(), 'rea-deepseek-test-'));
  try {
    const prompts = installPromptPacks({ baseUrl: 'https://ruapi.modelseed.dev/v1', home: tmpHome });
    const ruText = readFileSync(prompts.ruPath, 'utf8');
    assert.ok(ruText.includes('SPEC.md'));
    assert.ok(ruText.includes('DeepSeek-V4.1-Flash-1214'));
    assert.ok(buildRussianPromptPack().includes('Clean-Room'));

    const res = writeOpenCodeConfig({
      baseUrl: 'https://ruapi.modelseed.dev/v1',
      apiKey: 'sk-dummy',
      home: tmpHome,
    });
    assert.equal(res.written, true);
    const saved = JSON.parse(readFileSync(res.path, 'utf8'));
    assert.equal(saved.mcp.rea.enabled, true);
  } finally {
    rmSync(tmpHome, { recursive: true, force: true });
  }
});
