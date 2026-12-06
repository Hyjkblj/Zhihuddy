# 观察模块实施计划（阶段 C → B）

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 用纯 TypeScript 实现屏幕观察：先读前台窗口（koffi，0.008ms），再读 UIA 焦点元素（PowerShell 桥，148ms）。**不截屏、不存图、不调视觉模型。**

**Architecture:** `win32/` 用 koffi 直调 user32.dll；`uia/` 用 PowerShell 桥读 UIA；`cadence.ts` 决定多久看一次；`budget.ts` 限制 UIA 遍历规模。所有纯逻辑可单测，FFI 与桥接需真机验证。

**Tech Stack:** TypeScript 5.9、koffi 3.4.0、Electron 33、vitest。

**Spec:** [../../design-observer.md](../../design-observer.md)

## Global Constraints

- **不截屏**。本模块不产生任何图像，不写任何图片文件。
- `observer.enabled !== true` 时，`win32/` 与 `uia/` 都不得加载。
- koffi 是原生模块，打包时必须 `asarUnpack`。
- `src/core/**` 一行不改。
- 每个任务结束 `npm run typecheck` 与 `npm test` 全绿。
- 借鉴 screenpipe 设计的文件顶部保留归属注释。

## File Structure

```
src/desktop/observer/
├── config.ts            # parseObserverConfig（纯函数）
├── cadence.ts           # 性格梯度 + 是否该观察（纯函数）
├── model.ts             # AccessibilityNode 等类型（借鉴 screenpipe）
├── budget.ts            # 节点/时间预算（借鉴 screenpipe）
├── win32/
│   ├── ffi.ts           # koffi 绑定
│   └── foreground.ts    # getForeground()
├── uia/
│   ├── bridge.ps1       # PowerShell UIA 桥
│   └── tree.ts          # 调桥 + 解析
└── watcher.ts           # 轮询循环

tests/desktop/
├── observer-config.test.ts
├── observer-cadence.test.ts
├── observer-model.test.ts
└── observer-budget.test.ts
```

---

## 阶段 C

### Task C1: 配置解析

**Files:** Create `src/desktop/observer/config.ts`, Test `tests/desktop/observer-config.test.ts`

```ts
export type Temperament = "clingy" | "normal" | "reserved" | "aloof"

export interface ObserverSettings {
  temperament: Temperament
  intervalMs: number
  minCaptureGapMs: number   // 固定 60_000
  excludedProcesses: readonly string[]
}

export interface ObserverFallback { apiKey: string; baseUrl: string }

export function parseObserverConfig(raw: unknown): ObserverSettings | null
```

规则：`enabled !== true` → `null`；`temperament` 非法 → `"normal"`；`intervalMs` 缺省取档位值。
**注意：观察模块不再需要 model/apiKey**——它不调模型，只读本地窗口。

- [ ] 写失败测试：`{ enabled: false }` → `null`
- [ ] 写失败测试：`{}`（无 enabled）→ `null`
- [ ] 写失败测试：`{ enabled: true }` → 非 null，`temperament: "normal"`
- [ ] 写失败测试：`temperament: "bogus"` → 回落 `"normal"`
- [ ] 写失败测试：`excludedProcesses` 缺省为内置清单
- [ ] 跑测试确认全红 → 实现 → 全绿
- [ ] 提交 `feat(observer): parse the optional observer config`

### Task C2: 性格梯度与判定

**Files:** Create `src/desktop/observer/cadence.ts`, Test `tests/desktop/observer-cadence.test.ts`

```ts
export interface Cadence { tickMs: number; speakThreshold: number; active: boolean }
export function cadenceFor(t: Temperament, intervalMsOverride?: number): Cadence

export interface ObserveInput {
  currentWindowKey: string
  lastWindowKey: string | null
  lastCaptureAt: number
  now: number
  cadence: Cadence
  minCaptureGapMs: number
}
export function shouldObserve(input: ObserveInput): boolean
```

