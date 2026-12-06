# ZhiHuddy 位置感知设计（v2-A）

状态：**待确认**（2026-12-06）
范围：`src/desktop` + `src/service` 一处 option。**不改 `src/core`**。
先于记忆规格落地：改动小、无依赖、可独立验证。

> 本文只引用符号名，不引用行号——工作区在设计期间有并行改动。

---

## 一、意图

桌宠现在不知道自己在哪里。它能看见用户在用什么窗口（观察者），却不知道自己在这块屏的哪个角落、和你正在用的窗口是什么位置关系。补上这件事，并让位置在重启后保持。

## 二、目标 / 非目标

**目标**

1. 桌宠知道自己在哪块屏、哪个方位、离边缘多近（档 0）。
2. 桌宠知道当前活动窗口在自己哪一侧、有没有重叠（档 1）。
3. 重启后回到上次的位置。

**非目标**

- 自动挪开避让（档 2）。
- 把原始像素坐标交给模型。
- 记录位置历史。

## 三、约束

| 约束 | 后果 |
|---|---|
| `src/core` 冻结 | 位置只能走 `ZhiHuddyServiceOptions` + 系统提示分段 |
| `Agent.run` 过滤历史里的 `system` 消息，且系统提示不落盘 | 位置**天然不进会话日志**，隐私性质优于记忆 |
| `SystemPromptBuilder` 只能在构造时 `add()`，但 `build()` 调用时才读 `section.content` | 用 **getter section** 注入，每次对话读到当前位置 |
| `build()` 读 `content` 无 try/catch | getter **必须自己吞掉所有异常**并返回 `''`，否则一次屏幕读取失败会打崩整轮对话 |
| 窗口可缩放 `MIN_SCALE`–`MAX_SCALE`（`settings.ts` 的 `clampScale`），`applyScale` 同时改窗口尺寸与 zoom，并**保持左下角不动** | 精灵中心 = 窗口左上角 + (160·s, 240·s)，s 由窗口当前宽度推出；位置持久化存**左下角**而不是左上角 |
| `ForegroundInfo.hwnd` 是 `String(hwnd)`，不能回喂 koffi | 矩形必须在 `getForeground()` 同一次调用里读出来，作为新字段返回 |
| Electron `Display` 没有 `isPrimary` | 用 `screen.getPrimaryDisplay().id === display.id` 判定主屏 |
| 宠物 `alwaysOnTop: true` | 不存在"被遮挡"这回事，措辞里**不许出现遮挡** |

## 四、方案选择

**给模型什么**：方位词，不给坐标。模型不擅长算坐标；多屏时副屏坐标为负；`GetWindowRect` 给物理像素而 Electron 给 DIP，混用会错。

**距离给多细**：只给档位词（贴边 / 靠近 / 较远），不给像素数。理由同上，且避免模型把"40px"当成可以精确推理的量。

**持久化存什么**：窗口**左下角**。因为 `applyScale` 的不变量就是左下角不动，存左上角会在缩放后漂移。

## 五、设计

### 5.1 几何

- 窗口基准尺寸 `BASE_WIDTH` × `BASE_HEIGHT`（`window.ts`），渲染层 `#pet` 为 192×192、`left:50%`、`bottom:84px`。
- 缩放因子 `s = window.getSize()[0] / BASE_WIDTH`（不另存状态，避免与 `scaleSet` 脱节）。
- 精灵矩形（屏幕 DIP 坐标）：`x = win.x + (BASE_WIDTH·s − 192·s)/2`、`y = win.y + (BASE_HEIGHT − 84 − 192)·s`、边长 `192·s`。即中心 = 窗口左上角 + `(160·s, 240·s)`。

### 5.2 档 0：自己在哪

用 `screen.getDisplayMatching(spriteRect)` 取所在显示器，用它的 `workArea` 算边距：

- **哪块屏**：`screen.getPrimaryDisplay().id === display.id` → "主显示器"，否则"副显示器"。不报序号（`getAllDisplays()` 不承诺顺序）。
- **九宫格方位**：精灵中心在 `workArea` 的横向三分位与纵向三分位。
- **边距档位**：到 `workArea` 四边的距离，< 40px "贴边"、40–160px "靠近"、> 160px "较远"。只说贴边/靠近的那几条边。
- **任务栏**：仅当 `workArea.bottom < bounds.bottom` 时才说"下方是任务栏"。

