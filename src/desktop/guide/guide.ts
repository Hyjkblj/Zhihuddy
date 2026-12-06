import { GUIDE_STEPS, clampStep, isLastStep, stepProgress } from '../renderer/guide.js'

/** The guide window only needs one method; pet.ts owns the global Window type. */
interface GuideBridge {
  guideDone(): void
}

const bridge = (window as unknown as { zhiHuddy: GuideBridge }).zhiHuddy

const progress = document.getElementById('progress') as HTMLElement
const title = document.getElementById('title') as HTMLElement
const body = document.getElementById('body') as HTMLElement
const tip = document.getElementById('tip') as HTMLElement
const prev = document.getElementById('prev') as HTMLButtonElement
const next = document.getElementById('next') as HTMLButtonElement
const skip = document.getElementById('skip') as HTMLButtonElement

let step = 0

function paint(): void {
  const total = GUIDE_STEPS.length
  step = clampStep(step, total)
  const current = GUIDE_STEPS[step]
  progress.textContent = stepProgress(step, total)
  title.textContent = current?.title ?? ''
  body.textContent = current?.body ?? ''
  tip.textContent = current?.tip ?? ''
  prev.disabled = step === 0
  next.textContent = isLastStep(step, total) ? '开始使用' : '下一步'
}

next.addEventListener('click', () => {
  if (isLastStep(step, GUIDE_STEPS.length)) {
    bridge.guideDone()
    return
  }
  step += 1
  paint()
})
prev.addEventListener('click', () => {
  step -= 1
  paint()
})
skip.addEventListener('click', () => { bridge.guideDone() })

paint()
