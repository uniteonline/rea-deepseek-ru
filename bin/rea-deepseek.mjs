#!/usr/bin/env node
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import {
  fetchLiveModels,
  loadAuthProfile,
  openBrowserUrl,
  pollDeviceLogin,
  saveAuthProfile,
  startDeviceLogin,
} from '../lib/auth.mjs';
import { collectDiagnostics } from '../lib/env.mjs';
import { buildEnglishPromptPack, buildRussianPromptPack, RECOMMENDED_MODELS } from '../lib/prompts.mjs';
import { normalizeBaseUrl, runOfficialReaMcp, runSetupFlow, writeOpenCodeConfig } from '../lib/setup.mjs';

function parseCliArgs(argv) {
  const args = {
    command: 'menu',
    lang: (process.env.LANG || '').toLowerCase().startsWith('en') ? 'en' : 'ru',
    json: false,
    preset: '',
    baseUrl: process.env.MODELSEED_BASE_URL || '',
    apiKey: process.env.MODELSEED_API_KEY || '',
    model: RECOMMENDED_MODELS.fast,
    client: 'auto',
    dryRun: false,
    skipReaInstall: false,
    auto: false,
  };
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') args.json = true;
    else if (a === '--dry-run') args.dryRun = true;
    else if (a === '--skip-rea-install') args.skipReaInstall = true;
    else if (a === '--auto' || a === '-y') args.auto = true;
    else if (a === '--lang') args.lang = (argv[++i] || 'ru').toLowerCase();
    else if (a === '--preset') args.preset = argv[++i] || '';
    else if (a === '--base-url') args.baseUrl = argv[++i] || '';
    else if (a === '--api-key') args.apiKey = argv[++i] || '';
    else if (a === '--model') args.model = argv[++i] || RECOMMENDED_MODELS.fast;
    else if (a === '--client') args.client = argv[++i] || 'auto';
    else if (a === '-h' || a === '--help') args.command = 'help';
    else rest.push(a);
  }
  if (args.command !== 'help' && rest.length > 0) {
    args.command = rest[0];
  }
  return args;
}

function t(lang, ru, en) {
  return lang === 'en' ? en : ru;
}

function printBanner(lang) {
  console.log('');
  console.log('==================================================================');
  console.log(t(
    lang,
    '  REA × DeepSeek (RU) — Прозрачный запуск официального morluto/rea',
    '  REA x DeepSeek — Transparent Launcher for Official morluto/rea'
  ));
  console.log('  Upstream: https://github.com/morluto/rea (npm: rea-agents)');
  console.log('  Docs    : https://modelseed.dev/rea-deepseek/');
  console.log('==================================================================');
}

function printDoctor(diag, lang) {
  printBanner(lang);
  const ok = (b) => (b ? '[OK]' : '[!]');
  console.log(`\n${t(lang, 'Система', 'System')}        : ${diag.os}`);
  console.log(`${ok(diag.node.currentSupported)} Node.js     : ${diag.node.current} (${t(lang, 'нужен', 'needs')} ${diag.node.requiredRange})`);
  if (diag.node.bundled) {
    console.log(`${ok(diag.node.bundled.supported)} Modelseed Node: ${diag.node.bundled.version} (${diag.node.bundled.path})`);
  }
  console.log(`${ok(Boolean(diag.npm.npxPath))} npm / npx   : ${diag.npm.version || 'not found'}`);
  console.log(`${ok(diag.rea.installedGlobal)} rea-agents  : ${diag.rea.version || t(lang, 'будет загружен через npx rea-agents@latest', 'will run via npx rea-agents@latest')}`);
  console.log(`${ok(diag.nativeEngines.ghidra.installed)} Ghidra      : ${diag.nativeEngines.ghidra.installed ? diag.nativeEngines.ghidra.path : t(lang, 'не найден (опционально для .exe/ELF/Mach-O)', 'not found (optional for native binaries)')}`);
  console.log(`${ok(Boolean(diag.nativeEngines.java))} Java (JDK)  : ${diag.nativeEngines.java || t(lang, 'не найден (нужен только для Ghidra)', 'not found (only needed for Ghidra)')}`);
  console.log(`${ok(diag.modelseedEnv.baseUrlConfigured)} Modelseed   : base_url=${diag.modelseedEnv.baseUrlConfigured ? 'set' : 'default'}, api_key=${diag.modelseedEnv.apiKeyConfigured ? 'set (redacted)' : 'not set'}`);

  console.log(`\n${t(lang, 'Найденные ИИ-клиенты (MCP):', 'Detected AI Coding Agents (MCP):')}`);
  if (diag.agents.length === 0) {
    console.log(`  - ${t(lang, 'Клиенты не найдены (рекомендуем Modelseed OpenCode)', 'None found (Modelseed OpenCode recommended)')}`);
  } else {
    for (const a of diag.agents) {
      const reaTag = a.reaRegistered ? 'rea-mcp=ON' : 'rea-mcp=OFF';
      const msTag = a.modelseedConfigured ? 'modelseed=ON' : 'modelseed=OFF';
      console.log(`  - ${a.label.padEnd(22)} [--client ${a.reaClient}]  ${reaTag}  ${msTag}`);
    }
  }

  if (diag.issues.length > 0) {
    console.log(`\n${t(lang, 'Рекомендации:', 'Recommendations:')}`);
    for (const item of diag.issues) {
      const icon = item.severity === 'info' ? '[i]' : '[!]';
      console.log(`  ${icon} ${lang === 'en' ? item.en : item.ru}`);
    }
  } else {
    console.log(`\n[OK] ${t(lang, 'Окружение полностью готово к запуску REA × DeepSeek!', 'Environment is fully ready for REA x DeepSeek!')}`);
  }
}

