# ZhiHuddy 记忆设计（v2-B）

状态：**待确认**（2026-12-06）
范围：`src/service` + `src/desktop`。**不改 `src/core`**。
依赖：位置规格（v2-A）先行；两者只共享 `state.json` 与 getter section 的写法。

> 本文只引用符号名，不引用行号——工作区在设计期间有并行改动。

---

## 一、意图

桌宠现在只有"整段对话原文落盘"这一层：能跨轮，但会话越久每轮成本越高、最终触顶，没有任何提炼过的关于用户的知识，屏幕观察还会污染用户对话。本设计补上四件事。

## 二、目标 / 非目标

**目标**

1. 长会话不再无限增长，且**任何一条历史要么被发送、要么被摘要，没有第三种状态**。
2. 桌宠记得关于用户的稳定事实。
3. 屏幕观察不再进用户对话历史。
4. 用户能看见、能删掉桌宠记得的东西。

**非目标**

- 跨会话检索（RAG）、记忆加密、导入导出、流式输出。
- 改动 `src/core`。
- 观察者历史长期留存。

## 三、约束

| 约束 | 后果 |
|---|---|
| `src/core` 冻结；`Agent` 只有一个 `SystemPromptBuilder`，`build()` **不带会话参数** | 摘要**不能**走系统提示分段（会跨会话泄漏）。改走 `load()` 返回值的第一条消息——装饰器本就按 sessionId 取数据，天然隔离 |
| `Agent.run` 过滤历史里的 `system` 消息 | 摘要不能以 `system` 角色返回；用 `user` 角色，且**不落盘** |
| `load()` 必须返回配对的消息 | 窗口起点必须落在 `user` 消息上，否则 `tool_calls` 悬空会被 API 拒绝 |
| `build()` 读 `section.content` 无 try/catch | 长期记忆的 getter section **必须吞掉所有异常**返回 `''` |
| `load()` 是 async 但拿不到 `AbortSignal` | 摘要调用自带 `AbortController` + 超时 |
| service 只有一个 provider、一个 model | 摘要与抽取**用主对话同一个模型**（已确认） |
| `jsonl-session-store.ts` 整文件读 + 逐行解析，坏行直接抛 | 观察者文件必须有界，否则粘人档下无界增长且每轮 O(文件) |

## 四、方案选择

| 问题 | 决定 | 被否决的 |
|---|---|---|
| 每会话摘要怎么隔离 | **摘要作为 `load()` 返回的第一条 `user` 消息** | 系统提示 getter（跨会话泄漏）；`AsyncLocalStorage`（隐式上下文，并发难查）；每会话一套 Agent（锁与工具注册要跟着改） |
| 后台调用用哪个模型 | **主模型** | 另配 `memory.model`（配置面变大） |
| 观察者提示带不带长期记忆 | **带** | 不带（搭话不够贴合） |
| 观察者磁盘留多少 | **真截断：只留最近 3 轮** | 不截断（文件无界增长） |
| 压缩在哪触发 | **在 `load()` 里、越过阈值时先压缩再发送** | 轮后压缩（越过阈值的那一轮要发全量）；只截断不摘要（等于放弃记忆） |
| 长期记忆存法 | 单文件字符串数组 + 模型输出完整列表 | 条目级 CRUD / 向量库（30 条以内，模型自己合并最省事） |

## 五、设计

### 5.1 滑窗 + 摘要

**数据**

- JSONL **永不重写**（观察者会话除外，见 5.3）。
- sidecar `<sessions>/<sha256(sessionId)>.summary.json`：`{ coveredCount: number, summary: string, updatedAt: number }`。`coveredCount` = 已被摘要覆盖的 JSONL 前缀条数。解析失败 → 当作 `{ coveredCount: 0, summary: '' }`。

**`load(sessionId)` 的算法**（装饰器 `WindowedSessionStore`）

```
all   = inner.load(sessionId)
side  = readSidecar(sessionId)
c     = clamp(side.coveredCount, 0, all.length)
c     = 向后对齐到 all[c] 是 user 的位置；找不到则 c = all.length
若 c === all.length → 记 windowStart = c，返回 []

tail  = all.slice(c)
s     = c + (tail.slice(-W) 中第一条 user 的下标)；tail 尾部 W 条里没有 user → s = c

若 s − c ≥ B:
    try   新摘要 = summarize(side.summary, all.slice(c, s))
          writeSidecar({ coveredCount: s, summary: 新摘要 })
          c = s; s = c + (all.slice(c).slice(-W) 中第一条 user 的下标)，没有则 s = c
    catch s = c            // 压缩失败：宁可不窗口化，也不隐藏未摘要的消息

out = all.slice(s)
若摘要非空 → out.unshift({ role: 'user', content: '（以下是之前对话的摘要，供你参考，不是用户说的话）\n' + 摘要 })
记 windowStart[sessionId] = s
返回 out
```

