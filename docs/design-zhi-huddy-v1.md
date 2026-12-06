# ZhiHuddy 设计（Electron 桌面桌宠）

状态：**待确认**（2026-12-04）
基底：`agent-harness-core`（zhi-huddy-core 0.0.0，`src/core` 已冻结，30 个测试全绿）

## 目标

Windows 桌面桌宠：常驻屏幕一角，点击即可对话；模型在需要时**主动**调用知乎工具检索，回答带原文链接；跨轮记忆。

## 非目标（v1）

- macOS / Linux
- 流式输出、历史压缩、长期记忆抽取
- `answer`（知乎直答）、`http request`、`knowledge upload`、`me *`
- 设置界面、多角色、皮肤系统

## 技术栈

全 TypeScript：Electron 主进程跑 agent，渲染层原生 HTML/CSS/TS（不引框架、不引 bundler）。

| 项 | 选择 | 理由 |
|---|---|---|
| 外壳 | Electron | 透明/置顶/托盘/点击穿透全部内置，且是全 TS 唯一成熟解 |
| 构建 | `tsc` 三份 tsconfig + 一个 10 行资源复制脚本 | UI 只是气泡+输入框+角色图，不需要 bundler |
| 打包 | electron-builder（NSIS） | 标准路径 |
| 测试 | vitest（沿用） | 已有基础设施 |

## 分层

```
src/desktop/main.ts        Electron 主进程：窗口、托盘、IPC
src/desktop/preload.ts     contextBridge 白名单
src/desktop/renderer/      index.html + pet.ts + pet.css + assets/
        ↓ IPC
src/service/               ZhiHuddyService —— 唯一业务入口
        ↓
src/tools/zhihu/           5 个工具 + ZhihuCliGateway
src/core/                  已冻结，不改
```

**约束**：`src/core/**` 不得 import 上层；由一条 vitest 用例扫描 core 的 import 图守护。

**主进程直接 `import` service**，不设 sidecar：Electron 主进程本身就是 Node，多开进程只会更重。

## 窗口行为

```ts
new BrowserWindow({
  width: 320, height: 420,
  transparent: true, frame: false, resizable: false,
  alwaysOnTop: true, skipTaskbar: true, hasShadow: false,
  webPreferences: { preload, contextIsolation: true, nodeIntegration: false },
})
```

| 交互 | 实现 |
|---|---|
| 拖动 | 角色区域 `-webkit-app-region: drag` |
| 空闲点击穿透 | `setIgnoreMouseEvents(true, { forward: true })`，鼠标进入角色包围盒时关闭穿透 |
| 点击角色 | 展开输入框，聚焦；Esc 收起 |
| 回答 | 气泡显示，超长可滚动；显示期间状态为 `speaking` |
| 托盘 | 显示/隐藏、开机自启开关、打开数据目录、退出 |
| 关闭按钮 | 隐藏到托盘，不退出 |

## IPC 契约

```ts
// preload 暴露 window.zhiHuddy
send(text: string): Promise<{ reply: string; steps: number; finishReason: string }>
onState(cb: (state: PetState) => void): void
quit(): void
openDataDir(): void

type PetState = 'idle' | 'thinking' | 'tool' | 'speaking' | 'error'
```

主进程在 `chat:send` 处理期间推送 `pet:state` 驱动角色动画；渲染层只做展示，不含业务判断。

## 服务层

```ts
class ZhiHuddyService {
  constructor(options: { apiKey: string; baseUrl?: string; model?: string; dataDir: string })
  chat(text: string, opts?: { onState?(s: PetState): void; signal?: AbortSignal }): Promise<ChatResult>
}
```

内部装配：`DeepSeekProvider` + `JsonlSessionStore` + `SystemPromptBuilder` + `ToolRegistry`（注册 5 个知乎工具）+ `Agent`。

会话 id 固定 `'desktop'` → 桌宠记得所有聊过的话。托盘「新对话」生成新 UUID（v1 可选）。

## 工具层

### 网关

`ZhihuCliGateway`：`spawn(<ZHIHU_CLI_HOME>/current/zhihu-cli.exe, args, { env })`，参数数组不经 shell，stdout 解析 JSON，统一加 `--timeout 30s`。

**双信封**：实测 `zhihu-cli` 有两种返回结构——本地命令（auth/status）用 `{ok, data, error}`，开放平台命令（hot/search）用 `{Code, Message, Data}`，`Code: 0` 为成功。网关必须同时兼容，否则会把业务错误当成功返回。