function printHelp(lang) {
  printBanner(lang);
  console.log(`
${t(lang, 'Команды:', 'Commands:')}
  rea-deepseek doctor [--json] [--lang ru|en]
      ${t(lang, 'Проверить Node.js (>=22.23.4), npx, Ghidra/Java и найденные ИИ-клиенты', 'Inspect Node.js (>=22.23.4), npx, Ghidra/Java and installed AI agents')}

  rea-deepseek login [--base-url <url>] [--lang ru|en]
      ${t(lang, 'Войти в аккаунт Modelseed через браузер (Device Flow), получить API-ключ и синхронизировать модели DeepSeek + Gemini 4', 'Sign in to Modelseed via browser (Device Flow), store API key locally, and sync DeepSeek + Gemini 4 models')}

  rea-deepseek setup [--preset modelseed] [--base-url <url>] [--client <auto|opencode|claude_code|codex|cursor|dsh>] [--dry-run]
      ${t(lang, 'Установить русские Clean-Room промпты, настроить DeepSeek + Gemini 4 (Modelseed) и запустить официальный npx rea-agents@latest setup', 'Install Clean-Room prompts, wire DeepSeek + Gemini 4 (Modelseed), and launch official npx rea-agents@latest setup')}

  rea-deepseek prompts [--lang ru|en]
      ${t(lang, 'Вывести готовые промпты для анализа Electron, сайтов/HAR и нативных бинарников', 'Print ready-to-paste Clean-Room prompts for Electron, Web/HAR, and native binaries')}

  rea-deepseek mcp
      ${t(lang, 'Запустить официальный MCP-сервер rea-agents@latest (stdio) на проверенной версии Node.js', 'Launch the official rea-agents@latest stdio MCP server pinned to the verified Node.js runtime')}
`);
}

