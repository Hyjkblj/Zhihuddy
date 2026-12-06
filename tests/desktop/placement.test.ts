import { describe, expect, it } from 'vitest'
import { describePlacement, resolveRestore, spriteRect } from '../../src/desktop/placement.js'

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

it('scales the sprite down to the smallest window', () => {
  const rect = spriteRect({ x: 0, y: 0, width: 192, height: 252 }, 0.6)
  expect(rect.width).toBeCloseTo(115.2)
  expect(rect.height).toBeCloseTo(115.2)
  expect(rect.x).toBeCloseTo(38.4)
  expect(rect.y).toBeCloseTo(86.4)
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

it('says 靠近 for an edge that is close but not touching', () => {
  const text = describePlacement({
    sprite: { x: 100, y: 500, width: 192, height: 192 },
    display, foreground: null,
  })
  expect(text).toContain('靠近左边缘')
  expect(text).not.toContain('贴左边缘')
})

it('says 正中 when the pet sits in the middle of the work area', () => {
  const text = describePlacement({
    sprite: { x: 864, y: 420, width: 192, height: 192 },
    display, foreground: null,
  })
  expect(text).toContain('正中')
})

it('never mentions occlusion', () => {
  const text = describePlacement({
    sprite: { x: 500, y: 300, width: 192, height: 192 },
    display,
    foreground: { rect: { x: 480, y: 280, width: 800, height: 600 } },
  })
  expect(text).toContain('重叠')
  expect(text).not.toContain('遮挡')
})

it('reports a side for a window that does not overlap', () => {
  const text = describePlacement({
    sprite: { x: 1700, y: 400, width: 192, height: 192 },
    display,
    foreground: { rect: { x: 0, y: 0, width: 1200, height: 900 } },
  })
  expect(text).toContain('左侧')
})

it('never echoes the foreground window title', () => {
  const text = describePlacement({
    sprite: { x: 1700, y: 400, width: 192, height: 192 },
    display,
    foreground: { rect: { x: 0, y: 0, width: 1200, height: 900 } },
  })
  expect(text).not.toContain('银行账户密码')
  expect(text).not.toContain('「')
})

it('reports a vertical relation when the window is above the pet', () => {
  const text = describePlacement({
    sprite: { x: 900, y: 800, width: 192, height: 192 },
    display,
    foreground: { rect: { x: 800, y: 0, width: 400, height: 300 } },
  })
  expect(text).toContain('上方')
})

it('says nothing about the window when its rectangle is missing', () => {
  const text = describePlacement({
    sprite: { x: 900, y: 500, width: 192, height: 192 },
    display,
    foreground: { rect: null },
  })
  expect(text).toContain('主显示器')
  expect(text).not.toContain('当前活动窗口')
})

it('returns an empty string for non-finite geometry', () => {
  expect(describePlacement({
    sprite: { x: Number.NaN, y: 0, width: 192, height: 192 },
    display, foreground: null,
  })).toBe('')
  expect(describePlacement({
    sprite: { x: 0, y: 0, width: 192, height: 192 },
    display: { ...display, workArea: { x: 0, y: 0, width: Number.POSITIVE_INFINITY, height: 1032 } },
    foreground: null,
  })).toBe('')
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

describe('resolveRestore', () => {
  const displays = [{ x: 0, y: 0, width: 1920, height: 1080 }]

  it('restores a position whose sprite is on screen', () => {
    expect(resolveRestore({ saved: { x: 100, bottomY: 1000 }, displays, windowHeight: 420, scale: 1 }))
      .toEqual({ x: 100, y: 580 })
  })

  it('restores on a secondary display with negative coordinates', () => {
    expect(resolveRestore({
      saved: { x: -1800, bottomY: 900 },
      displays: [{ x: -1920, y: 0, width: 1920, height: 1080 }],
      windowHeight: 420, scale: 1,
    })).toEqual({ x: -1800, y: 480 })
  })

  it('restores a scaled window from the saved corner', () => {
    expect(resolveRestore({ saved: { x: 100, bottomY: 1000 }, displays, windowHeight: 840, scale: 2 }))
      .toEqual({ x: 100, y: 160 })
  })

  it('refuses a corner that is on screen but whose sprite is not', () => {
    expect(resolveRestore({ saved: { x: 1850, bottomY: 1000 }, displays, windowHeight: 420, scale: 1 }))
      .toBeNull()
  })

  it('refuses a corner at the top edge, where the window hangs above the screen', () => {
    expect(resolveRestore({ saved: { x: 100, bottomY: 1 }, displays, windowHeight: 420, scale: 1 }))
      .toBeNull()
  })

  it('refuses a position on a display that is gone', () => {
    expect(resolveRestore({
      saved: { x: -1800, bottomY: 900 }, displays, windowHeight: 420, scale: 1,
    })).toBeNull()
  })

  it('returns null when nothing was saved', () => {
    expect(resolveRestore({ saved: undefined, displays, windowHeight: 420, scale: 1 })).toBeNull()
  })
})