**为什么不直连 HTTP**：Access Secret 在系统 keychain，Node 拿不到明文；CLI 是唯一持有凭证的组件。
**为什么 spawn `.exe` 而非 `.cmd`**：避开 cmd.exe 转义，消除注入面。

### 五个工具

| 工具 | CLI | 参数 | 默认 |
|---|---|---|---|
| `zhihu_search` | `search zhihu` | `query` 必填, `count` 1–10 | count=10 |
| `zhihu_search_global` | `search global` | `query` 必填, `count` 1–20, `search_db` all/realtime/static | count=10, db=all |
| `zhihu_hot` | `hot` | `limit` 1–30 | limit=30 |
| `zhihu_question_answers` | `question answers` | `question_url` 必填, `limit` 1–50 | limit=20 |
| `zhihu_question_recommend` | `question recommend` | `query` 可选, `count` 1–20 | count=5 |

不暴露 `offset`/`cursor`：需要更多内容时让模型改 `query`，而不是翻页。

### 返回契约（关键）

```ts
{ ok: true, data: <裁剪后 JSON>, truncated?: true }
{ ok: false, error: { code: string, message: string } }   // 不抛异常
```

**为什么错误不抛异常**：`runAgentLoop` 把任何工具异常统一吞成 `"Tool execution failed"`，模型看不到原因就无法自我修正。

**8 KB 上限**：core 没有结果体积限制，`JSON.stringify` 全量进上下文；超出截断并置 `truncated`，同时提示模型细化 query。

## System prompt

1. **身份** —— 中文助手，简洁、口语化（桌宠语境，不写长篇）
2. **资料策略** —— 涉及时效事实、社区观点、需要出处时先检索再答；不凭记忆断言近期事件
3. **引用规则** —— 附原文链接；区分「知乎上的观点」与「事实」

## 配置

`<userData>/config.json`：`{ apiKey, baseUrl?, model?, maxSteps? }`
环境变量 `DEEPSEEK_API_KEY` 优先于配置文件。
首次启动缺 key：气泡提示「请在 config.json 填入 DEEPSEEK_API_KEY」，不弹设置窗（v1 不做设置 UI）。

会话数据：`<userData>/sessions/*.jsonl`。

## 轻量化措施

| 措施 | 目的 |
|---|---|
| `app.disableHardwareAcceleration()` | 省 30–50 MB，规避部分显卡的透明窗口黑底 |
| 单窗口，不预加载 DevTools，不生成 source map | 省 20–40 MB |
| 打包排除多余 locale（仅 zh-CN/en-US） | 安装包省 20–30 MB |
| 动画走 CSS/Canvas，不用 `<video>`/GIF | 避免媒体管线常驻 |
| `contextIsolation: true` + preload 白名单 | 安全，不引额外框架 |

**预期**：常驻 110–160 MB，安装包 60–80 MB，空闲 CPU < 1%。

## 验证

1. **单测**（vitest，可在 CI 跑）
   - `ZhihuCliGateway`：注入 fake runner，覆盖 JSON 解析、非零退出、超时、非法 JSON
   - 5 个工具：参数校验、默认值、8 KB 截断、错误映射
   - `ZhiHuddyService`：fake provider + fake gateway 跑通「检索→回答→落盘」
   - 分层守护：core 的 import 图不越界
2. **手动 GUI 冒烟**：启动→拖动→点击→提问→看工具状态→气泡出答案→重启后仍记得
3. **真机联网冒烟**：`最近知乎在讨论什么 AI 话题` 应触发 `zhihu_hot`

## 已知缺口（v1 接受）

| 缺口 | 后果 |
|---|---|
| 无历史截断 | 长会话上下文持续增长，最终触顶 |
| 无流式 | 回答要等完整返回才显示 |
| 无 provider 重试 | 网络抖动 = 一次失败 |
| 无设置界面 | 改 key/model 要手改 config.json |
| 单一角色 | 无皮肤/多角色 |

## 风险

- **透明窗口兼容性**：远程桌面、部分核显下可能黑底 → `disableHardwareAcceleration` 缓解
- **点击穿透与拖拽冲突**：`forward: true` 下拖拽事件可能丢失，需实测调整包围盒判定
- **CLI 版本漂移**：当前 0.7.0，技能 min 0.7.0；v1 不做自动升级
- **打包体积**：Electron 地板 ~60 MB，见「轻量化措施」

## 实施顺序

