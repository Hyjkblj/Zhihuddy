# 位置感知 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 让桌宠知道自己在哪块屏、哪个方位、与当前活动窗口的位置关系，并在重启后回到原位。

**Architecture:** 主进程用 Electron `screen` + 一个新的 koffi `GetWindowRect` 绑定算出精灵矩形与活动窗口矩形，交给纯函数 `describePlacement` 产出中文方位词；通过 `ZhiHuddyServiceOptions.positionProvider` 以 getter section 注入系统提示（不落盘）。位置存 `state.json` 的窗口左下角。

**Tech Stack:** TypeScript、Electron（`screen` / `BrowserWindow`）、koffi、vitest。

**Spec:** `docs/superpowers/specs/2026-12-06-placement-design.md`

## Global Constraints

- **不改 `src/core` 任何文件。** `tests/architecture/layering.test.ts` 会失败。
- **不引用行号**，只引用符号名——工作区有并行改动。
- **不给模型像素坐标**，只给方位词与档位词（贴边 / 靠近 / 较远）。
- **措辞里不许出现"遮挡"**——宠物 `alwaysOnTop: true`，不存在被遮挡。
- **所有新增读取路径必须吞掉异常**：`build()` 读 `section.content` 没有 try/catch，一次屏幕读取失败会打崩整轮对话。
- **Electron `Display` 没有 `isPrimary`**，用 `screen.getPrimaryDisplay().id === display.id`。
- 测试：`npm test`（= `vitest run`）；单文件 `npx vitest run tests/desktop/placement.test.ts`。
- **提交只 stage 本任务的文件。** 工作区有与本计划无关的未提交改动（`src/desktop/renderer/*`、`dist-cjs/*`、`.measure.cjs`），不要 `git add -A`。

## Review Focus

规格没有逐条测试、但真实使用中最容易出问题的输入：

1. **前台窗口就是宠物自己**（用户点宠物打字时）→ 档 1 必须不输出，否则每次对话都说"当前窗口是你自己"。
2. **窗口被缩放**（0.6 / 1 / 2）→ 精灵中心随缩放变化，不写死 (160, 240)。
3. **副屏**（坐标为负）→ 方位词仍然正确。
4. **拔掉显示器后重启** → 保存的位置落在所有显示器之外，必须忽略。
5. **缩放后重启** → 宠物不跳位（存的是左下角）。
6. **`positionProvider` 抛错** → 对话照常完成。
7. **`rect` 为 null 或转换失败** → 只有档 0，不抛。
8. **有任务栏**（`workArea.bottom < bounds.bottom`）→ 才说"下方是任务栏"。

每条在拥有该代码的任务里加测试。

---

### Task 1: `placement.ts` 纯函数

**Files:**
- Create: `src/desktop/placement.ts`
- Test: `tests/desktop/placement.test.ts`

**Interfaces:**
- Consumes: 无（不 import electron，不 import `window.ts`——那会把 electron 拉进 vitest）。
- Produces:
  ```ts
  export interface Rect { x: number; y: number; width: number; height: number }
  export interface PlacementDisplay { bounds: Rect; workArea: Rect; isPrimary: boolean; hasTaskbarBelow: boolean }
  /** rect 为 null 表示拿不到矩形（koffi 失败、前台就是宠物自己、转换失败）。 */
  export interface PlacementForeground { title: string; rect: Rect | null }
  export interface PlacementInput { sprite: Rect; display: PlacementDisplay; foreground: PlacementForeground | null }
  /** 精灵矩形（屏幕 DIP）。192 / 84 镜像 pet.css 的 #pet 规则，改 CSS 时同步改这里。 */
  export function spriteRect(windowBounds: Rect, scale: number): Rect
  export function describePlacement(input: PlacementInput): string
  ```
  Task 3/5 依赖 `Rect`、`PlacementDisplay`、`PlacementForeground`、`spriteRect`、`describePlacement`。

- [ ] **Step 1: 写失败测试**