### 5.3 档 1：与活动窗口的关系

- `observer/win32/ffi.ts` 新增 `getWindowRect(hwnd): { left, top, right, bottom } | null`，koffi 绑定 `GetWindowRect`，**任何失败返回 null，绝不抛**。
- `observer/win32/foreground.ts` 的 `getForeground()` 在同一次调用里读出矩形，作为 `ForegroundInfo.rect`（物理像素）返回；`model.ts` 的 `ForegroundInfo` 加可选 `rect`。`hwnd` 字段保持原样不动。
- main 侧用 `screen.screenToDipRect(null, rect)` 转成 DIP 再比较。
- **前台窗口就是宠物自己时（`info.pid === process.pid`），档 1 不输出。** 用户点宠物打字时前台就是它自己，否则每次对话都会说"当前窗口是你自己"。
- 关系词：活动窗口在宠物的 左 / 右 / 上 / 下 / 重叠。重叠时说"和它有重叠"，**不说遮挡**。
- `rect` 为 null 或转换失败 → 档 1 不输出，只给档 0。

### 5.4 输出示例

```
你在主显示器上，位于右下角，贴右边缘，靠近下方任务栏。
当前活动窗口「xxx」在你左侧。
```

### 5.5 注入

- 新文件 `src/desktop/placement.ts`：纯函数 `describePlacement(input): string`，输入为精灵矩形、显示器信息、前台窗口（可空）。与 `observer/describe.ts` 同风格，纯函数可单测，不 import electron。
- `ZhiHuddyServiceOptions` 加 `positionProvider?: () => string`。service 用一个 getter section（id `placement`，priority 6）挂进系统提示；getter 内部 `try { return provider() } catch { return '' }`。
- **位置不进 JSONL、不进 `memory.json`、不进 `state.json` 以外的任何地方。**

### 5.6 持久化

- 新文件 `src/desktop/app-state.ts`：读写 `<userData>/state.json`，结构 `{ pet?: { x: number; bottomY: number } }`。读失败/格式不对 → 当作没有，绝不抛。
- **保存时机**：`dragEnd`、缩放持久化时（`scaleSet` 带 persist）、退出前。
- **恢复时机**：`applyScale` 之后。`setPosition(x, bottomY − 当前窗口高度)`，这样左下角回到原处，缩放不会让宠物跳位。
- **有效性**：左下角点必须落在任一显示器的 `bounds` 内，否则忽略（用 Electron 默认位置）——显示器拔掉后不会把宠物放到看不见的地方。

## 六、文件清单

| 文件 | 动作 | 职责 |
|---|---|---|
| `src/desktop/placement.ts` | 新增 | `describePlacement` 纯函数 |
| `src/desktop/app-state.ts` | 新增 | `state.json` 读写与校验 |
| `src/desktop/observer/win32/ffi.ts` | 改 | `getWindowRect` |
| `src/desktop/observer/win32/foreground.ts` | 改 | `getForeground()` 顺带返回 `rect` |
| `src/desktop/observer/model.ts` | 改 | `ForegroundInfo.rect?` |
| `src/desktop/main.ts` | 改 | 位置 provider、持久化接线 |
| `src/service/zhi-huddy-service.ts` | 改 | `positionProvider` option + getter section |

## 七、测试

新增 `tests/desktop/placement.test.ts`（方位、边距档位、任务栏、副屏、无 rect、前台是宠物自己）与 `tests/desktop/app-state.test.ts`（缺文件、坏 JSON、越界坐标）。`tests/desktop/observer-*.test.ts` 若断言了 `ForegroundInfo` 的形状需同步。

## 八、留给实施者

- koffi `GetWindowRect` 的出参写法（struct 出参或 int32 数组）。**任何失败路径必须返回 null。**
- 九宫格与档位阈值的具体数值，可在实现时微调，但必须保持"只给方位词、不给像素"的约束。

## 九、已确认的决定

| 项 | 决定 |
|---|---|
| 档位 | 0 + 1，不做自动挪开 |
| 持久化 | 要，存 `state.json`，存左下角 |
| 原始坐标 | 不给模型 |
