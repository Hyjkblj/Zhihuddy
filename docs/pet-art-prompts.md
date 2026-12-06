# 宠物美术资产规格（方案 B：扩展图集）

> 已放弃 Codex 的 8×9 契约，换取更多动作和更多帧。
> 生成脚本：`scripts/generate-frames.mjs`；合成脚本：`scripts/compose-atlas.py`。
> 姿势真源：`scripts/pet-poses.json`。

## 图集规格

| 项 | 值 |
|---|---|
| 尺寸 | 2304 × 2688 |
| 网格 | 12 列 × 14 行 |
| 单元 | 192 × 192 |
| 背景 | 全透明 |
| 格式 | WebP q92 |

## 十四个动作

| 行 | 动作 | 帧数 | 用途 |
|---:|---|---:|---|
| 0 | idle | 12 | 待机呼吸 + 眨眼 |
| 1 | walk-right | 8 | 向右走（拖动） |
| 2 | walk-left | 8 | 向左走（拖动） |
| 3 | wave | 8 | 打招呼 |
| 4 | headpat | 8 | 摸头反应 |
| 5 | failed | 8 | 出错 |
| 6 | waiting | 8 | 长时间无操作 |
| 7 | working | 8 | 调工具 |
| 8 | thinking | 8 | 思考 |
| 9 | sleeping | 8 | 睡觉 |
| 10 | drinking | 8 | 拿杯子喝东西 |
| 11 | sparkle | 8 | 开心冒星星 |
| 12 | dragged | 4 | 被拎起来 |
| 13 | talking | 8 | 说话 |

## 生成方式

```bash
# 生成某几个动作（结果缓存在 .cache/frames/）
node scripts/generate-frames.mjs idle headpat drinking

# 合成图集
python scripts/compose-atlas.py
```

调用的是 `OPENAI_API_KEY` / `OPENAI_BASE_URL` 指向的 relay，模型 `gpt-image-2`，
以 `docs/pet-refs/ref-1-full.png` 为参考图走 `images/edits`（图生图）。

**为什么必须图生图**：纯文本生成会走样（身子过圆、手臂折断）；带参考图几乎完全还原。

## 去白底的处理

角色是**白色身体 + 黑色轮廓 + 白色画布**，所以普通的亮度阈值会连身体一起挖空。

`compose-atlas.py` 的做法：

1. 取墨迹掩膜（亮度 < 200），再**膨胀 5px** 当屏障——生成的轮廓偶尔有针孔，不堵住的话泛洪会漏进身体
2. 从四角泛洪，把与画布边缘连通的白色标记为背景
3. 背景 alpha=0，其余 alpha=255；**轮廓包围的白色（身体）保留**
4. 若泛洪到达画面中心，说明轮廓是断的，该帧会被跳过并打印 `skipped broken frame`

当前唯一被跳过的是 `walk-left/04.png`。

## 缺帧时的降级

`compose-atlas.py` 有三种处理：

| 情况 | 处理 |
|---|---|
| 该动作一帧都没有 | 用 idle 的对应帧填充，避免该状态隐形 |
| 帧数不足 | 循环已有帧补齐 |
| 正常 | 直接用 |

合成报告会标出每行用的是 `generated` / `idle-fallback` / `cycled`。

## 当前完成度

已生成 8 个动作：idle、walk-right、walk-left、wave、headpat、failed、waiting、working（4 帧循环）。

**未生成 6 个**：thinking、sleeping、drinking、sparkle、dragged、talking。

原因：relay 账号额度耗尽（`403 user quota is not enough`），三个模型全部拒绝。
额度恢复后重跑 `node scripts/generate-frames.mjs thinking sleeping drinking sparkle dragged talking` 即可，已生成的会走缓存。