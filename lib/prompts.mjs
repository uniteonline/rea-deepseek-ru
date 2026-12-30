export const RECOMMENDED_MODELS = Object.freeze({
  fast: 'DeepSeek-V4.1-Flash-1214',
  deep: 'deepseek-v4-pro',
  geminiPro: 'gemini-4-neon',
  geminiBalanced: 'gemini-4-carbon',
  geminiFast: 'gemini-4-hydrogen',
});

export const DEFAULT_MODEL_PRESETS = Object.freeze([
  { id: RECOMMENDED_MODELS.fast, name: 'DeepSeek V4.1 Flash (REA Fast · 95% Cache)' },
  { id: RECOMMENDED_MODELS.deep, name: 'DeepSeek V4 Pro (REA Deep Decompilation)' },
  { id: RECOMMENDED_MODELS.geminiPro, name: 'Gemini 4 Neon (1M+ Context · Bundles & UI)' },
  { id: RECOMMENDED_MODELS.geminiBalanced, name: 'Gemini 4 Carbon (Balanced Architecture)' },
  { id: RECOMMENDED_MODELS.geminiFast, name: 'Gemini 4 Hydrogen (Fast Multimodal)' },
]);

export function buildRussianPromptPack({ baseUrl = 'https://ruapi.modelseed.dev/v1' } = {}) {
  return `# REA × DeepSeek / Gemini 4 — Набор промптов для чистого анализа и реимплементации (RU)

> Прозрачная обёртка над официальным MCP-сервером **morluto/rea** (\`npm: rea-agents\`).
> Оптимизировано под **DeepSeek-V4.1-Flash-1214** (быстрый дешёвый анализ, 95%+ Prompt Cache), **deepseek-v4-pro** (глубокая декомпиляция) и **Gemini 4 Neon / Carbon / Hydrogen** (длинный контекст бандлов и анализ UI-скриншотов) через \`${baseUrl}\`.

## ⚖️ Границы использования
Используйте REA только для законного аудита собственных сборок, открытого ПО, совместимости протоколов и обучения архитектуре по принципу **Clean-Room** (сначала независимая спецификация \`SPEC.md\`, затем чистая реализация). Не используйте для обхода DRM, взлома чужих аккаунтов и нарушения лицензий.

---

## 1. Системное правило для экономии токенов (вставьте в начало сессии)
\`\`\`text
Работай через инструменты REA (MCP) строго по доказательной схеме:
1. Никогда не угадывай архитектуру — каждая гипотеза должна подтверждаться конкретным файлом, символом, вызовом или трассировкой из REA.
2. Запрашивай инструменты REA точечно (сначала структура и точки входа, затем конкретный модуль) — не выгружай целиком огромные файлы, чтобы сохранять высокий Prompt Cache.
3. Всегда разделяй отчёт на 3 блока на русском языке:
   - «Подтверждённые факты (с доказательствами)»
   - «Ограничения и непроверенные зоны (Unknowns)»
   - «Чистая спецификация (SPEC.md) для независимой реализации»
\`\`\`

---

## 2. Анализ Electron / Desktop-приложения (без запуска)
\`\`\`text
Используй REA MCP, чтобы исследовать приложение по пути <ПУТЬ_К_APP>.
1. Определи упаковку (ASAR / Electron / Tauri / .NET / native) и точки входа.
2. Картируй IPC-каналы и основные UI-экраны.
3. Составь на русском языке документ SPEC.md с архитектурой нужной функции (без копирования проприетарного кода) и предложи план чистой реализации на TypeScript.
\`\`\`

---

## 3. Анализ веб-сайта / HAR-трафика и воссоздание API-клиента
\`\`\`text
Используй REA MCP для анализа локальной записи трафика (HAR / capture) в <ПУТЬ_К_HAR>.
1. Составь таблицу всех REST/WebSocket эндпоинтов, заголовков, форматов запросов и ответов.
2. Выдели логику авторизации, пагинации и обработки ошибок.
3. Напиши чистую спецификацию OpenAPI / TypeScript SDK с примерами на русском.
\`\`\`

---

## 4. Анализ CLI-утилиты или нативного бинарника (Ghidra / ELF / PE / Mach-O)
\`\`\`text
Используй REA MCP для статического анализа бинарного файла <ПУТЬ_К_БИНАРНИКУ>.
1. Определи формат, импорты, рантайм (Go / Rust / C++ / Node SEA / PyInstaller) и защитные флаги.
2. Найди точку входа и цепочку обработки ключевой команды.
3. Объясни алгоритм пошагово на русском с указанием адресов/символов и списком Unknowns.
\`\`\`
`;
}

export function buildEnglishPromptPack({ baseUrl = 'https://api.modelseed.dev/v1' } = {}) {
  return `# REA × DeepSeek — Clean-Room Evidence Prompt Pack (EN)

> Transparent launcher & prompt pack for official **morluto/rea** (\`npm: rea-agents\`).
> Tuned for **DeepSeek-V4.1-Flash-1214** (high-throughput, 95%+ prompt cache hit rate) and **deepseek-v4-pro** via \`${baseUrl}\`.

## Evidence-First Session Prefix
\`\`\`text
Use REA MCP tools strictly in evidence-first mode:
1. Never guess behavior — back every claim with concrete file paths, symbols, functions, or capture traces from REA.
2. Keep tool queries scoped (inventory -> entry points -> target subsystem) to preserve Prompt Cache efficiency.
3. Structure every report into three sections:
   - Verified Findings (with evidence)
   - Explicit Limits & Unknowns
   - Clean-Room Specification (SPEC.md) for independent reimplementation
\`\`\`

## Electron / Local App Architecture Spec
\`\`\`text
Inspect <PATH_TO_APP> with REA MCP: identify packaging, entry points, IPC surface, and core data flow.
Produce a clean-room SPEC.md and an independent TypeScript implementation plan.
\`\`\`
`;
}
