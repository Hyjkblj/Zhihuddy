# ZhiHuddy v2 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在已完成的桌宠上增加三条能力：热键检索、有梗（热点关联）、egolite（屏幕观察 + 主动交互），并补上托盘与额度看板。

**Architecture:** 检索与有梗共用一个手势和一张卡片，走 `CardService` 直连 `ZhihuCliGateway`（不经过 agent loop，输出确定）。egolite 是一个**可插拔可选模块**，有自己的模型配置，截图只在内存、产出文字描述注入主对话。内核 `src/core` 一行不改。

**Tech Stack:** TypeScript 5.9、Electron 33、vitest、`@modelcontextprotocol/sdk`。已有：`src/core`（冻结）、`src/tools/`、`src/service/`、`src/desktop/`。

**Spec:** [../../DESIGN.md](../../DESIGN.md)

## Global Constraints

- `src/core/**` 不得 import 子树外的任何东西；由 `tests/architecture/layering.test.ts` 强制。
- 渲染层不含业务逻辑：无 API Key、无工具名、无重试策略。
- 每个工具调用前必须经 `QuotaGuard`；`observer` 模块**不调用知乎**，不消耗知乎额度。
- 截图**不落盘、不写进会话历史**，只在内存中存在到本次观察结束。
- `observer.enabled !== true` 时，观察模块的代码不得加载、热键不得注册、窗口不得轮询。
- 每个任务结束时 `npm run typecheck` 与 `npm test` 必须全绿。
- 提交信息用 `feat(desktop):` / `fix(desktop):` 前缀。

## File Structure

```text
src/desktop/
├── hotkeys.ts              # globalShortcut 注册（注入式，可测）
├── selection.ts            # 剪贴板取选中文本（纯函数）
├── cards/
│   ├── types.ts            # CardData / CardSource / HotTopic
│   └── filter.ts           # 关键词交集筛选热点（纯函数）
├── tray.ts                 # 托盘菜单 + 入口
├── quota/
│   └── view.ts             # QuotaSnapshot[] → 视图行（纯函数）
├── observer/
│   ├── config.ts           # 解析 observer.*（纯函数，返回 null 表示禁用）
│   ├── cadence.ts          # 性格梯度 → 节奏与阈值（纯函数）
│   ├── capture.ts          # desktopCapturer 截屏
│   ├── vision.ts           # 用 observer 自己的 provider 调视觉模型
│   └── watcher.ts          # 轮询循环
└── renderer/
    └── card.ts             # 卡片 UI

src/service/
└── card-service.ts         # ask(text) → CardData

tests/desktop/
├── selection.test.ts
├── hotkeys.test.ts
├── card-service.test.ts
├── hot-filter.test.ts
├── quota-view.test.ts
├── observer-config.test.ts
└── observer-cadence.test.ts
```

**说明**：`capture.ts` / `vision.ts` / `watcher.ts` / `tray.ts` / `card.ts` 不做单测——它们依赖 Electron 运行时与真实屏幕，给它们写单测测的是 mock。靠 Task 里的手工验收清单。

---

### Task 1: 读取选中的文本

**Files:**
- Create: `src/desktop/selection.ts`
- Test: `tests/desktop/selection.test.ts`

- [ ] 写失败测试：`readSelection(() => '  hello  ')` 返回 `'hello'`
- [ ] 写失败测试：`readSelection(() => '   ')` 返回 `null`
- [ ] 写失败测试：超过 2000 字符时截断到 2000 并保留原文前段
- [ ] 写失败测试：读剪贴板抛异常时返回 `null`，不抛出
- [ ] 跑测试确认全红
- [ ] 实现 `export function readSelection(read: () => string): string | null`
- [ ] 跑测试确认全绿
- [ ] 提交：`feat(desktop): add clipboard selection reader`

**Acceptance:** 四个边界全被测试锁住；剪贴板故障不会让调用方崩溃。

---

### Task 2: 热键注册

**Files:**
- Create: `src/desktop/hotkeys.ts`
- Test: `tests/desktop/hotkeys.test.ts`