```ts
import { describe, expect, it } from 'vitest'
import { describePlacement, spriteRect } from '../../src/desktop/placement.js'

const display = {
  bounds: { x: 0, y: 0, width: 1920, height: 1080 },
  workArea: { x: 0, y: 0, width: 1920, height: 1032 },
  isPrimary: true,
  hasTaskbarBelow: true,
}

it('places the sprite at the pet position for scale 1', () => {
  expect(spriteRect({ x: 100, y: 200, width: 320, height: 420 }, 1))
    .toEqual({ x: 164, y: 344, width: 192, height: 192 })
})

it('scales the sprite with the window', () => {
  expect(spriteRect({ x: 0, y: 0, width: 640, height: 840 }, 2))
    .toEqual({ x: 128, y: 288, width: 384, height: 384 })
})

it('describes the bottom-right corner with edge wording', () => {
  const text = describePlacement({
    sprite: { x: 1700, y: 820, width: 192, height: 192 },
    display, foreground: null,
  })
  expect(text).toContain('主显示器')
  expect(text).toContain('右下')
  expect(text).toContain('贴右边缘')
  expect(text).toContain('任务栏')
  expect(text).not.toMatch(/\d+\s*px/u)
})

it('never mentions occlusion', () => {
  const text = describePlacement({
    sprite: { x: 500, y: 300, width: 192, height: 192 },
    display,
    foreground: { title: 'x', rect: { x: 480, y: 280, width: 800, height: 600 } },
  })
  expect(text).toContain('重叠')
  expect(text).not.toContain('遮挡')
})

it('reports a side for a window that does not overlap', () => {
  const text = describePlacement({
    sprite: { x: 1700, y: 400, width: 192, height: 192 },
    display,
    foreground: { title: '编辑器', rect: { x: 0, y: 0, width: 1200, height: 900 } },
  })
  expect(text).toContain('左侧')
  expect(text).toContain('编辑器')
})

it('handles a secondary display with negative coordinates', () => {
  const text = describePlacement({
    sprite: { x: -1800, y: 60, width: 192, height: 192 },
    display: { ...display, bounds: { x: -1920, y: 0, width: 1920, height: 1080 },
      workArea: { x: -1920, y: 0, width: 1920, height: 1032 }, isPrimary: false, hasTaskbarBelow: false },
    foreground: null,
  })
  expect(text).toContain('副显示器')
  expect(text).toContain('左上')
  expect(text).not.toContain('任务栏')
})

it('omits the taskbar when workArea equals bounds', () => {
  const text = describePlacement({
    sprite: { x: 900, y: 500, width: 192, height: 192 },
    display: { ...display, hasTaskbarBelow: false }, foreground: null,
  })
  expect(text).not.toContain('任务栏')
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run tests/desktop/placement.test.ts`
Expected: FAIL —— 模块不存在。

- [ ] **Step 3: 实现 `placement.ts`**

- `spriteRect`：`size = 192 * scale`；`x = windowBounds.x + (windowBounds.width - size) / 2`；`y = windowBounds.y + windowBounds.height - (84 + 192) * scale`。
- 方位：精灵中心在 `workArea` 的横向三分位（左/中/右）× 纵向三分位（上/中/下）→ "左上"…"右下"。
- 边距档位：到 `workArea` 四边的距离 `< 40` 贴边、`40–160` 靠近、`> 160` 不提。只输出贴边/靠近的边。
- 档 1：`foreground` 为 null 或 `foreground.rect` 为 null → 不输出；矩形相交 → "和它有重叠"；否则按中心位移较大的一轴说 左/右/上/下。
- 整个函数不抛；`sprite` 或 `display` 字段非有限数时返回 `''`。

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run tests/desktop/placement.test.ts`
Expected: PASS（7 个用例）。

- [ ] **Step 5: 提交**

```bash
git add src/desktop/placement.ts tests/desktop/placement.test.ts
git commit -m "feat(placement): describe where the pet sits on screen"
```

---

### Task 2: `app-state.ts` 状态文件

**Files:**
- Create: `src/desktop/app-state.ts`
- Test: `tests/desktop/app-state.test.ts`

**Interfaces:**
- Consumes: 无。
- Produces:
  ```ts
  export interface AppState { sessionId?: string; pet?: { x: number; bottomY: number } }
  /** 永不抛：缺文件、坏 JSON、字段类型不对都当作没有。 */
  export function readAppState(dir: string): AppState
  /** 永不抛：写失败时返回传入的合并结果，调用方自行记日志。 */
  export function writeAppState(dir: string, patch: Partial<AppState>): AppState
  ```
  Task 5 依赖 `readAppState` / `writeAppState`；记忆计划会往 `AppState` 加 `sessionId`（已预留）。

- [ ] **Step 1: 写失败测试**

用例（每个 `it` 一条）：
- 缺文件 → `{}`。
- 坏 JSON（`'{'`）→ `{}`。
- `pet.x` 是字符串 / `NaN` / `Infinity` → `pet` 字段被丢弃，其余保留。
- `sessionId` 为空串、超过 512 字符、含 `\0` → 被丢弃（与 `JsonlSessionStore` 的校验一致）。
- `writeAppState` 合并：只写 `pet` 不影响已有 `sessionId`，反之亦然。
- `writeAppState` 写出的文件能被 `readAppState` 读回。
- `writeAppState` 目标目录不存在 → 不抛。

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run tests/desktop/app-state.test.ts`
Expected: FAIL。