**不变量**：对任意一条 JSONL 消息 `i`：`i < coveredCount`（已在摘要里），或 `i ≥ windowStart`（本轮已发送），或 `coveredCount ≤ i < windowStart`（在待摘要堆里——**下一轮 `load()` 会因为 `s − c ≥ B` 而先压缩它，压缩失败则整段发送**）。三者并集恒等于全部历史，**没有"既不发也不摘要"的状态**。

**降级**：摘要调用失败 / 超时 → 本轮 `s = c`（发全量），sidecar 不变，下轮重试。代价是失败期间每轮发全量；这是"不丢信息"的直接成本。

**摘要输入裁剪**：待摘要堆里的 `tool` 消息内容先截断到 2000 字符再送模型（`zhihu_search` 的 JSON 单条可达 8 KB，20 条就是十万级 token）。摘要提示要求：只记事实与结论、≤ 200 字。

### 5.2 长期记忆

- `<userData>/memory.json`：`{ "items": string[] }`，上限 30 条，每条一行稳定事实或偏好。读失败/格式不对 → 空列表。
- **抽取时机**：每轮**用户**会话 `finishReason === 'completed'` 之后。取消、`busy`、`max_steps`、出错都不抽取。**观察者会话不抽取**（屏幕活动不进用户画像）。
- **输入**：现有条目 + 本轮用户文本 + 助手回复。**输出**：替换后的完整 JSON 字符串数组。
- **解析**：`JSON.parse` 后必须是非空字符串数组，否则跳过不改文件；代码侧再兜底：去空、去精确重复、截断到 30。
- **串行化**：service 内一条 promise 链，**读-改-写整体入链**（只串行写序不够，读也必须在链内，否则会丢更新）。
- **不阻塞回复**：fire-and-forget，但挂在链上；service 暴露 `flushMemory(): Promise<void>` 供测试与清空使用。
- **自带超时**：独立 `AbortController`，30 秒。
- **手改生效**：每轮都在链内重读文件，所以用户编辑 `memory.json` 会在下一轮被读到，并作为"现有条目"交给模型；下一次抽取可能覆盖手改内容（模型输出完整列表）。
- **注入**：getter section（id `memory`，priority 5），内容为条目列表；getter 吞掉所有异常返回 `''`。**用户会话与观察者会话都注入。**

### 5.3 观察者独立会话

- 导出常量 `OBSERVER_SESSION = 'observer'`；`main.ts` 的 `maybeSpeak` 传 `sessionId: OBSERVER_SESSION`；`chat-handler.ts` 的 `ChatService.chat` 加可选 `sessionId`。
- 观察者会话的策略：`W` 取 3 轮、**不摘要**（`B = Infinity`）、**不抽取长期记忆**、**带 memory 与 placement 分段**。
- **真截断**：每轮观察结束后，把 `observer.jsonl` 原子重写（写临时文件 + rename）为最近 3 轮——一轮 = 一条 `user` 及其后所有 `assistant`/`tool` 直到下一条 `user`。写失败 → 保留原文件，不抛。
- 结果：屏幕活动文字在磁盘上最多 3 轮，提示里也是这 3 轮；与用户对话互不污染；两者可并行，主动搭话不再被 `busy` 吞掉。

### 5.4 可见 / 可删

托盘新增三项（`TrayItemId` 扩三个 id，**不加分隔符**——`tray-menu.test.ts` 断言默认布局恰好两个分隔符）：

| 菜单项 | 行为 |
|---|---|
| 新对话 | sessionId 换成 `desktop-<yyyyMMddHHmmss>-<4 位随机>`（同秒连点不撞），写 `state.json`。旧会话文件与长期记忆保留。**在途对话继续写旧会话文件，无害** |
| 查看记忆 | `memory.json` 不存在则先写 `{"items":[]}`，再 `shell.openPath` 打开；`openPath` 返回非空错误串则记日志 |
| 清空记忆 | `dialog.showMessageBox` 二次确认，文案写明"会删除全部对话历史与长期记忆" → `await flushMemory()` → 删除 `sessions/` 下全部文件 + `memory.json` → 失效内存缓存（条目、`windowStart`、sidecar）→ sessionId 复位为 `desktop`。**不动 `state.json` 里的位置** |

- **有对话在进行时**（service 维护 `activeRuns` 计数）："清空记忆"拒绝执行并在托盘/气泡提示"还在回答上一个问题，稍等一下"——否则在途 `append` 会把刚删掉的文件重建出来。
- service 新增 `newSession(): string`、`clearMemory(): Promise<boolean>`、`memoryPath(): string`、`flushMemory(): Promise<void>`。

### 5.5 配置