async function runBrowserLogin(args) {
  printBanner(args.lang);
  const baseUrl = normalizeBaseUrl(args.baseUrl || (args.lang === 'en' ? 'https://api.modelseed.dev/v1' : 'https://ruapi.modelseed.dev/v1'));
  console.log(`\n${t(args.lang, 'Запрос кода входа в Modelseed...', 'Requesting Modelseed browser sign-in code...')}`);
  const started = await startDeviceLogin({ label: 'REA x DeepSeek CLI' });
  const opened = openBrowserUrl(started.verifyUrl);
  console.log(`\n${t(args.lang, 'Код подтверждения', 'Verification code')}: ${started.userCode}`);
  console.log(`${t(args.lang, 'Ссылка для входа ', 'Sign-in URL      ')}: ${started.verifyUrl}`);
  if (opened) {
    console.log(t(args.lang, '(Браузер открыт автоматически — подтвердите подключение устройства)', '(Browser opened automatically — approve this device to continue)'));
  }
  process.stdout.write(t(args.lang, 'Ожидание подтверждения...', 'Waiting for approval...'));
  const approved = await pollDeviceLogin({
    deviceCode: started.deviceCode,
    intervalSec: started.interval,
    expiresInSec: started.expiresIn,
    onTick: () => process.stdout.write('.'),
  });
  console.log('');
  const saved = saveAuthProfile({
    apiKey: approved.apiKey,
    baseUrl,
    account: approved.account,
    deviceId: approved.deviceId,
  });
  const liveModels = await fetchLiveModels({ baseUrl, apiKey: approved.apiKey });
  const oc = writeOpenCodeConfig({
    baseUrl,
    apiKey: approved.apiKey,
    model: args.model,
    liveModels,
  });
  const who = approved.account?.email || approved.account?.username || 'Modelseed';
  console.log(`\n[OK] ${t(args.lang, `Вход выполнен (${who}). Ключ сохранён локально`, `Signed in (${who}). Key stored locally`)}: ${saved.path}`);
  console.log(`[OK] ${t(args.lang, 'Модели DeepSeek + Gemini 4 записаны в OpenCode', 'DeepSeek + Gemini 4 models synced to OpenCode')}: ${oc.path} (${liveModels.length ? `${liveModels.length} live` : 'presets'})`);
  return { ...approved, baseUrl, liveModels };
}