接口（注入注册函数，便于测试）：
```ts
export type HotkeyAction = 'search-selection' | 'observe-now' | 'toggle-pet'

export interface HotkeySpec {
  accelerator: string
  action: HotkeyAction
}

export const DEFAULT_HOTKEYS: readonly HotkeySpec[]

export interface RegistrationReport {
  registered: HotkeyAction[]
  failed: { accelerator: string; action: HotkeyAction }[]
}

export function registerHotkeys(
  register: (accelerator: string) => boolean,
  handlers: Record<HotkeyAction, () => void>,
): RegistrationReport
```

默认值：`Ctrl+Alt+Q` → `search-selection`；`Ctrl+Alt+E` → `observe-now`；`Ctrl+Alt+Z` → `toggle-pet`。

- [ ] 写失败测试：三个都注册成功时 `failed` 为空
- [ ] 写失败测试：某个 accelerator 返回 false 时进入 `failed`，其余仍注册
- [ ] 写失败测试：注册成功的动作被调用时，对应 handler 被调用一次
- [ ] 写失败测试：`DEFAULT_HOTKEYS` 恰好三项且 accelerator 不重复
- [ ] 跑测试确认全红
- [ ] 实现
- [ ] 跑测试确认全绿
- [ ] 提交：`feat(desktop): add injectable hotkey registry`

**Acceptance:** 部分失败不影响其余热键；失败项可上报给托盘。

---

### Task 3: CardService —— 检索来源

**Files:**
- Create: `src/desktop/cards/types.ts`
- Create: `src/service/card-service.ts`
- Test: `tests/desktop/card-service.test.ts`

类型：
```ts
export interface CardSource {
  title: string
  url: string
  excerpt: string
}

export interface HotTopic {
  title: string
  url: string
}

export interface CardData {
  query: string
  sources: CardSource[]
  hotTopics: HotTopic[]
  hotFetchedAt: number | null
  notice?: string
}
```

服务：
```ts
export interface CardServiceDeps {
  gateway: { call(args: readonly string[], options?: { signal?: AbortSignal }): Promise<ZhihuToolResult> }
  hot: HotTopicCache            // Task 4 提供
  maxSources: number            // 默认 5
}

export class CardService {
  constructor(deps: CardServiceDeps)
  build(query: string, options?: { signal?: AbortSignal }): Promise<CardData>
}
```

- [ ] 写失败测试：query 为空时返回 `{ query:'', sources:[], hotTopics:[], hotFetchedAt:null, notice:'说点什么吧' }`，且**不调用 gateway**
- [ ] 写失败测试：gateway 返回 `{ok:true, data:{Items:[{Title,Url,Summary}]}}` 时映射成三条 `CardSource`（缺失字段用空串）
- [ ] 写失败测试：gateway 返回 `{ok:false, error:{code,message}}` 时不抛异常，`sources` 为空且 `notice` 含该 message
- [ ] 写失败测试：gateway 收到的 argv 是 `['search','zhihu','--query=<q>','--count=5']`
- [ ] 跑测试确认全红
- [ ] 实现（本任务里 `hot` 可以先当作返回空缓存的桩，Task 4 再接真）
- [ ] 跑测试确认全绿
- [ ] 提交：`feat(desktop): add card service for zhihu search sources`

**Acceptance:** 服务直连 gateway，不经 agent loop；任何 gateway 失败都变成 `notice` 而不是异常。

---

### Task 4: 热点缓存与"有梗"筛选

**Files:**
- Create: `src/service/hot-cache.ts`
- Create: `src/desktop/cards/filter.ts`
- Modify: `src/service/card-service.ts`（接上缓存）
- Test: `tests/desktop/hot-filter.test.ts`

缓存接口：
```ts
export interface HotTopicCacheOptions {
  fetchTopics(): Promise<HotTopic[]>
  ttlMs?: number        // 默认 86_400_000（24 小时）
  now?: () => number
}

export class HotTopicCache {
  get(): Promise<{ topics: HotTopic[]; fetchedAt: number; fromCache: boolean }>
  invalidate(): void
}
```

筛选（纯函数）：
```ts
export function filterByQuery(topics: readonly HotTopic[], query: string, limit: number): HotTopic[]
```
规则：把 query 与每个 topic 的 title 都拆成字符二元组（去掉空白与标点），求交集大小，交集大于 0 才保留，按交集降序取前 `limit` 个。

