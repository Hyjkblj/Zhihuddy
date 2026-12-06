import { initCard } from './card.js'
import { directionFor, isClick } from './pointer.js'
import { loopDuration } from './spritesheet.js'
import { SpritePlayer, probeSpritesheet } from './sprite-player.js'
import { stateForMode } from './spritesheet.js'
import { reduceUiState, type UiEvent, type UiMode } from './state.js'

interface ChatOutcome {
  ok: boolean
  reply?: string
  message?: string
}

declare global {
  interface Window {
    zhiHuddy: {
      send(text: string): Promise<ChatOutcome>
      onState(callback: (state: string) => void): void
      onCard(callback: (outcome: unknown) => void): void
      onObserve(callback: (text: string) => void): void
      onProactive(callback: (text: string) => void): void
      openExternal(url: string): void
      dragStart(): void
      dragMove(x: number, y: number): void
      dragEnd(): void
      tracePointer(message: string): void
      uiAction(action: string): void
      /** The resize handle needs the stored scale to start from. */
      readSettings(): Promise<unknown>
      setScale(scale: number, persist: boolean): void
      onQuickResult(callback: (text: string) => void): void
      onPreview(callback: (state: string) => void): void
    }
  }
}

const pet = document.getElementById('pet') as HTMLDivElement
const bubble = document.getElementById('bubble') as HTMLDivElement
const bubbleText = document.getElementById('bubble-text') as HTMLSpanElement
const form = document.getElementById('ask') as HTMLFormElement
const input = document.getElementById('prompt') as HTMLInputElement
const sendButton = document.getElementById('send') as HTMLButtonElement

let mode: UiMode = 'idle'
let sprite: SpritePlayer | null = null

function render(next: UiMode): void {
  mode = next
  pet.className = `state-${next}`
  sprite?.play(stateForMode(next))
  const busy = next === 'thinking' || next === 'tool'
  sendButton.disabled = busy
  input.disabled = busy
}

function apply(event: UiEvent): void {
  render(reduceUiState(mode, event))
}

function showBubble(text: string, isError: boolean): void {
  // Written into the inner span so the close button survives.
  bubbleText.textContent = text
  bubble.classList.toggle('error', isError)
  bubble.classList.remove('hidden')
}

const dock = document.getElementById('dock') as HTMLElement

function openInput(): void {
  form.classList.remove('hidden')
  input.focus()
}

function toggleDock(open = !dock.classList.contains('open')): void {
  // The chips belong to the wheel: closing it must take them with it.
  if (!open) showQuick(false)
  dock.classList.toggle('open', open)
  // The wheel reaches up past the bubble; the body carries the state so the
  // bubble can lift above the icons instead of being covered by them.
  document.body.classList.toggle('dock-open', open)
}

const resizeHandle = document.getElementById('resize') as HTMLElement
let uiScale = 1
let resizeStart: { x: number; y: number; scale: number } | null = null

void window.zhiHuddy.readSettings()
  .then(view => { uiScale = (view as { uiScale?: number }).uiScale ?? 1 })
  .catch(() => {})

resizeHandle.addEventListener('pointerdown', event => {
  event.preventDefault()
  event.stopPropagation()
  resizeHandle.setPointerCapture(event.pointerId)
  resizeStart = { x: event.screenX, y: event.screenY, scale: uiScale }
})

resizeHandle.addEventListener('pointermove', event => {
  if (resizeStart === null) return
  // The window grows up and to the right from a fixed bottom-left corner, and the
  // grip sits at that corner's side: pulling outward (left and down) enlarges it.
  const travel = (event.screenY - resizeStart.y) - (event.screenX - resizeStart.x)
  uiScale = Math.min(2, Math.max(0.6, resizeStart.scale + travel / 240))
  window.zhiHuddy.setScale(uiScale, false)
})

resizeHandle.addEventListener('pointerup', event => {
  if (resizeStart === null) return
  resizeStart = null
  if (resizeHandle.hasPointerCapture(event.pointerId)) resizeHandle.releasePointerCapture(event.pointerId)
  window.zhiHuddy.setScale(uiScale, true)
})

const quick = document.getElementById('quick') as HTMLElement
let quickHideTimer: number | null = null

/**
 * The chips follow the pointer. Hiding is delayed so moving from the pet onto a
 * chip does not blink them away between the two elements.
 */
function showQuick(show: boolean): void {
  if (quickHideTimer !== null) {
    window.clearTimeout(quickHideTimer)
    quickHideTimer = null
  }
  if (show) {
    quick.classList.add('show')
    return
  }
  // Crossing to the chips leaves the wheel for a moment, so hiding waits.
  quickHideTimer = window.setTimeout(() => { quick.classList.remove('show') }, 400)
}

// The trigger is the search icon, so the chips only appear once the wheel is
// open and the pointer rests on that icon.
const searchIcon = dock.querySelector<HTMLButtonElement>('[data-action="search"]')
searchIcon?.addEventListener('pointerenter', () => { showQuick(true) })
// They sit on the far side of the wheel, so hiding waits until the pointer
// leaves the whole wheel rather than just the icon.
dock.addEventListener('pointerleave', () => { showQuick(false) })
quick.addEventListener('pointerenter', () => { showQuick(true) })
quick.addEventListener('pointerleave', () => { showQuick(false) })

for (const chip of Array.from(quick.querySelectorAll<HTMLButtonElement>('button'))) {
  chip.addEventListener('click', () => {
    const tab = chip.dataset.quick === 'hot' ? 'hot' : 'sources'
    showQuick(false)
    window.zhiHuddy.uiAction(`quick-${tab}`)
  })
}