async function runInteractiveMenu(args) {
  const diag = collectDiagnostics();
  printDoctor(diag, args.lang);
  const savedAuth = loadAuthProfile();
  const effectiveKey = args.apiKey || savedAuth?.apiKey || '';
  const effectiveBaseUrl = normalizeBaseUrl(args.baseUrl || savedAuth?.baseUrl || (args.lang === 'en' ? 'https://api.modelseed.dev/v1' : 'https://ruapi.modelseed.dev/v1'));

  if (args.auto || !input.isTTY) {
    const liveModels = effectiveKey ? await fetchLiveModels({ baseUrl: effectiveBaseUrl, apiKey: effectiveKey }) : [];
    const res = runSetupFlow({
      preset: args.preset || 'modelseed',
      baseUrl: effectiveBaseUrl,
      apiKey: effectiveKey,
      model: args.model,
      liveModels,
      client: args.client,
      dryRun: args.dryRun,
      skipReaInstall: args.skipReaInstall,
    });
    console.log(`\n[OK] ${t(args.lang, 'Промпты сохранены в', 'Prompt packs saved to')}: ${res.prompts.ruPath}`);
    if (res.opencodeResult) {
      console.log(`[OK] OpenCode config (DeepSeek + Gemini 4): ${res.opencodeResult.path} (dryRun=${res.opencodeResult.dryRun})`);
    }
    if (res.reaResult) {
      console.log(`[${res.reaResult.ok ? 'OK' : '!'}] Official REA setup: ${res.reaResult.command}`);
    }
    return;
  }

  const rl = createInterface({ input, output });
  try {
    console.log('\n------------------------------------------------------------------');
    console.log(t(
      args.lang,
      'Выберите действие:\n  [1] Запустить полную настройку (официальный npx rea-agents@latest setup + DeepSeek & Gemini 4 + русские промпты)\n  [2] Установить только русские Clean-Room промпты и конфиг OpenCode (DeepSeek + Gemini 4)\n  [3] Показать готовые русские промпты для старта\n  [4] Войти в Modelseed через браузер (получить API-ключ и синхронизировать DeepSeek + Gemini 4)\n  [0] Выход',
      'Choose an action:\n  [1] Full setup (official npx rea-agents@latest setup + DeepSeek & Gemini 4 + prompt pack)\n  [2] Install prompt pack & OpenCode config (DeepSeek + Gemini 4) only\n  [3] Print starter Clean-Room prompts\n  [4] Sign in to Modelseed via browser (sync API key + DeepSeek & Gemini 4 models)\n  [0] Exit'
    ));
    const choice = (await rl.question('\n> ')).trim();
    if (choice === '1') {
      const liveModels = effectiveKey ? await fetchLiveModels({ baseUrl: effectiveBaseUrl, apiKey: effectiveKey }) : [];
      const res = runSetupFlow({
        preset: args.preset || 'modelseed',
        baseUrl: effectiveBaseUrl,
        apiKey: effectiveKey,
        model: args.model,
        liveModels,
        client: args.client,
        dryRun: args.dryRun,
      });
      console.log(`\n[OK] ${t(args.lang, 'Русские промпты сохранены', 'Russian prompts saved')}: ${res.prompts.ruPath}`);
      if (res.opencodeResult) {
        console.log(`[OK] OpenCode (DeepSeek + Gemini 4): ${res.opencodeResult.path}`);
      }
      if (res.reaResult && !res.reaResult.ok) {
        console.log(`[!] ${t(args.lang, 'Если возникла ошибка сети/Node, скопируйте вывод и спросите Alice в Modelseed Desktop.', 'If setup failed, ask Alice inside Modelseed Desktop with your diagnostics.')}`);
      }
    } else if (choice === '2') {
      const liveModels = effectiveKey ? await fetchLiveModels({ baseUrl: effectiveBaseUrl, apiKey: effectiveKey }) : [];
      const res = runSetupFlow({
        preset: args.preset || 'modelseed',
        baseUrl: effectiveBaseUrl,
        apiKey: effectiveKey,
        model: args.model,
        liveModels,
        client: 'opencode',
        configureOpenCode: true,
        skipReaInstall: true,
        dryRun: args.dryRun,
      });
      console.log(`\n[OK] ${t(args.lang, 'Промпты сохранены', 'Prompts saved')}: ${res.prompts.ruPath}`);
      console.log(`[OK] OpenCode DeepSeek + Gemini 4 + REA MCP: ${res.opencodeResult?.path}`);
    } else if (choice === '3') {
      console.log('\n' + (args.lang === 'en' ? buildEnglishPromptPack({ baseUrl: effectiveBaseUrl }) : buildRussianPromptPack({ baseUrl: effectiveBaseUrl })));
    } else if (choice === '4') {
      rl.close();
      await runBrowserLogin(args);
      return;
    }
  } finally {
    rl.close();
  }
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  if (args.command === 'help') {
    printHelp(args.lang);
    return;
  }
  if (args.command === 'doctor') {
    const diag = collectDiagnostics();
    if (args.json) {
      console.log(JSON.stringify(diag, null, 2));
    } else {
      printDoctor(diag, args.lang);
    }
    return;
  }
  if (args.command === 'prompts') {
    const url = normalizeBaseUrl(args.baseUrl || 'https://ruapi.modelseed.dev/v1');
    console.log(args.lang === 'en' ? buildEnglishPromptPack({ baseUrl: url }) : buildRussianPromptPack({ baseUrl: url }));
    return;
  }
  if (args.command === 'login') {
    await runBrowserLogin(args);
    return;
  }
  if (args.command === 'mcp') {
    const exitCode = await runOfficialReaMcp();
    process.exit(exitCode);
  }
  if (args.command === 'setup') {
    if (!args.auto && input.isTTY && args.preset === 'modelseed') {
      await runInteractiveMenu(args);
      return;
    }
    const savedAuth = loadAuthProfile();
    const effectiveKey = args.apiKey || savedAuth?.apiKey || '';
    const effectiveBaseUrl = normalizeBaseUrl(args.baseUrl || savedAuth?.baseUrl || 'https://ruapi.modelseed.dev/v1');
    const liveModels = effectiveKey ? await fetchLiveModels({ baseUrl: effectiveBaseUrl, apiKey: effectiveKey }) : [];
    const res = runSetupFlow({
      preset: args.preset || 'modelseed',
      baseUrl: effectiveBaseUrl,
      apiKey: effectiveKey,
      model: args.model,
      liveModels,
      client: args.client,
      dryRun: args.dryRun,
      skipReaInstall: args.skipReaInstall,
    });
    if (args.json) {
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    printDoctor(res.diag, args.lang);
    console.log(`\n[OK] ${t(args.lang, 'Русские промпты сохранены', 'Russian prompts saved')}: ${res.prompts.ruPath}`);
    if (res.opencodeResult) {
      console.log(`[OK] OpenCode config: ${res.opencodeResult.path} (dryRun=${res.opencodeResult.dryRun})`);
    }
    if (res.reaResult) {
      console.log(`[${res.reaResult.ok ? 'OK' : '!'}] Official REA command: ${res.reaResult.command}`);
    }
    return;
  }
  await runInteractiveMenu(args);
}

main().catch((err) => {
  console.error('[rea-deepseek] ERROR:', err?.message || err);
  process.exit(1);
});
