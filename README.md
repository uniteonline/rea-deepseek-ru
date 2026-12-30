# rea-deepseek-ru — REA × DeepSeek на русском (Modelseed)

[![MIT License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
[![Zero Dependencies](https://img.shields.io/badge/dependencies-0-brightgreen.svg)](package.json)

**Прозрачный русскоязычный лаунчер, диагностика окружения и набор Clean-Room промптов для официального [`morluto/rea`](https://github.com/morluto/rea) (`npm: rea-agents`) в связке с DeepSeek V4.**

> 🔒 **Безопасность цепочки поставок (Supply-Chain Transparency):** этот пакет **не форкает и не модифицирует** бинарники или код REA. Он всегда вызывает официальный npm-пакет `rea-agents@latest` напрямую.

---

## Зачем REA × DeepSeek?

1. **Без ложных отказов (Refusal-Free Clean-Room):** закрытые модели (Claude / GPT) часто отказываются анализировать бинарники, Electron-пакеты или протоколы даже в законных сценариях аудита и Clean-Room реимплементации, а при активной работе через REA могут блокировать подписку. **DeepSeek-V4.1-Flash-1214** и **deepseek-v4-pro** стабильно разбирают доказательства REA и формируют чистую спецификацию `SPEC.md`.
2. **В 10–20× дешевле на 200+ MCP-инструментах:** REA подключает обширный каталог инструментов, что сильно увеличивает системный контекст. Связка `DeepSeek-V4.1-Flash-1214` + **Modelseed Prompt Cache (95%+ hit rate)** радикально снижает стоимость длинных сессий.
3. **Готово для России и Windows без VPN:**
   - Автоматическая проверка строгого требования `rea-agents` по Node.js (`^22.23.4 || ^24.22.1 || >=26.12.1`) + подхват встроенного Node `22.24.0` из **Modelseed Desktop**;
   - Автонастройка OpenCode / Claude Code / Codex / Cursor / DeepSeek Harness (`dsh`) на `https://ruapi.modelseed.dev/v1` (СБП, 0% Bybit Pay, USDT);
   - Русские Clean-Room промпты, нацеленные на доказательный анализ с разделом `Unknowns` и экономный расход токенов.

---

## Быстрый старт

### Вариант 1: В 1 клик через Modelseed Desktop (рекомендуется для Windows)
1. Установите [Modelseed Desktop](https://modelseed.dev/downloads/) (включает портативный Node.js `v22.24.0`).
2. Откройте вкладку **Plugins** → установите **REA × DeepSeek** → нажмите **Запустить**.
3. Нужна помощь с Ghidra, OpenCode или ошибкой Node? Спросите встроенного помощника **Alice** — она автоматически видит диагностику вашего окружения и проведёт по шагам.

### Вариант 2: Из терминала (Node `>=22.23.4` или `>=24.22.1`)
```bash
git clone https://github.com/uniteonline/rea-deepseek-ru.git
cd rea-deepseek-ru

# 1. Проверить окружение (Node, npx, Ghidra/JDK, найденные ИИ-клиенты и статус REA MCP)
node bin/rea-deepseek.mjs doctor

# 2. Настроить OpenCode + русские промпты + запустить официальный npx rea-agents@latest setup
MODELSEED_API_KEY="sk-..." node bin/rea-deepseek.mjs setup --preset modelseed --base-url https://ruapi.modelseed.dev/v1

# 3. Вывести русские Clean-Room промпты
node bin/rea-deepseek.mjs prompts --lang ru
```

---

## Юридическая и этическая рамка (Clean-Room)

Используйте REA исключительно для законного анализа собственных сборок, открытого ПО, совместимости протоколов, аудита безопасности и обучения архитектуре по методологии **Clean-Room** (сначала независимая спецификация `SPEC.md`, затем чистая реализация без копирования проприетарного кода).

---

## English Summary

`rea-deepseek-ru` is a zero-dependency MIT Russian/English companion CLI and Modelseed Desktop plugin for official [`morluto/rea`](https://github.com/morluto/rea) (`rea-agents`):
- Audits local `Node.js` semver compatibility (`^22.23.4 || ^24.22.1 || >=26.12.1`), `npx`, `Ghidra`/`JDK`, and MCP agent configs (`opencode`, `claude_code`, `codex`, `dsh`, `cursor`, `antigravity`, `zed`).
- Wires OpenCode + DeepSeek V4 (`DeepSeek-V4.1-Flash-1214` / `deepseek-v4-pro`) and launches unmodified official `npx rea-agents@latest setup`.
- Ships evidence-first Clean-Room Russian & English prompt packs tuned for high Prompt Cache hit rates.

Docs & Guide: https://modelseed.dev/rea-deepseek/ · https://en.modelseed.dev/rea-deepseek/