for (const button of Array.from(dock.querySelectorAll<HTMLButtonElement>('button'))) {
  button.addEventListener('click', () => {
    const action = button.dataset.action ?? ''
    toggleDock(false)
    if (action === 'chat') {
      openInput()
      return
    }
    if (action === 'settings') {
      window.zhiHuddy.uiAction('settings')
      return
    }
    if (action === 'search') {
      // The wheel icon is a hover trigger for the two chips, not a command.
      toggleDock(true)
      showQuick(true)
      return
    }
    window.zhiHuddy.uiAction(action)
  })
}

function closeInput(): void {
  form.classList.add('hidden')
  input.blur()
}

document.getElementById('ask-close')?.addEventListener('click', closeInput)
document.getElementById('bubble-close')?.addEventListener('click', () => {
  bubble.classList.add('hidden')
})

interface PressState {
  startX: number
  startY: number
  x: number
  y: number
  startedAt: number
}

let press: PressState | null = null
let gesture: 'walk-left' | 'walk-right' | 'headpat' | 'dragged' | null = null
let gestureTimer: number | null = null

/**
 * Plays a pointer-driven animation. These rows are sprite states rather than UI
 * modes, so they bypass the mode machine; clearing the gesture restores whichever
 * mode the service is currently in.
 */
function setGesture(next: 'walk-left' | 'walk-right' | 'headpat' | 'dragged' | null): void {
  if (gesture === next) return
  gesture = next
  if (gestureTimer !== null) {
    window.clearTimeout(gestureTimer)
    gestureTimer = null
  }
  if (next === null) {
    render(mode)
    return
  }
  sprite?.play(next)
  if (next === 'headpat') {
    // A pat is a one-shot: fall back to the current mode when the loop ends.
    gestureTimer = window.setTimeout(() => { setGesture(null) }, loopDuration('headpat'))
  }
}

pet.addEventListener('pointerdown', event => {
  if (event.button !== 0) return
  event.preventDefault()
  // Capture keeps move/up coming even after the window slides under the cursor.
  pet.setPointerCapture(event.pointerId)
  window.zhiHuddy.tracePointer('down')
  press = {
    startX: event.clientX,
    startY: event.clientY,
    x: event.clientX,
    y: event.clientY,
    startedAt: Date.now(),
  }
  lastScreenX = event.screenX
  lastScreenY = event.screenY
  window.zhiHuddy.dragStart()
  // Grabbing the pet picks it up: immediate visible feedback on every press.
  setGesture('dragged')
})

let lastScreenX = 0
let lastScreenY = 0

pet.addEventListener('pointermove', event => {
  if (press === null) return
  // Send the movement since the previous event, so the window follows the cursor
  // by exactly as much as the cursor moved. Absolute positioning drifts.
  const dx = event.screenX - lastScreenX
  const dy = event.screenY - lastScreenY
  lastScreenX = event.screenX
  lastScreenY = event.screenY

  press.x = event.clientX
  press.y = event.clientY
  window.zhiHuddy.dragMove(dx, dy)

  // Direction uses this event's travel, not the total from the press, and the
  // previous direction is kept when travel is small. Otherwise a hand that
  // wobbles flips the row and restarts the loop, which reads as twitching.
  const step = directionFor(dx)
  if (step !== null && step !== gesture) {
    window.zhiHuddy.tracePointer(`gesture ${step}`)
    setGesture(step)
  }
})

pet.addEventListener('pointerup', event => {
  if (press === null) return
  if (pet.hasPointerCapture(event.pointerId)) pet.releasePointerCapture(event.pointerId)
  const wasClick = isClick({ ...press, now: Date.now() })
  window.zhiHuddy.tracePointer(`up click=${String(wasClick)} dx=${String(event.clientX - press.startX)}`)
  press = null
  window.zhiHuddy.dragEnd()
  if (wasClick) {
    window.zhiHuddy.tracePointer('gesture headpat')
    setGesture('headpat')
    toggleDock()
  } else {
    setGesture(null)
  }
})

pet.addEventListener('pointercancel', () => {
  if (press === null) return
  press = null
  window.zhiHuddy.dragEnd()
  setGesture(null)
})

document.addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    closeInput()
    toggleDock(false)
  }
})

form.addEventListener('submit', event => {
  event.preventDefault()
  const text = input.value.trim()
  if (text.length === 0) return
  input.value = ''
  closeInput()
  apply({ type: 'submit' })

  void window.zhiHuddy.send(text).then(outcome => {
    if (outcome.ok) {
      if (outcome.reply !== undefined && outcome.reply.length > 0) showBubble(outcome.reply, false)
    } else {
      apply({ type: 'failure', message: outcome.message ?? '出错了' })
      showBubble(outcome.message ?? '出错了', true)
    }
  }).catch(() => {
    apply({ type: 'failure', message: '连接失败' })
    showBubble('连接失败', true)
  })
})

window.zhiHuddy.onState(state => { apply({ type: 'state', state: state as never }) })

window.zhiHuddy.onObserve(text => { showBubble(text, false) })

// Quick actions answer in the bubble rather than opening the card.
window.zhiHuddy.onQuickResult(text => {
  showQuick(false)
  showBubble(text, false)
})

// Drives one animation on demand so every row can be reviewed without a model.
window.zhiHuddy.onPreview(state => { sprite?.play(state as never) })

window.zhiHuddy.onProactive(text => {
  apply({ type: 'state', state: 'speaking' })
  showBubble(text, false)
  window.setTimeout(() => { apply({ type: 'state', state: 'idle' }) }, 4000)
})

initCard()
render('idle')

// Art is optional: without an atlas the emoji face keeps working.
void probeSpritesheet().then(available => {
  if (!available) return
  const layer = document.getElementById('sprite')
  if (layer === null) return
  sprite = new SpritePlayer(layer)
  layer.classList.remove('hidden')
  render(mode)
})