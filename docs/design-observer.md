# 观察模块设计（ego-lite / observer）

> 状态：**待确认**　|　基线：v1 桌宠已完成
> 参考实现：[screenpipe](https://github.com/screenpipe/screenpipe)（商业许可，仅借鉴设计，未复制代码）

## 一、核心结论

**这个模块不截图。**

读 Windows 的窗口标题和 UI 自动化（UIA）文本，直接得到"你在干什么"。不产生像素，所以：

| 传统截图方案 | 本方案 |
|---|---|
| 截屏 → 存 JPEG | 无图像 |
| 视觉模型（每张数千 token） | 纯文本（几百 token） |
| 隐私：整屏画面出网 | 隐私：只有窗口标题/控件名 |
| 磁盘持续增长 | 零持久化 |

这不是妥协，是更优解。**文字比像素便宜、准、且可审计。**

## 二、已实测的事实

不是推测，是在本机跑出来的：

| 能力 | 方式 | 耗时 | 结果 |
|---|---|---:|---|
| 前台窗口 + 标题 + 进程 | koffi 调 user32 | **0.008 ms** | ✅ `DeepSeek Harness` / pid 36948 |
| 焦点控件（UIA） | PowerShell + .NET | **148 ms** | ✅ `ControlType.Pane` |
| 窗口信息 | PowerShell | 66 ms | ✅ |
| koffi 版本 | npm | — | 3.4.0，**无 COM 辅助** |

**结论**：koffi 比 PowerShell 快 26,000 倍，路线 C 走 koffi。路线 B 的 UIA 需要 COM，koffi 不直接支持，所以 B 分两条路（见第五节）。

## 三、两阶段路线

### 阶段 C：最小可用（先做）

**只回答"你在用什么软件、看什么窗口"。**

```
koffi → GetForegroundWindow      → hwnd
      → GetWindowTextW           → 标题
      → GetWindowThreadProcessId → pid → 进程名
```

3 个 Win32 调用，0.008ms。够驱动：
- 窗口切换检测（去重、节流）
- 主动搭话的上下文（"你在 VS Code 里改了三遍这个文件"）
- 隐私开关

**产出**：`ForegroundInfo { hwnd, title, pid, process }`

### 阶段 B：完整 UIA（后做）

读焦点元素的控件类型、名称、值；再往上读整棵树。

两条实现路径：

| | B1. PowerShell 桥 | B2. koffi + COM |
|---|---|---|
| 状态 | ✅ 已验证可用 | ⚠️ 需手写 vtable |
| 速度 | 148 ms | 估计 <5 ms |
| 语言 | PowerShell 脚本（桥接，非编译） | 全 TS |
| 难度 | 低 | 高 |
| 风险 | 进程启动开销 | COM 引用计数、线程模型 |

**建议**：先 B1 跑通，用节流掩盖 148ms（只在窗口变化时调用，不是每次轮询）。体验不够再上 B2。

## 四、模块结构

```
src/desktop/observer/
├── config.ts            # 解析 observer.*，未启用返回 null
├── cadence.ts           # 性格梯度 → 判定间隔与阈值（纯函数）
├── model.ts             # AccessibilityNode 等类型（借鉴 screenpipe events.rs）
├── budget.ts            # 节点/时间预算（借鉴 screenpipe budget.rs）
├── win32/
│   ├── ffi.ts           # koffi 绑定 user32.dll
│   └── foreground.ts    # getForeground() → ForegroundInfo | null
├── uia/
│   ├── bridge.ps1       # PowerShell UIA 桥（B1）
│   └── tree.ts          # 调桥、解析 JSON
└── watcher.ts           # 轮询循环 + 去重 + 触发
```

**纯函数可单测**：`config.ts`、`cadence.ts`、`budget.ts`、`model.ts`
**需真机验证**：`ffi.ts`、`foreground.ts`、`bridge.ps1`、`tree.ts`、`watcher.ts`

## 五、从 screenpipe 借鉴什么

**只借鉴设计，不复制代码。** 代码是 Rust + COM，与 TypeScript 不兼容。

| 借鉴点 | 来源文件 | 怎么用 |
|---|---|---|
| **数据模型** | `a11y/src/events.rs`（1081 行） | `AccessibilityNode` / `WindowTreeSnapshot` / `ElementBounds` 翻译成 TS 类型 |
| **预算优先** | `a11y/src/budget.rs` | **请求子节点前**先查预算，不是事后截断 |
| **截断原因** | `tree/windows_uia_deadline.rs` | 记录为何停止（节点超限/超时/深度） |
| **去重逻辑** | `engine/src/focus_tracker/windows.rs`（458 行） | 窗口 key 比对，未变则跳过 |
| **隐私过滤** | `a11y/src/url_filter.rs`（699 行） | 无痕窗口/敏感 URL 排除 |

**不借鉴**：COM 遍历（`windows_uia.rs` 3364 行）、Win32 钩子（`windows.rs` 2890 行）。这两块重写比移植快。

### 归属声明

按 screenpipe 的 AGENTS.md 要求，借鉴了设计的文件顶部保留：

```ts
// 设计借鉴自 screenpipe — AI that knows everything you have seen, said, or heard
// https://screenpipe.com
```

**许可证**：screenpipe 为商业许可。个人非商业/参赛免费；5 人以上公司商业化需付费。本项目未复制其代码，仅借鉴设计，但仍保留归属。

## 六、性格梯度（沿用已定设计）

| 档位 | 判定间隔 | 开口阈值 | 行为 |
|---|---|---|---|
| 粘人 | 30 秒 | 0.3 | 频繁搭话 |
| 正常 | 3 分钟 | 0.5 | 偶尔 |
| 克制 | 10 分钟 | 0.75 | 很少 |
| 冷漠 | 不轮询 | — | 只在被叫时 |

**判定成本**：koffi 0.008ms，判定本身几乎免费。真正的开销是 UIA（148ms）和模型调用，都只在窗口变化后触发。

## 七、隐私

| 要求 | 实现 |
|---|---|
| 默认关闭 | `observer.enabled: false`，模块不加载 |
| 显式授权 | 首次启用弹窗说明"会读取你的窗口标题和控件文字" |
| 随时可关 | 托盘开关 |
| 观察可见 | 读取那一刻宠物眼睛闪烁 |
| 不持久化 | 窗口信息只在内存，不落盘 |
| **无图像** | **根本不截屏** |
| 敏感排除 | 密码管理器、无痕窗口按进程名/标题排除 |

## 八、风险

| 风险 | 应对 |
|---|---|
| koffi 是原生模块，打包要带 .node | electron-builder 的 `asarUnpack` 配置 |
| UIA 对某些应用会挂起 | 预算 + 超时；PowerShell 桥加超时参数 |
| PowerShell 执行策略限制 | `-ExecutionPolicy Bypass`；失败则降级到只用阶段 C |
| 进程名拿不到 | 返回 pid，进程名异步补 |
| 多显示器/虚拟桌面 | 阶段 C 只取前台窗口，足够 |

## 九、待确认

1. **阶段 C 先做、B 后做** —— 确认？
2. **B 先走 PowerShell 桥**（148ms，简单）还是直接攻 koffi COM（快但难）？
3. **隐私排除清单**：哪些进程必须排除？（密码管理器？聊天软件？）
