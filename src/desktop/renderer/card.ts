import type { CardData } from './types.js'

interface CardOutcome { ok: boolean; card?: CardData; message?: string; tab?: 'sources' | 'hot' }

const panel = document.getElementById('card') as HTMLElement
const queryLabel = document.getElementById('card-query') as HTMLElement
const sourcesList = document.getElementById('card-sources') as HTMLElement
const hotList = document.getElementById('card-hot') as HTMLElement
const notice = document.getElementById('card-notice') as HTMLElement
const closeButton = document.getElementById('card-close') as HTMLButtonElement
const tabs = Array.from(document.querySelectorAll<HTMLButtonElement>('#card header button[data-tab]'))

let current: CardData | null = null

function renderList(list: HTMLElement, items: Array<{ title: string; url: string; excerpt?: string }>): void {
  list.replaceChildren()
  for (const item of items) {
    const row = document.createElement('li')
    const link = document.createElement('button')
    link.className = 'card-link'
    link.textContent = item.title.length > 0 ? item.title : item.url
    link.addEventListener('click', () => { if (item.url.length > 0) window.zhiHuddy.openExternal(item.url) })
    row.append(link)
    if (item.excerpt !== undefined && item.excerpt.length > 0) {
      const excerpt = document.createElement('p')
      excerpt.className = 'card-excerpt'
      excerpt.textContent = item.excerpt
      row.append(excerpt)
    }
    list.append(row)
  }
}

function showTab(name: string): void {
  for (const tab of tabs) tab.classList.toggle('active', tab.dataset.tab === name)
  sourcesList.classList.toggle('hidden', name !== 'sources')
  hotList.classList.toggle('hidden', name !== 'hot')
}

export function renderCard(outcome: CardOutcome): void {
  panel.classList.remove('hidden')
  if (!outcome.ok || outcome.card === undefined) {
    current = null
    queryLabel.textContent = ''
    sourcesList.replaceChildren()
    hotList.replaceChildren()
    notice.textContent = outcome.message ?? '出错了'
    notice.classList.remove('hidden')
    return
  }

  current = outcome.card
  queryLabel.textContent = outcome.card.query
  renderList(sourcesList, outcome.card.sources)
  renderList(hotList, outcome.card.hotTopics)

  const empty = outcome.card.sources.length === 0 && outcome.card.hotTopics.length === 0
  if (outcome.card.notice !== undefined) {
    notice.textContent = outcome.card.notice
    notice.classList.remove('hidden')
  } else if (empty) {
    notice.textContent = '知乎上没有找到相关的内容'
    notice.classList.remove('hidden')
  } else {
    notice.classList.add('hidden')
  }
  // The hotkey names which half was asked for; without one, show whichever
  // half actually has something in it.
  showTab(outcome.tab ?? (outcome.card.sources.length > 0 ? 'sources' : 'hot'))
}

export function initCard(): void {
  closeButton.addEventListener('click', () => { panel.classList.add('hidden') })
  for (const tab of tabs) {
    tab.addEventListener('click', () => { if (current !== null) showTab(tab.dataset.tab ?? 'sources') })
  }
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') panel.classList.add('hidden')
  })
  window.zhiHuddy.onCard(outcome => { renderCard(outcome as CardOutcome) })
}