- [ ] **Step 3: 实现 `app-state.ts`**

同步 `readFileSync` / `writeFileSync` + `JSON.stringify(state, null, 2)` + 换行。读用 try/catch 包整段；写用 try/catch 包整段。

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run tests/desktop/app-state.test.ts`
Expected: PASS。

- [ ] **Step 5: 提交**

```bash
git add src/desktop/app-state.ts tests/desktop/app-state.test.ts
git commit -m "feat(placement): persist pet position in state.json"
```

---

### Task 3: 前台窗口矩形

**Files:**
- Modify: `src/desktop/observer/win32/ffi.ts`（`Win32Api` 加 `getWindowRect`）
- Modify: `src/desktop/observer/win32/foreground.ts`（`getForeground()` 顺带返回 `rect`）
- Modify: `src/desktop/observer/model.ts`（`ForegroundInfo` 加可选 `rect`）

**Interfaces:**
- Consumes: Task 1 的 `Rect`（用作 `ForegroundInfo.rect` 的类型）。
- Produces: `ForegroundInfo.rect?: Rect`（**物理像素**，由 main 侧用 `screen.screenToDipRect` 转换）；`Win32Api.getWindowRect(hwnd: unknown): { left: number; top: number; right: number; bottom: number } | null`。

- [ ] **Step 1: 加类型与绑定**

- `model.ts`：`ForegroundInfo` 增加 `rect?: Rect`，从 `placement.js` 导入 `Rect`。**`hwnd: string` 保持原样不动**（它不能回喂 koffi，矩形必须同一次调用读出）。
- `ffi.ts`：koffi 绑定 `GetWindowRect`；`getWindowRect` 任何失败返回 `null`，不抛。
- `foreground.ts`：在已有 `hwnd` 上调 `getWindowRect`，非 null 时填 `rect`（`x=left, y=top, width=right-left, height=bottom-top`）。整个 `getForeground()` 保持"永不抛"。

- [ ] **Step 2: 跑全量测试 + typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS。`tests/desktop/describe.test.ts` 与 `tests/desktop/observer-watcher.test.ts` 构造的 `ForegroundInfo` 不带 `rect`，因字段可选而不受影响。

- [ ] **Step 3: 真机验证（无法单测——koffi 与 Win32）**

Run: `npm run desktop`，在 `%APPDATA%/ZhiHuddy/startup.log` 确认无 `getWindowRect` 相关报错；点托盘「看我在干嘛」确认功能未退化。
Expected: 启动日志正常，观察功能可用。

- [ ] **Step 4: 提交**

```bash
git add src/desktop/observer/win32/ffi.ts src/desktop/observer/win32/foreground.ts src/desktop/observer/model.ts
git commit -m "feat(observer): read the foreground window rectangle"
```

---

### Task 4: service 注入位置分段

**Files:**
- Modify: `src/service/zhi-huddy-service.ts`（`ZhiHuddyServiceOptions` 加 `positionProvider`；构造时挂 getter section）
- Test: `tests/service/zhi-huddy-service.test.ts`（新增两个用例）

**Interfaces:**
- Consumes: `SystemPromptBuilder.add()`（`build()` 调用时才读 `section.content`，所以 getter 每次求值）。
- Produces: `ZhiHuddyServiceOptions.positionProvider?: () => string`。

- [ ] **Step 1: 写失败测试**

在 `tests/service/zhi-huddy-service.test.ts` 加：

```ts
it('puts the current placement into the system prompt', async () => {
  // fake provider 记录 request.messages[0]（role === 'system'）的 content
  // positionProvider: () => '你在主显示器上，位于右下角。'
  // 断言 system content 包含该句
})

