interface QuotaRow {
  apiId: string
  label: string
  used: number
  total: number
  remaining: number
  ratio: number
  exhausted: boolean
}

const list = document.getElementById('rows') as HTMLUListElement
const statusLabel = document.getElementById('status') as HTMLElement

function readRows(): QuotaRow[] | null {
  const hash = window.location.hash.replace(/^#/u, '')
  if (hash.length === 0) return null
  try {
    const parsed: unknown = JSON.parse(decodeURIComponent(hash))
    return Array.isArray(parsed) ? (parsed as QuotaRow[]) : null
  } catch {
    return null
  }
}

function render(rows: QuotaRow[] | null): void {
  list.replaceChildren()
  if (rows === null) {
    statusLabel.textContent = '读不到额度'
    return
  }
  if (rows.length === 0) {
    statusLabel.textContent = '没有可显示的项目'
    return
  }
  statusLabel.textContent = `${rows.length} 项`

  for (const row of rows) {
    const item = document.createElement('li')
    if (row.exhausted) item.classList.add('exhausted')
    else if (row.ratio < 0.25) item.classList.add('low')

    const line = document.createElement('div')
    line.className = 'line'
    const label = document.createElement('span')
    label.className = 'label'
    label.textContent = row.label
    const count = document.createElement('span')
    count.className = 'count'
    count.textContent = row.exhausted ? `${row.remaining}/${row.total} 已用完` : `${row.remaining}/${row.total}`
    line.append(label, count)

    const bar = document.createElement('div')
    bar.className = 'bar'
    const fill = document.createElement('div')
    fill.className = 'fill'
    fill.style.width = `${Math.round(Math.max(0, Math.min(1, row.ratio)) * 100)}%`
    bar.append(fill)

    item.append(line, bar)
    list.append(item)
  }
}

render(readRows())