`main.ts` 已有 `rawConfig`（`readConfigFile` 的结果），走 `rawConfig.memory` → 纯函数 `resolveMemoryOptions(raw)` → 传给 service 的 `memory` option。**不扩 `loadConfig`/`AppConfig`**（那是给 key/model 用的，加进去会让两套解析并存）。

```json
"memory": { "enabled": true, "window": 40, "compactBatch": 20, "longTerm": true, "observerTurns": 3 }
```

缺省即用上表默认值。`memory.enabled: false` → 不装装饰器、不抽取、不截断观察者，完全回到 v1 行为。`longTerm: false` 只关抽取。**`observerTurns` 不受 `enabled` 影响**（观察者会话是新增能力，没有"v1 等价"）。

## 六、文件清单

| 文件 | 动作 | 职责 |
|---|---|---|
| `src/service/memory/window-store.ts` | 新增 | `SessionStore` 装饰器：sidecar、切点对齐、压缩触发、摘要首条消息 |
| `src/service/memory/summarizer.ts` | 新增 | 摘要提示、tool 裁剪、sidecar 读写 |
| `src/service/memory/long-term.ts` | 新增 | `memory.json` 读写、抽取、getter section |
| `src/service/memory/options.ts` | 新增 | `resolveMemoryOptions` 纯函数 |
| `src/service/zhi-huddy-service.ts` | 改 | 装配；`newSession`/`clearMemory`/`memoryPath`/`flushMemory`；`activeRuns`；`OBSERVER_SESSION` |
| `src/desktop/main.ts` | 改 | 观察者 sessionId、`memory` option、托盘三项 |
| `src/desktop/chat-handler.ts` | 改 | `ChatService.chat` 加可选 `sessionId` |
| `src/desktop/tray-menu.ts` | 改 | 三个新菜单项 |
| `src/desktop/app-state.ts` | 改 | `state.json` 加 `sessionId`（与位置规格共用） |

## 七、错误路径（全部必须吞掉，不得让对话失败）

| 情况 | 行为 |
|---|---|
| sidecar / `memory.json` / `state.json` 损坏或不可读 | 当作空/缺省 |
| 写入失败 | 吞掉 + 记日志，不抛 |
| 后台链的未处理拒绝 | 链内 `.catch()`，不进 `unhandledRejection` |
| 摘要/抽取超时 | 独立 `AbortController`，按失败处理 |
| `load()` 撞上并发 `append` 的半行（`jsonl-session-store` 会抛） | 装饰器**不吞**——这是真实的数据问题，让它冒泡成一次对话失败 |

## 八、测试

**新增**：`tests/service/memory/{window-store,summarizer,long-term,options}.test.ts`、`tests/desktop/tray-menu` 的三个新 id、`chat-handler` 的 `sessionId` 透传。

**必测的边界**（审阅者指出、原文遗漏）：

- 切点落在半轮中间 → 向后对齐到下一条 `user`。
- `coveredCount` 越界 / 落在孤儿 `tool` 消息上 → clamp + 对齐。
- 窗口尾部 `W` 条里没有 `user` → `s = c`，发全量。
- 压缩失败 → `s = c`，不隐藏消息，sidecar 不变。
- 摘要消息不落盘（`inner.load` 读回的内容里没有它）。
- 两个会话并发 → 摘要不串。
- `clearMemory` 在 `activeRuns > 0` 时拒绝。
- `clearMemory` 之后内存缓存失效（下一轮不注入旧摘要）。

**现有测试的改动**：`tests/service/zhi-huddy-service.test.ts` 的 fake provider 会多看到后台调用、后台写文件会和 `rm(directory)` 在 Windows 上抢文件锁 → 这些用例改传 `memory: { enabled: false }`，另加一组开着记忆的用例并在 `rm` 前 `await service.flushMemory()`。

## 九、升级与文档

- **老用户数据**：已有的 `desktop` JSONL 里**已经含有观察者提示**（当前 `maybeSpeak` 不传 sessionId）。新版本之后的新观察提示进 `observer` 文件，但**历史里那部分不会自动清理**——要靠"清空记忆"。不做启发式改写老文件（风险高于收益）。这一点必须写进发布说明。
- **`docs/DESIGN.md`** 把"历史压缩"列在"不做"里，本规格推翻了它，需同步更新该表与"已知缺口"。
- 用户能看见的只有 `memory.json`；摘要在 sidecar 里，不在"可见"范围内——"查看记忆"不展示摘要。

## 十、已确认的决定

| 项 | 决定 |
|---|---|
| 长期记忆 | 默认开 |
| 观察者屏幕活动 | 留痕，独立 `observer` 会话 |
| 每会话摘要隔离 | 摘要作为 `load()` 返回的第一条 `user` 消息 |
| 后台调用模型 | 主对话同一个模型 |
| 观察者注入长期记忆 | 是 |
| 观察者磁盘留存 | 真截断，最近 3 轮 |
