# ZhiHuddy Desktop Shell Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Wrap the already-working `ZhiHuddyService` in an Electron desktop pet: a transparent always-on-top window that hides to the tray, answers when clicked, and animates through the service's pet states.

**Architecture:** Electron main process owns the service and all business logic; the renderer is a dumb view that only renders text and plays CSS animation. Communication is two channels only: `chat:send` (invoke) and `pet:state` (main → renderer). No bundler: three tsconfigs compile main/preload/renderer with `tsc`, and a ten-line script copies HTML/CSS/assets.

**Tech Stack:** TypeScript 5.9, Electron, electron-builder (NSIS), vitest. Existing: `src/core` (frozen), `src/tools/zhihu`, `src/service`.

**Spec:** [../../design-zhi-huddy-v1.md](../../design-zhi-huddy-v1.md)

## Global Constraints

- `src/core/**` must not import anything outside its subtree — the existing `tests/architecture/layering.test.ts` enforces it.
- The renderer holds **no** business logic: no API keys, no tool names, no retry policy. It renders what main sends.
- `contextIsolation: true`, `nodeIntegration: false`; the only surface is the `contextBridge` whitelist in `preload.ts`.
- The API key never reaches the renderer, the transcript, or a log line.
- Every window `BrowserWindow` is created once and hidden, never recreated, so the renderer keeps its state.
- `npm run typecheck` and `npm test` must stay green after every task.
- Manual GUI checks are recorded in the task that introduces the surface, not deferred to the end.

## File Structure

```text
src/desktop/
├── config.ts              # loadConfig(userDataDir, env) → AppConfig; no Electron import (unit-testable)
├── ipc-contract.ts        # channel names + request/response types shared by main and preload
├── chat-handler.ts        # createChatHandler(): text → ChatOutcome; no Electron import (unit-testable)
├── window.ts              # createPetWindow(): BrowserWindow with the pet flags
├── tray.ts                # createTray(): Tray + menu
├── main.ts                # app lifecycle: wire config → service → ipc → window → tray
├── preload.ts             # contextBridge whitelist
└── renderer/
    ├── state.ts           # reduceUiState(): pure UI state machine (unit-testable)
    ├── pet.ts             # DOM wiring: input, bubble, class switching
    ├── index.html
    ├── pet.css
    └── assets/pet-placeholder.svg
```

Only `config.ts`, `chat-handler.ts` and `renderer/state.ts` are unit-tested. `window.ts`, `tray.ts`, `main.ts`, `preload.ts` and the DOM wiring are verified by launching the app against the checklist in Task 8 — pretending to unit-test Electron windows produces tests that assert mocks.

## Review Focus

- Cancellation: pressing Stop mid-run must leave the pet in `idle`, never `error` (the service already returns `finishReason: 'cancelled'`).
- Double submit: the service returns `finishReason: 'busy'`; the renderer must show it as "还在忙", not as a failure.
- The window must never steal focus while the user is typing in another app.
- A missing `config.json` must produce a readable bubble, not a silent tray icon.

---

### Task 1: Launch a transparent pet window

**Files:**
- Modify: `package.json` (main field, scripts, devDependencies)
- Create: `tsconfig.desktop.json`, `src/desktop/main.ts`, `src/desktop/window.ts`

- [ ] Install Electron and the packager: `npm i -D electron electron-builder`
- [ ] Verify the binary runs: `npx electron --version`
- [ ] Create `tsconfig.desktop.json` extending `./tsconfig.json` with `"include": ["src/desktop/**/*.ts", "src/**/*.ts"]` and `"outDir": "dist"`
- [ ] Write `createPetWindow(): BrowserWindow` in `window.ts` with exactly these flags:
      `width: 320, height: 420, transparent: true, frame: false, resizable: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false`,
      and `webPreferences: { contextIsolation: true, nodeIntegration: false, preload: <dist>/desktop/preload.js }`
- [ ] Write `main.ts`: `app.disableHardwareAcceleration()`, single-instance lock, create the window on `whenReady`, load a placeholder `data:text/html` body
- [ ] Add scripts: `"build:desktop": "tsc -p tsconfig.desktop.json"`, `"dev:desktop": "npm run build:desktop && electron ."`
- [ ] Set `"main": "dist/desktop/main.js"`
- [ ] Run `npm run dev:desktop` and confirm: a 320×420 transparent always-on-top rectangle appears, has no taskbar entry, and the desktop behind it is visible through the transparent area
- [ ] Commit: `feat(desktop): launch a transparent always-on-top pet window`

**Acceptance:** window appears, is transparent, is always-on-top, is absent from the taskbar, and does not appear in Alt+Tab.