- [ ] 写失败测试：首次 `get()` 调用 `fetchTopics`，`fromCache=false`
- [ ] 写失败测试：TTL 内第二次 `get()` 不再 fetch，`fromCache=true`
- [ ] 写失败测试：超过 TTL 后重新 fetch
- [ ] 写失败测试：`fetchTopics` 抛异常时 `get()` 返回空数组而非抛出
- [ ] 写失败测试：`filterByQuery` 对中文查询命中含相同二元组的热点
- [ ] 写失败测试：`filterByQuery` 对无交集查询返回空数组
- [ ] 写失败测试：`filterByQuery` 结果数不超过 `limit`，且按相关性降序
- [ ] 跑测试确认全红
- [ ] 实现，并把 `CardService` 的 `hot` 接上真实缓存
- [ ] 跑测试确认全绿
- [ ] 提交：`feat(desktop): cache hot topics daily and filter them by query`

**Acceptance:** 一天只真正请求一次热榜；查询无交集时返回空而不是硬凑。

---

### Task 5: 卡片 UI

**Files:**
- Create: `src/desktop/renderer/card.ts`
- Modify: `src/desktop/renderer/index.html`, `pet.css`
- Modify: `src/desktop/ipc-contract.ts`（新增 `cardBuild` 通道）
- Modify: `src/desktop/preload.ts`（暴露 `askCard`）
- Modify: `src/desktop/main.ts`（注册 handler）

- [ ] `ipc-contract.ts` 加 `cardBuild: 'card:build'`，导出 `CardOutcome = { ok: true; card: CardData } | { ok: false; message: string }`
- [ ] `preload.ts` 加 `askCard(): Promise<CardOutcome>`
- [ ] `index.html` 加 `<section id="card" class="hidden">`，内含两个 tab 按钮、来源列表、热点列表
- [ ] `pet.css` 加卡片样式：半透明面板、tab 高亮、列表可滚动、`-webkit-app-region: no-drag`
- [ ] `card.ts`：渲染 `CardData`；两个 tab 切换；无数据时显示 `notice`；点击条目用 `window.open` 前先经主进程 `shell.openExternal`（新增 `openExternal` 到 preload）
- [ ] `main.ts` 注册 `card:build` handler，内部调用 `readSelection(app.clipboard.readText)` → `cardService.build()`
- [ ] 手工验收：复制一段中文 → `Ctrl+Alt+Q` → 卡片出现，检索 tab 有结果；切到有梗 tab 有热点或显示空态
- [ ] 提交：`feat(desktop): add the two-tab card UI`

**Acceptance:** 热键触发卡片；两个 tab 都能显示；空结果有可读提示；外部链接触发系统浏览器。

---

### Task 6: 托盘与额度看板

**Files:**
- Create: `src/desktop/tray.ts`
- Create: `src/desktop/quota/view.ts`
- Test: `tests/desktop/quota-view.test.ts`
- Modify: `src/desktop/main.ts`

视图函数（纯）：
```ts
export interface QuotaRow {
  apiId: string
  used: number
  total: number
  remaining: number
  ratio: number      // 0..1
  exhausted: boolean
}

export function toQuotaRows(snapshot: readonly QuotaSnapshot[]): QuotaRow[]
```
规则：按 `apiId` 升序；`total <= 0` 的项丢弃；`ratio` 夹在 0..1；`exhausted` 为 `remaining <= 0`。

- [ ] 写失败测试：正常数据映射正确，`ratio = remaining/total`
- [ ] 写失败测试：`total = 0` 的项被丢弃
- [ ] 写失败测试：`remaining = 0` 时 `exhausted = true`
- [ ] 写失败测试：输出按 `apiId` 升序
- [ ] 跑测试确认全红 → 实现 → 全绿
- [ ] `tray.ts`：菜单项 显示/隐藏、检索选中内容、额度、观察开关、开机自启、退出；点击「额度」用 `BrowserWindow` 或托盘 balloon 展示 `toQuotaRows` 的结果
- [ ] `main.ts` 装配托盘，并把 Task 2 的 `RegistrationReport.failed` 显示在托盘提示里
- [ ] 手工验收：托盘可见；「额度」能显示真实数字；热键冲突时有提示
- [ ] 提交：`feat(desktop): add tray menu and the quota dashboard`

**Acceptance:** 托盘能打开额度面板并显示真实剩余；热键注册失败不是静默的。

---

### Task 7: 观察模块的配置解析

**Files:**
- Create: `src/desktop/observer/config.ts`
- Modify: `src/desktop/config.ts`（把 `observer` 原样透传，不在主配置里解释）
- Test: `tests/desktop/observer-config.test.ts`