it('survives a position provider that throws', async () => {
  // positionProvider: () => { throw new Error('screen read failed') }
  // 断言 chat() 正常 resolve，finishReason === 'completed'，且 system content 不含 'placement'
})
```

- [ ] **Step 2: 跑测试确认失败**

Run: `npx vitest run tests/service/zhi-huddy-service.test.ts`
Expected: FAIL（`positionProvider` 不在 options 类型里 / system 里没有该句）。

- [ ] **Step 3: 实现**

在构造函数里、`identity` 之前挂一个 section：`id: 'placement'`、`priority: 6`、`content` 为 getter，getter 内部 `try { return options.positionProvider?.() ?? '' } catch { return '' }`。加注释说明为什么用 getter（`build()` 调用时才求值；`add()` 之后不能改）。

- [ ] **Step 4: 跑测试确认通过**

Run: `npx vitest run tests/service/zhi-huddy-service.test.ts`
Expected: PASS（含原有 5 个用例）。

- [ ] **Step 5: 提交**

```bash
git add src/service/zhi-huddy-service.ts tests/service/zhi-huddy-service.test.ts
git commit -m "feat(service): inject pet placement into the system prompt"
```

---

### Task 5: main.ts 接线与持久化

**Files:**
- Modify: `src/desktop/main.ts`

**Interfaces:**
- Consumes: Task 1 `spriteRect` / `describePlacement` / `Rect`；Task 2 `readAppState` / `writeAppState`；Task 3 `ForegroundInfo.rect`；Task 4 `positionProvider`。
- Produces: 无（终端接线）。

- [ ] **Step 1: 位置 provider**

在 `ZhiHuddyService` 构造处传 `positionProvider`：

- 精灵矩形 = `spriteRect(window.getBounds(), window.getSize()[0] / BASE_WIDTH)`。
- 显示器 = `screen.getDisplayMatching(sprite)`；`isPrimary = screen.getPrimaryDisplay().id === display.id`；`hasTaskbarBelow = display.workArea.y + display.workArea.height < display.bounds.y + display.bounds.height`。
- 前台 = `getForeground()`；`info` 为 null 或 `info.pid === process.pid`（前台就是宠物自己）→ 整个 `foreground` 传 `null`；否则 `foreground = { title: info.title, rect: info.rect === undefined ? null : screen.screenToDipRect(null, info.rect) }`（转换包 try/catch，失败给 `null`）。
- 整个 provider 用 try/catch 包住，返回 `''`。

- [ ] **Step 2: 恢复位置**

在 `applyScale` 之后：`const saved = readAppState(userData).pet`；若存在且 `(saved.x, saved.bottomY)` 落在 `screen.getAllDisplays()` 任一 `bounds` 内，则 `window.setPosition(saved.x, saved.bottomY - window.getSize()[1])`；否则忽略并记日志。

- [ ] **Step 3: 保存位置**

- `CHANNELS.dragEnd` 处理里保存。
- `CHANNELS.scaleSet` 且 `persist === true` 时保存（`applyScale` 之后）。
- `app.on('before-quit')` 里保存。
- 保存内容：`{ pet: { x: window.getPosition()[0], bottomY: window.getPosition()[1] + window.getSize()[1] } }`，用 `writeAppState` 合并，失败记日志。

- [ ] **Step 4: 跑全量测试 + typecheck**

Run: `npm test && npm run typecheck`
Expected: PASS。

- [ ] **Step 5: 真机验证**

Run: `npm run desktop`
逐条确认（对应 Review Focus）：
1. 拖到右下角 → 问"你在哪" → 回答提到右下 / 贴边 / 任务栏。
2. 拖动缩放手柄到 2 倍 → 再问 → 方位不变（几何跟上了缩放）。
3. 点宠物打字时问 → **不出现**"当前窗口是你自己"。
4. 拖到副屏 → 回答提到副显示器。
5. 退出 → 重启 → 宠物回到原位；缩放后退出重启 → **不跳位**。
6. 拔掉副屏后重启 → 宠物仍在主屏可见处。

- [ ] **Step 6: 提交**

```bash
git add src/desktop/main.ts
git commit -m "feat(desktop): feed placement to the pet and restore its position"
```