---

### Task 2: Load configuration

**Files:**
- Create: `src/desktop/config.ts`, `tests/desktop/config.test.ts`

- [ ] Write the failing test: `loadConfig(dir)` returns the file contents when `<dir>/config.json` exists
- [ ] Run it, confirm it fails because the module does not exist
- [ ] Write the failing test: `DEEPSEEK_API_KEY` in the env overrides `config.json`
- [ ] Write the failing test: neither present → throws `MissingApiKeyError` whose message names `config.json` and the env var
- [ ] Write the failing test: malformed JSON → throws with the file path, not a raw `SyntaxError`
- [ ] Implement `loadConfig(userDataDir: string, env: NodeJS.ProcessEnv = process.env): AppConfig`
      where `AppConfig = { apiKey: string; baseUrl?: string; model?: string; maxSteps?: number; zhihuCliHome?: string }`
- [ ] Run the tests, confirm green
- [ ] Commit: `feat(desktop): load app config from userData with env override`

**Acceptance:** `npm test` green; no Electron import in `config.ts`.

---

### Task 3: Chat handler and IPC contract

**Files:**
- Create: `src/desktop/ipc-contract.ts`, `src/desktop/chat-handler.ts`, `tests/desktop/chat-handler.test.ts`

- [ ] Write `ipc-contract.ts`: `CHANNELS = { chatSend: 'chat:send', petState: 'pet:state' }`, `ChatOutcome`, `PetState` re-exported from the service
- [ ] Write the failing test: blank input → `{ ok: false, message }` and the service is never called
- [ ] Write the failing test: service resolves → `{ ok: true, reply, steps, finishReason }` and states are forwarded in order
- [ ] Write the failing test: service throws → `{ ok: false, message }`, never rejects (an unhandled rejection in an ipcMain handler crashes the main process)
- [ ] Write the failing test: `finishReason: 'busy'` → `ok: true` with a message the UI can show
- [ ] Implement `createChatHandler(deps: { service: ChatService; emit(state: PetState): void }): (text: string) => Promise<ChatOutcome>`
- [ ] Run the tests, confirm green
- [ ] Commit: `feat(desktop): add chat handler with never-rejecting outcome`

**Acceptance:** handler never rejects; every service `finishReason` maps to a defined outcome.

---

### Task 4: Renderer UI state machine

**Files:**
- Create: `src/desktop/renderer/state.ts`, `tests/desktop/ui-state.test.ts`

- [ ] Write the failing test: `idle` + `submit` → `thinking`
- [ ] Write the failing test: `thinking` + `state:'tool'` → `tool`
- [ ] Write the failing test: any state + `state:'idle'` → `idle`
- [ ] Write the failing test: `idle` + `failure` → `error`, and `error` + `submit` → `thinking` (the pet must be recoverable)
- [ ] Write the failing test: `thinking` + `submit` is ignored (no double submit at the UI layer either)
- [ ] Implement `reduceUiState(current: UiMode, event: UiEvent): UiMode` where
      `UiEvent = { type:'submit' } | { type:'state'; state: PetState } | { type:'failure'; message: string }`
- [ ] Run the tests, confirm green
- [ ] Commit: `feat(desktop): add pure UI state machine for the pet`

**Acceptance:** state machine is a pure function with no DOM access; every illegal transition returns the current state.

---

### Task 5: Renderer surface — input, bubble, placeholder pet

**Files:**
- Create: `src/desktop/renderer/index.html`, `src/desktop/renderer/pet.css`, `src/desktop/renderer/pet.ts`, `src/desktop/renderer/assets/pet-placeholder.svg`, `src/desktop/preload.ts`
- Create: `scripts/copy-renderer-assets.mjs`

- [ ] Write `preload.ts` exposing exactly `window.zhiHuddy = { send(text), onState(cb), onOutcome(cb) }` via `contextBridge`; nothing else
- [ ] Write `index.html`: a `<div id="pet">` holding the SVG, a hidden `<form id="ask">` with one `<input>`, and a hidden `<div id="bubble">`
- [ ] Write `pet.css`: transparent body, `-webkit-app-region: drag` on `#pet`, `no-drag` on the form, one CSS animation per state class (`state-idle`, `state-thinking`, `state-tool`, `state-speaking`, `state-error`)
- [ ] Write `pet.ts`: subscribe to `onState`, drive `reduceUiState`, switch the class; on click reveal the form; on submit call `send()` and render the bubble
- [ ] Write `scripts/copy-renderer-assets.mjs` copying `index.html`, `pet.css`, `assets/` into `dist/desktop/renderer/`; add it to `build:desktop`
- [ ] Launch and confirm: click the pet → input appears → typing works → Esc hides the input
- [ ] Commit: `feat(desktop): render the pet surface with input and bubble`