```ts
export type Temperament = 'clingy' | 'normal' | 'reserved' | 'aloof'

export interface ObserverSettings {
  model: string
  apiKey: string
  baseUrl: string
  temperament: Temperament
  intervalMs: number
  minCaptureGapMs: number   // 固定 60_000
}

export interface ObserverFallback {
  apiKey: string
  baseUrl: string
}

export function parseObserverConfig(raw: unknown, fallback: ObserverFallback): ObserverSettings | null
```

规则：`enabled !== true` → null；`model` 非空字符串缺失 → null；`apiKey` 为空则用 `fallback.apiKey`；`baseUrl` 为空则用 `fallback.baseUrl`；`temperament` 非法则回落 `normal`。

- [ ] 写失败测试：`{ enabled:false }` → `null`
- [ ] 写失败测试：`{ enabled:true }` 无 `model` → `null`
- [ ] 写失败测试：`{ enabled:true, model:'m' }` → apiKey/baseUrl 取自 fallback
- [ ] 写失败测试：显式 `apiKey`/`baseUrl` 覆盖 fallback
- [ ] 写失败测试：非法 `temperament` → `'normal'`
- [ ] 写失败测试：`temperament:'aloof'` → `intervalMs` 为 0（不轮询）
- [ ] 跑测试确认全红 → 实现 → 全绿
- [ ] 提交：`feat(desktop): parse the optional observer config`

**Acceptance:** 只要没显式开启就没有任何观察设置；缺 model 时安静禁用。

---

### Task 8: 性格梯度与观察判定

**Files:**
- Create: `src/desktop/observer/cadence.ts`
- Test: `tests/desktop/observer-cadence.test.ts`

```ts
export interface Cadence {
  tickMs: number
  speakThreshold: number   // 0..1，模型置信度需 ≥ 此值才开口
  active: boolean
}

export function cadenceFor(temperament: Temperament, intervalMsOverride?: number): Cadence

export interface ObserveInput {
  currentWindowKey: string    // 进程名 + 标题
  lastWindowKey: string | null
  lastCaptureAt: number
  now: number
  cadence: Cadence
  minCaptureGapMs: number
}

export function shouldObserve(input: ObserveInput): boolean
```

取值：`clingy` → `{ tickMs: 30_000, speakThreshold: 0.3, active: true }`；
`normal` → `{ tickMs: 180_000, speakThreshold: 0.5, active: true }`；
`reserved` → `{ tickMs: 600_000, speakThreshold: 0.75, active: true }`；
`aloof` → `{ tickMs: 0, speakThreshold: 1, active: false }`。

`shouldObserve` 规则：`active` 为 false → false；窗口 key 与上次相同 → false；
距上次截图不足 `minCaptureGapMs` → false；否则 true。

- [ ] 写失败测试：四档的 `tickMs` / `active` 与上表一致
- [ ] 写失败测试：传入 `intervalMsOverride > 0` 时覆盖该档的 `tickMs`，其余不变
- [ ] 写失败测试：`intervalMsOverride` 为 `undefined` 或 `0` 时不覆盖
- [ ] 写失败测试：`aloof` 下 `shouldObserve` 恒为 false
- [ ] 写失败测试：窗口未变化返回 false
- [ ] 写失败测试：窗口变化但距上次截图不足 60 秒返回 false
- [ ] 写失败测试：窗口变化且已过防抖期返回 true
- [ ] 跑测试确认全红 → 实现 → 全绿
- [ ] 提交：`feat(desktop): add the temperament gradient and capture decision`

**Acceptance:** 判定完全由纯函数决定，可单测；Alt+Tab 连击被防抖挡住。

---

### Task 9: 截屏与视觉调用

**Files:**
- Create: `src/desktop/observer/capture.ts`
- Create: `src/desktop/observer/vision.ts`
- Modify: `src/desktop/preload.ts`（截图权限不需要额外 API）

`capture.ts`：用 `desktopCapturer.getSources({ types:['screen'], thumbnailSize })` 取主屏 `thumbnail.toDataURL()`。
`vision.ts`：构造一个**独立的** `LlmProvider`（`DeepSeekProvider({ apiKey: observer.apiKey, baseUrl: observer.baseUrl })`），
发送一条含图片的请求，返回一句中文描述。