取值：clingy `{30_000, 0.3, true}`；normal `{180_000, 0.5, true}`；reserved `{600_000, 0.75, true}`；aloof `{0, 1, false}`。

- [ ] 写失败测试：四档 tickMs/active 与表一致
- [ ] 写失败测试：`intervalMsOverride > 0` 覆盖 tickMs
- [ ] 写失败测试：aloof 下 `shouldObserve` 恒 false
- [ ] 写失败测试：窗口 key 未变 → false
- [ ] 写失败测试：距上次不足 60 秒 → false
- [ ] 写失败测试：窗口变了且过防抖 → true
- [ ] 全红 → 实现 → 全绿
- [ ] 提交 `feat(observer): add the temperament gradient and capture decision`

### Task C3: 类型模型与预算（借鉴 screenpipe）

**Files:** Create `src/desktop/observer/model.ts`, `src/desktop/observer/budget.ts`, Test `tests/desktop/observer-model.test.ts`、`tests/desktop/observer-budget.test.ts`

文件顶部：
```ts
// 设计借鉴自 screenpipe — AI that knows everything you have seen, said, or heard
// https://screenpipe.com
```

```ts
export interface ElementBounds { x: number; y: number; width: number; height: number }
export interface AccessibilityNode {
  controlType: string
  name?: string
  value?: string
  automationId?: string
  bounds?: ElementBounds
  children?: AccessibilityNode[]
}
export interface WindowTreeSnapshot {
  windowTitle: string
  processName: string
  root: AccessibilityNode
  truncated: boolean
  truncationReason?: "nodes" | "deadline" | "depth"
  nodeCount: number
}

export interface BudgetOptions { maxNodes: number; deadlineMs: number; maxDepth: number }
export interface BudgetState { nodes: number; startedAt: number }
export function canVisit(state: BudgetState, depth: number, opts: BudgetOptions, now: number):
  { ok: true } | { ok: false; reason: "nodes" | "deadline" | "depth" }
```

- [ ] 写失败测试：未超任何限制 → `{ ok: true }`
- [ ] 写失败测试：节点数达上限 → `reason: "nodes"`
- [ ] 写失败测试：超时 → `reason: "deadline"`
- [ ] 写失败测试：深度超限 → `reason: "depth"`
- [ ] 写失败测试：多个条件同时超时，优先级 nodes > deadline > depth
- [ ] 全红 → 实现 → 全绿
- [ ] 提交 `feat(observer): add the accessibility model and traversal budget`

### Task C4: koffi 绑定与前台窗口

**Files:** Create `src/desktop/observer/win32/ffi.ts`, `win32/foreground.ts`

```ts
export interface ForegroundInfo {
  hwnd: string
  title: string
  pid: number
  process: string
}
export function getForeground(): ForegroundInfo | null
```

已实测可用的 koffi 签名：
```ts
const user32 = koffi.load("user32.dll")
const GetForegroundWindow = user32.func("void *GetForegroundWindow()")
const GetWindowTextW = user32.func("int GetWindowTextW(void *hWnd, void *lpString, int nMaxCount)")
const GetWindowThreadProcessId = user32.func("uint32 GetWindowThreadProcessId(void *hWnd, _Out_ uint32_t *lpdwProcessId)")
```

- [ ] 实现 `ffi.ts`：延迟加载 user32，导出三个函数
- [ ] 实现 `foreground.ts`：组合三调用，标题用 `buf.toString("utf16le")` 去尾零
- [ ] 进程名：先查进程表缓存，未命中再异步补，失败返回 `"unknown"`
- [ ] 非 Windows 平台直接返回 `null`（`process.platform !== "win32"`）
- [ ] 手工验收：`node -e` 打印当前前台窗口，标题与进程名正确
- [ ] 手工验收：连续调用 1000 次，总耗时 < 100ms
- [ ] 提交 `feat(observer): read the foreground window through koffi`

