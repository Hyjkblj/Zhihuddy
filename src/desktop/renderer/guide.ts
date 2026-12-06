export interface GuideStep {
  title: string
  body: string
  /** One short line that answers "what do I do now". */
  tip: string
}

/**
 * The first-run walkthrough. It assumes nothing: someone who has just
 * installed the app has not seen the wheel, the hover chips, or the invisible
 * resize corner, so each of those gets its own step.
 */
export const GUIDE_STEPS: readonly GuideStep[] = [
  {
    title: '嗨，我是知友',
    body: '我会待在你的桌面上陪你一起看知乎。你忙的时候我就安静地发呆，不吵你。',
    tip: '随时可以按住我，把我拖到屏幕的任何角落。',
  },
  {
    title: '点我一下',
    body: '点一下我的身体，右边会滑出四个小图标：设置、对话、检索、观察。',
    tip: '再点一下就收起来。',
  },
  {
    title: '拖我走，或者把我变大',
    body: '按住我的身体拖动可以移动位置。尾巴斜下方有一块看不见的区域，在那里拖动能把我放大或缩小。',
    tip: '往左下拖是变大，往右上推是变小。',
  },
  {
    title: '选中文字，悬停放大镜',
    body: '在任何窗口选中一段文字，把鼠标放到「检索」图标上，会浮出「知乎」和「有梗」，点一下我就去查。',
    tip: '也可以直接用快捷键 Ctrl+Alt+Q 和 Ctrl+Alt+D。',
  },
  {
    title: '先填一个 Key',
    body: '我说话需要 DeepSeek 的 API Key。点「设置」图标，在「模型」一栏填进去，然后点保存。',
    tip: '填完要再点一次「重启」才会生效。',
  },
  {
    title: '再授权知乎',
    body: '检索知乎内容需要授权。打开设置里的「知乎」，按那三步生成并粘贴 Access Secret。',
    tip: '密钥只存进你本机的系统凭证库，不会上传到别处。',
  },
  {
    title: '就这些，开始吧',
    body: '剩下的我们慢慢熟悉。有什么想聊的，直接点我说话就行。',
    tip: 'Ctrl+Alt+Z 把我藏起来，Ctrl+Alt+E 让我看看你在忙什么。',
  },
]

/** Keeps a step index inside the list, tolerating junk input. */
export function clampStep(index: number, total: number): number {
  if (total <= 0) return 0
  if (!Number.isFinite(index)) return 0
  return Math.min(total - 1, Math.max(0, Math.floor(index)))
}

export function isLastStep(index: number, total: number): boolean {
  if (total <= 0) return true
  return clampStep(index, total) >= total - 1
}

/** "2 / 6" for the step counter. */
export function stepProgress(index: number, total: number): string {
  if (total <= 0) return '0 / 0'
  return `${clampStep(index, total) + 1} / ${total}`
}