**注意**：现有 `LlmProvider` 接口与 `ChatMessage` 只支持文本，所以这里**不走 provider 接口**，
直接 `fetch` OpenAI 兼容的 `/chat/completions`，body 里用 `content: [{type:'text'},{type:'image_url'}]`。
这样内核一行不改。

- [ ] 写 `capture.ts`，失败时返回 `null` 而不是抛出
- [ ] 写 `vision.ts`，返回 `{ ok: true; description: string } | { ok: false; error: string }`
- [ ] `vision.ts` 里断言 `apiKey` 非空、`model` 非空，缺则直接返回错误不发起请求
- [ ] `main.ts` 注册 `Ctrl+Alt+E`：截图 → 视觉 → 把描述塞进气泡显示
- [ ] 手工验收（需真实 API Key）：按 `Ctrl+Alt+E`，气泡出现对当前屏幕的描述
- [ ] 手工验收：把 `observer.model` 改成空，`Ctrl+Alt+E` 给出可读提示而不是崩溃
- [ ] 提交：`feat(observer): capture the screen and describe it with an independent vision model`

**Acceptance:** 视觉失败不崩溃；截图不落盘（可用文件监视确认没新增图片）。

---

### Task 10: 轮询与主动搭话

**Files:**
- Create: `src/desktop/observer/watcher.ts`
- Modify: `src/desktop/main.ts`

`watcher.ts`：`setInterval` 按 `cadence.tickMs` 触发；每次 tick 取前台窗口（`shell` 无此能力，
用 `child_process` 调一次 PowerShell `GetForegroundWindow` 封装，或退化为 `BrowserWindow.getFocusedWindow()`——
**优先用 PowerShell 方案**，桌面宠物自己不是前台时也要能感知）；比较 key；满足 `shouldObserve` 才截屏 + 视觉。

主动搭话：把观察描述与最近对话交给主模型，让它判断「要不要说话」并给出一句话；置信度低于 `speakThreshold` 就不显示。

- [ ] 实现窗口探测（PowerShell 一行，缓存结果，失败返回空 key）
- [ ] 实现 tick：探窗口 → `shouldObserve` → 截屏 → 视觉 → 判定是否开口 → 气泡
- [ ] 托盘「观察」开关控制 watcher 启停；关闭时不轮询
- [ ] 手工验收：切到浏览器 → 触发一次描述；连续 Alt+Tab → 60 秒内只触发一次
- [ ] 手工验收：把档位设为 `aloof` → 完全不主动
- [ ] 提交：`feat(observer): poll the foreground window and speak on a temperament schedule`

**Acceptance:** 档位切换立即生效；关闭后无任何轮询。

---

### Task 11: 打包

**Files:**
- Modify: `package.json`（`build` 块）
- Create: `build/icon.ico`（占位）

- [ ] 加 electron-builder 配置：`appId`、`productName: ZhiHuddy`、`win.target: nsis`、`files: ["dist-cjs/**/*","package.json"]`、`electronLanguages: ["zh-CN","en-US"]`
- [ ] `npx electron-builder --dir` 出未打包目录
- [ ] 从 `release/win-unpacked/` 启动，确认能开窗、能对话、托盘可用
- [ ] 记录安装包体积到本文档末尾
- [ ] 提交：`build(desktop): add electron-builder packaging`

**Acceptance:** 未打包目录能独立启动并完成一次问答。

---

## 未纳入本计划

| 项 | 原因 |
|---|---|
| 流式输出 | 需改内核 `LlmProvider`，v3 评估 |
| 历史压缩 | 长会话触顶问题，v3 |
| 内容发布 | 账号未获 ZhihuSync 授权 |
| 原生模拟 Ctrl+C | 需原生模块，剪贴板方案够用 |
| 真实角色美术 | 素材依赖，占位图形先行 |

## 依赖顺序

```
Task 1 ─┐
Task 2 ─┼─→ Task 5（卡片 UI，需要 1、2、3、4）
Task 3 ─┤
Task 4 ─┘
Task 6（托盘）独立，但 Task 10 需要它的开关
Task 7 ─→ Task 8 ─→ Task 9 ─→ Task 10（观察链路严格串行）
Task 11 最后
```

**1–4 全部可单测，不依赖 API Key，也不碰屏幕。** 建议先做完这四步再开 GUI。