**Acceptance:** clicking the pet opens the input; submitting with no API key shows a readable bubble instead of crashing.

---

### Task 6: Tray, click-through and hide-to-tray

**Files:**
- Create: `src/desktop/tray.ts`; modify `window.ts`, `main.ts`

- [ ] Add `createTray(window)` with menu items: 显示/隐藏, 开机自启 (toggle, `app.setLoginItemSettings`), 打开数据目录 (`shell.openPath(app.getPath('userData'))`), 退出
- [ ] Intercept `window.on('close')` → `event.preventDefault(); window.hide()`
- [ ] On `blur` with an empty input: `window.setIgnoreMouseEvents(true, { forward: true })`; on `mousemove` over the pet bounding box: `setIgnoreMouseEvents(false)`
- [ ] Launch and confirm: the tray icon appears, hiding works, the app does not quit on window close, and clicking through empty areas reaches the desktop
- [ ] Commit: `feat(desktop): add tray, hide-to-tray and click-through`

**Acceptance:** the app survives closing the window; empty regions are click-through; the pet itself stays clickable.

---

### Task 7: Packaging

**Files:**
- Modify: `package.json` (`build` block), create `build/icon.ico` placeholder note

- [ ] Add an electron-builder config: `appId: com.zhihuddy.app`, `productName: ZhiHuddy`, `win.target: nsis`, `files: ["dist/**/*", "package.json"]`, `nsis.oneClick: false`
- [ ] Exclude unused locales (`electronLanguages: ["zh-CN", "en-US"]`)
- [ ] Run `npx electron-builder --dir` and confirm the unpacked app launches from `release/win-unpacked/`
- [ ] Record the installer size in this plan as a comment
- [ ] Commit: `build(desktop): add electron-builder packaging`

**Acceptance:** the unpacked build launches and answers one question end to end.

---

### Task 8: Manual acceptance pass

**Files:** modify `docs/design-zhi-huddy-v1.md` (record what shipped)

- [ ] Put a real key in `<userData>/config.json`, launch, and run this checklist:
      1. 点角色 → 输入框出现 → 问「最近知乎在讨论什么 AI 话题」→ 状态走 thinking → tool → speaking → idle
      2. 回答里带原文链接
      3. 立刻再问一次 → 走完整个流程（会话记忆生效，能引用上一轮）
      4. 输入过程中点 Stop（若有）或快速连按两次 Enter → 不出现 error 态
      5. 关窗口 → 托盘还在 → 从托盘恢复 → 历史还在
      6. 删掉 config.json 重启 → 气泡给出可读提示，不白屏
      7. 任务管理器看常驻内存，记录实际值
- [ ] Write the measured memory number and any deviation into the design doc's 轻量化措施 table
- [ ] Commit: `docs: record desktop shell acceptance results`

**Acceptance:** all seven checks pass or are recorded as known gaps with a reason.

---

## Out of Scope (deliberately deferred)

- 流式输出 (needs an `LlmProvider.stream` change in the frozen core)
- 历史截断 (long conversations will eventually hit the context limit)
- 设置界面 (edit `config.json` by hand)
- 真实角色美术 (placeholder SVG until art exists)
- 自动更新、代码签名
---

## 实施记录：Task 1 的环境发现（2026-12-04）

**ELECTRON_RUN_AS_NODE=1 会伪装成「Electron 启动失败」。** 本机 DSH 会话强制设置了该变量，此时
electron.exe 以纯 Node 模式运行：

- process.versions.electron 仍然存在（45.6.1），看起来像在 Electron 里
- 但 require('electron') 返回的是 npm 包导出的**二进制路径字符串**
- 于是 import { app } from 'electron' 报 does not provide an export named 'BrowserWindow'
- require('electron').app 是 undefined

**排查顺序**：确认 process.versions.electron → 打印 typeof require('electron') → 检查 ELECTRON_RUN_AS_NODE。

**最终配置**：桌面入口编译为 CommonJS（tsconfig.desktop.json + dist-cjs/package.json 标记），
这是 Electron + TS 最不容易出错的组合，也彻底绕开 ESM/CJS 互操作歧义。

**未能在本会话验证的**：窗口是否真的出现。清掉 ELECTRON_RUN_AS_NODE 后 electron.exe 在本会话静默退出
（无窗口站访问权限），GUI 验证必须由人在正常终端执行 npm run desktop。
