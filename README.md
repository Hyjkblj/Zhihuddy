<div align="center">

# 知友 ZhiHuddy

一只住在你 Windows 桌面上的知乎桌宠。

选中文字，它去知乎查；你在忙，它安静待着。

[下载 Windows 版](https://github.com/Hyjkblj/Zhihuddy/releases) · [报告问题](https://github.com/Hyjkblj/Zhihuddy/issues)

</div>

---

## 这是什么

知友是一个常驻桌面的 Electron 小宠物，跑在 Windows 上。它做三件事：

| 能力 | 做什么 |
|---|---|
| **知乎检索** | 选中任意窗口里的一段文字，按快捷键，它去知乎搜相关内容和讨论 |
| **有梗** | 把选中的内容关联到知乎热榜，看大家正在聊什么 |
| **观察** | 按节奏读前台窗口标题和焦点控件，主动搭话（不截图） |

它用 DeepSeek 驱动对话，默认配置就是 DeepSeek 官方接口。

## 安装

1. 从 [Releases](https://github.com/Hyjkblj/Zhihuddy/releases) 下载 `ZhiHuddy 0.0.0.exe`
2. 双击运行（单文件便携版，无需安装）
3. 首次启动会自动弹出使用指引

> Windows 可能提示「未知发布者」，点「更多信息」→「仍要运行」。安装包未做代码签名。

**运行要求**：Windows 10/11 64 位。无需安装 Node.js、Electron 或任何依赖——全部已打包在内。

## 首次配置

指引会带你走完七步，其中两处需要你自己填：

### 1. DeepSeek API Key

点宠物 → 设置图标 → 「模型」→ 填入 API Key → 保存 → 重启。

「厂商」可选 DeepSeek 官方 / OpenAI / Moonshot / 智谱 GLM / 硅基流动 / 自定义。

### 2. 知乎授权

设置 → 「知乎」分区，按卡片上的三步走：

1. 打开 [知乎开放平台](https://developer.zhihu.com/profile) 并登录
2. 在个人资料页手动生成 Access Secret
3. 复制粘贴到输入框，点「授权」

密钥**只写入你本机的 Windows 系统凭证库**，不写进配置文件，不上传到任何第三方。

## 用法

### 快捷键

| 快捷键 | 作用 | 备用键 |
|---|---|---|
| `Ctrl+Alt+Q` | 知乎检索选中内容 | `Ctrl+Shift+Q` |
| `Ctrl+Alt+D` | 有梗 · 关联热榜 | `Ctrl+Alt+W` / `Ctrl+Shift+W` |
| `Ctrl+Alt+E` | 看我在干嘛 | `Ctrl+Shift+E` |
| `Ctrl+Alt+Z` | 显示 / 隐藏宠物 | `Ctrl+Shift+Z` |
| `Ctrl+Alt+P` | 预览动画 | `Ctrl+Shift+P` |

主键被其他软件占用时自动改用备用键。实际生效的键会显示在托盘菜单里，也可以在设置 → 「快捷键」里改。

### 桌宠操作

- **拖动**：按住身体拖到屏幕任意角落
- **缩放**：尾巴斜下方有一块看不见的区域，在那里拖动——往左下变大，往右上变小
- **轮盘**：点一下身体，右侧滑出设置 / 对话 / 检索 / 观察四个图标
- **托盘**：右下角图标里可开关观察、预览动画、打开指引、打开配置文件

## 观察功能说明

观察功能通过 Windows UI Automation 读取**前台窗口标题和焦点控件文字**，用于判断你在做什么。

- **不截屏、不录屏**，不读取窗口内容之外的东西
- 可在设置 → 「观察」里随时关闭，或在托盘里一键关
- 四档气质可选：黏人 / 普通 / 克制 / 冷淡，决定它多久说一次话

## 配置文件

`%APPDATA%\ZhiHuddy\config.json`，托盘菜单「打开配置文件」可直接定位。

里面存的是 API Key 掩码、模型、观察设置、快捷键、界面缩放。**知乎 Access Secret 不在这里**，它在系统凭证库。

## 常见问题

**检索没反应？**
先确认设置 → 「知乎」里显示「已授权」。未授权时检索不可用。

**快捷键不生效？**
主键可能被微信等软件占用，程序会自动换备用键。看托盘菜单显示的是哪个。

**换了 DeepSeek Key 之后没变化？**
设置里改完要点「重启」才生效。

**宠物太小 / 太大？**
在尾巴斜下方那块看不见的区域拖动，或在 `config.json` 里改 `uiScale`（0.6–2）。

## 隐私

| 数据 | 去向 |
|---|---|
| 选中的文字 | 发送给你配置的模型厂商和知乎开放平台 |
| 窗口标题、焦点控件 | 发送给你配置的模型厂商 |
| API Key / Access Secret | 只存本机 |
| 使用记录 | 只存本机 `%APPDATA%\ZhiHuddy` |

没有任何遥测或统计上报。

## 自行构建

需要 Node.js ≥ 20.19。

```bash
git clone https://github.com/Hyjkblj/Zhihuddy.git
cd Zhihuddy/agent-harness-core
npm install

npm test                 # 426 个测试
npm run typecheck
npm run build:desktop
npm run desktop          # 本地跑起来
```

打单文件 exe：

```bash
npx electron-builder --win portable
```

构建会从 `../.zhihu-cli` 打包知乎 CLI，所以仓库要放在 `Zhihuddy/` 下、CLI 放在同级 `.zhihu-cli/`。

## 目录结构

```text
agent-harness-core/
├── src/
│   ├── core/            # Agent 内核：模型 ↔ 工具循环、会话、工具注册
│   ├── desktop/         # Electron 桌宠
│   │   ├── main.ts      #   主进程：窗口、托盘、快捷键、IPC
│   │   ├── renderer/    #   宠物本体：动画、轮盘、拖动、缩放
│   │   ├── guide/       #   首次启动指引窗口
│   │   ├── settings/    #   设置窗口
│   │   └── observer/    #   观察：Win32 + UI Automation
│   ├── service/         # 对话服务编排
│   └── tools/           # 工具：知乎检索、热榜、媒体
└── tests/               # 426 个测试
```

## 第三方

| 组件 | 许可 |
|---|---|
| 站酷快乐体 ZCOOL KuaiLe（界面字体） | SIL OFL 1.1 |
| Electron | MIT |
| koffi（Win32 FFI） | MIT |
| zhihu-cli（知乎官方 CLI） | 知乎开放平台 |