**Acceptance:** 单次 < 0.1ms；非 Windows 不崩。

### Task C5: 轮询循环

**Files:** Create `src/desktop/observer/watcher.ts`, Modify `src/desktop/main.ts`

```ts
export interface WatcherDeps {
  getForeground(): ForegroundInfo | null
  settings: ObserverSettings
  onActivity(info: ForegroundInfo, cadence: Cadence): void
}
export class ObserverWatcher {
  constructor(deps: WatcherDeps)
  start(): void
  stop(): void
  get running(): boolean
}
```

- [ ] 实现：`setInterval(cadence.tickMs)`，每 tick 取前台窗口
- [ ] 窗口 key = `${process}\u0000${title}`；与上次相同则跳过
- [ ] 进程在 `excludedProcesses` 中则跳过
- [ ] `shouldObserve` 为 true 才回调 `onActivity`
- [ ] `stop()` 后无任何定时器残留
- [ ] `main.ts`：托盘开关控制 start/stop；关闭时 watcher 不创建
- [ ] 手工验收：切窗口触发；连续 Alt+Tab 60 秒内只触发一次
- [ ] 手工验收：设为 aloof 后完全不触发
- [ ] 提交 `feat(observer): poll the foreground window on a temperament schedule`

---

## 阶段 B

### Task B1: PowerShell UIA 桥

**Files:** Create `src/desktop/observer/uia/bridge.ps1`, `uia/tree.ts`

桥的输出契约（stdout 单行 JSON）：
```json
{ "ok": true, "controlType": "Edit", "name": "...", "automationId": "...", "value": "..." }
{ "ok": false, "error": "..." }
```

- [ ] 写 `bridge.ps1`：`AutomationElement::FocusedElement` 取焦点元素四个属性
- [ ] 加超时：`$el.Current.Name` 等调用包 try/catch，整体不超过 500ms
- [ ] 写 `tree.ts`：`spawn("powershell", ["-NoProfile","-ExecutionPolicy","Bypass","-File",bridge])`
- [ ] 解析 stdout，失败或超时返回 `{ ok: false, error }`
- [ ] 手工验收：聚焦记事本输入框，返回 `controlType: "Edit"`
- [ ] 手工验收：聚焦浏览器，返回 `Document` 或 `Pane`
- [ ] 手工验收：桥脚本被删时返回 `{ ok: false }` 而非崩溃
- [ ] 提交 `feat(observer): read the UIA focused element through a PowerShell bridge`

### Task B2: 接入主动搭话

**Files:** Modify `src/desktop/observer/watcher.ts`, `src/desktop/main.ts`

- [ ] watcher 在窗口变化后调用 `tree.ts` 拿焦点元素
- [ ] 把「进程名 + 窗口标题 + 焦点控件」拼成一句上下文
- [ ] 交给主模型判断是否开口，置信度低于 `speakThreshold` 不显示
- [ ] 手工验收：在编辑器里打字 → 宠物给出相关的搭话
- [ ] 手工验收：切到密码管理器 → 完全不触发（隐私排除生效）
- [ ] 提交 `feat(observer): speak on the UIA context when the temperament allows`

### Task B3（可选）: koffi COM 替代 PowerShell

仅在 B1 的 148ms 影响体验时才做。koffi 3.4.0 无 COM 辅助，需手写 vtable 调用。

---

## 依赖顺序

```
C1 → C2 → C5（watcher 需要配置与节奏）
C3 独立（纯类型与算法）
C4 独立（FFI）
C4 + C5 → B1 → B2
```

**C1/C2/C3 可完全单测，不碰系统。** 先做完这三个再动 FFI。

## 打包注意

```json
"build": { "asarUnpack": ["**/node_modules/koffi/**"] }
```

koffi 的 `.node` 二进制必须解包，否则打包后加载失败。