1. `src/tools/zhihu/` + 网关 + 单测 —— 纯逻辑，先证明工具可用
2. `src/service/` + 单测 —— 一个 `chat()` 跑通端到端（node 脚本验证，不碰 UI）
3. Electron 外壳 —— 窗口、托盘、IPC、渲染层
4. 打包 + 开机自启 + 手动冒烟

每步可独立验证；UI 出问题能立刻判断是壳还是内核。

---

## 官方能力接入（2026-12-04 增补）

### 决策：路线 B —— 协议以官方为准，执行由我们托管

官方两个仓库都是 **Agent Skill 包**，假设执行方有 shell 且能读文档。我们的 core 两者都没有。给常驻桌面进程开 shell 等于开放任意代码执行，因此不采用"skill 运行时"路线。

替代方案：**能力与协议以官方仓库为唯一依据，执行层由我们的代码托管**。

### 已接入：zhihu-mediacloud-uploader（MCP）

- 通过官方 `@modelcontextprotocol/sdk` 连接官方 MCP stdio server（`python -m mediacloud_uploader`）
- 工具 **由服务端自报 schema**，本地不复制：`upload_image` / `upload_video` / `upload_object`
- 凭证：**与 zhihu-cli 共用同一个系统 keychain 条目**，无需额外配置
- 服务在首次对话时惰性注册；启动失败不阻塞搜索工具，下次对话重试
- 前置条件：`pip install -e ../zhihu-mediacloud-uploader`（含 oss2 / mutagen / pillow-heif）

**实测发现**：uploader 有两种失败表达——MCP 的 `isError` 标志，以及 payload 里的 `{"success": false, "error_type": ...}` 而 `isError` 为 false。只认前者会把失败当成功返回给模型。两种都已归一化为 `{ok:false, error}`。

### 待接入：ZhihuSync（发布）

- 发布协议：`POST https://openapi.zhihu.com/openapi/publish` + HMAC-SHA256 签名
- 依据文档：`ZhihuSync/zhihu-publish/reference/publish-openapi.md`
- **阻塞**：需要 `ZHIHU_OPENAPI_APP_KEY` / `APP_SECRET`，本机没有；且官方声明定向开放授权，不面向所有账号
- 实施时必须带**确认闸门**：预览 → 用户点「确认发布」→ 才发请求。官方把这一步编排在文档里，我们把它做进 UI，由代码强制而非依赖模型自觉
- 官方限制：每人每天最多发布 50 次

### 依赖变化

项目此前 **零运行时依赖**。接入 MCP 后新增第一个：`@modelcontextprotocol/sdk`。选择官方 SDK 而非手写 JSON-RPC，理由与"以官方为准"一致——MCP 协议仍在演进，自己实现等于制造漂移风险。

### 额度是硬约束（2026-12-04 实测）

调用 `https://developer.zhihu.com/api/v1/quota` 得到的当日额度表：

| API | 名称 | 每日额度 |
|---|---|---:|
| `zhihu_search` | 知乎搜索 | 10 |
| `global_search` | 全网搜索 | 10 |
| `hot_list` | 热榜 | **2** |
| `question_discovery` | 问题发现 | 10 |
| `zhida_openai` | 直答 | 2 |
| `tools` | 小工具 | 2 |
| `knowledge` | 知识库 | 10 |
| `creator` | 创作能力 | 10 |
| `user_data` | 用户数据 | 1000 |

热榜每天只有 2 次。一个"主动检索"的桌宠如果不节流，用户聊几句就会撞额度。

**对策**：`QuotaGuard` 在工具执行前检查、执行后本地递减，缓存 60 秒。

- 额度耗尽时直接返回 `QUOTA_EXHAUSTED` 与人类可读的说明，**不发起请求**
- 读额度失败时放行（不能因为查不到额度就阻塞用户）
- `zhihu_question_answers` 没有对应的额度桶文档，**故意不做守卫**——宁可不拦，也不猜

### 发布能力：当前账号不可用

实测结论（2026-12-04）：

- 用户提供的 `fc0cd1c5…` 是 **Access Secret**，不是 OpenAPI App Secret（配额接口 Bearer 认证返回 200，发布接口两种认证方式均 401）
- 开发者控制台只有「Access Secret 管理」，没有 App Key / App Secret 对
- 结论：`ZhihuSync` 的定向发布授权**未对当前账号开通**

签名算法本身已验证正确（Node 与 Python 两套实现算出同一签名），凭证到位即可直接接入。**发布功能暂缓，等平台开通。**
