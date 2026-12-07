import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app, BrowserWindow, clipboard, dialog, globalShortcut, ipcMain, Menu, nativeImage, screen, shell, Tray } from 'electron'
import { createChatHandler } from './chat-handler.js'
import type { ChatService } from './chat-handler.js'
import { loadConfig, readConfigFile } from './config.js'
import { clampScale, readRawConfig, readSettings, writeSettings } from './settings.js'
import { locateZhihuCli } from './zhihu-locate.js'
import { listModels } from './providers.js'
import { summarizeCard } from './quick-summary.js'
import { registerHotkeys, resolveHotkeys } from './hotkeys.js'
import { CHANNELS } from './ipc-contract.js'
import type { CardOutcome, CardTab } from './ipc-contract.js'
import type { ObserverSettings } from './observer/config.js'
import { parseObserverConfig } from './observer/config.js'
import type { ForegroundInfo } from './observer/model.js'
import { getFocusedElement, resolveBridgePath } from './observer/uia/tree.js'
import { OBSERVE_LEAD_IN, appLabel, controlLabel, describeActivity } from './observer/describe.js'
import { ObserverWatcher } from './observer/watcher.js'
import { getForeground } from './observer/win32/foreground.js'
import { summariseQuota, toQuotaRows } from './quota-view.js'
import { captureSelection } from './selection.js'
import { copySelectionKeystroke } from './observer/win32/copy.js'
import { buildTrayMenu } from './tray-menu.js'
import { BASE_HEIGHT, BASE_WIDTH, START_INSET_X, START_INSET_Y, applyScale, createPetWindow } from './window.js'
import { createGuideWindow } from './guide-window.js'
import { createSettingsWindow } from './settings-window.js'
import { readAuthStatus, setAccessSecret } from './zhihu-auth.js'
import { readAppState, writeAppState } from './app-state.js'
import { describePlacement, resolveRestore, spriteRect, type Rect } from './placement.js'
import { CardService, mapHotTopics } from '../service/card-service.js'
import { HotTopicCache } from '../service/hot-cache.js'
import { OBSERVER_SESSION, resolveMemoryOptions } from '../service/memory/options.js'
import { ZhiHuddyService } from '../service/zhi-huddy-service.js'
import { ZhihuCliGateway } from '../tools/zhihu/gateway.js'

/**
 * Electron on Windows is a GUI-subsystem binary: console output never reaches the
 * terminal that launched it. Startup diagnostics therefore go to a file.
 */
/**
 * One fixed folder for both builds. Electron derives userData from the product
 * name, so a packaged app would otherwise read a different config.json than the
 * one written during development.
 */
const APP_DIR_NAME = 'ZhiHuddy'

/** Electron's own appData path, so the log lands beside the config the app reads. */
function resolveLogDir(): string {
  try {
    return app.getPath('appData')
  } catch {
    return process.env.APPDATA ?? process.cwd()
  }
}

const LOG_FILE = join(resolveLogDir(), APP_DIR_NAME, 'startup.log')

function log(message: string): void {
  const line = `[${new Date().toISOString()}] ${message}\n`
  try {
    mkdirSync(dirname(LOG_FILE), { recursive: true })
    appendFileSync(LOG_FILE, line, 'utf8')
  } catch (error) {
    // Logging must never be the reason the app fails to start, but a silent
    // failure would leave the packaged app with no diagnostics at all.
    process.stderr.write(`[zhi-huddy] log write failed: ${String(error)}\n${line}`)
  }
}

log(`--- start pid=${process.pid} electron=${process.versions.electron ?? 'none'}`)

process.on('uncaughtException', error => {
  log(`uncaughtException: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
})
process.on('unhandledRejection', reason => {
  log(`unhandledRejection: ${reason instanceof Error ? reason.stack ?? reason.message : String(reason)}`)
})

app.disableHardwareAcceleration()

const gotLock = app.requestSingleInstanceLock()
log(`singleInstanceLock=${gotLock}`)

if (!gotLock) {
  app.quit()
} else {
  let petWindow: BrowserWindow | undefined
  let observer: ObserverWatcher | undefined

  /** The window's bottom-left corner, the corner scaling keeps fixed. */
  const savePosition = (): void => {
    try {
      if (petWindow === undefined || petWindow.isDestroyed()) return
      const position = petWindow.getPosition()
      const size = petWindow.getSize()
      writeAppState(
        join(app.getPath('appData'), APP_DIR_NAME),
        { pet: { x: position[0] ?? 0, bottomY: (position[1] ?? 0) + (size[1] ?? 0) } },
        error => { log(`position save failed: ${error instanceof Error ? error.message : String(error)}`) },
      )
    } catch (error) {
      log(`position save failed: ${error instanceof Error ? error.message : String(error)}`)
    }
  }
  let observerSettings: ObserverSettings | undefined
  let tray: Tray | undefined
  let quotaWindow: BrowserWindow | undefined
  let quotaSummary = '知乎额度：未知'
  let hotkeyFailures: string[] = []

  app.on('second-instance', () => {
    if (petWindow === undefined) return
    petWindow.show()
    petWindow.focus()
  })

  app.whenReady().then(async () => {
    log('app ready')
    const userData = join(app.getPath('appData'), APP_DIR_NAME)
    try {
      mkdirSync(userData, { recursive: true })
    } catch {
      // A read-only profile still lets the app start with defaults.
    }
    const rawConfig = safeRawConfig(userData)
    const zhihuCliHome = resolveZhihuCliHome(rawConfig, userData)
    if (zhihuCliHome === undefined) log('zhihu cli not found; set it in the settings card')
    else log(`zhihu cli home: ${zhihuCliHome}`)

    // Measured when a request is built, not here: the window does not exist yet.
    let petWindowForPlacement: BrowserWindow | undefined

    /** Where the pet sits, in words. Never throws: a failed screen read costs nothing. */
    const describePetPlacement = (): string => {
      try {
        const target = petWindowForPlacement
        if (target === undefined || target.isDestroyed()) return ''
        const sprite = spriteRect(target.getBounds(), (target.getSize()[0] ?? BASE_WIDTH) / BASE_WIDTH)
        const display = screen.getDisplayMatching(sprite)
        const info = getForeground()
        // Clicking the pet makes it the foreground window; reporting that would
        // make every conversation say "the active window is you".
        let rect: Rect | null = null
        if (info !== null && info.pid !== process.pid && info.rect !== undefined) {
          // Only this conversion may fail; losing it costs the relation, not the
          // whole description, so it must not reach the catch below.
          try {
            rect = screen.screenToDipRect(null, info.rect)
          } catch {
            rect = null
          }
        }
        const foreground = rect === null ? null : { rect }
        return describePlacement({
          sprite,
          display: {
            bounds: display.bounds,
            workArea: display.workArea,
            isPrimary: screen.getPrimaryDisplay().id === display.id,
            hasTaskbarBelow: display.workArea.y + display.workArea.height < display.bounds.y + display.bounds.height,
          },
          foreground,
        })
      } catch {
        // An empty string is the signal; logging every turn would fill startup.log
        // when a screen read is permanently broken.
        return ''
      }
    }

    /** The real service, which also owns memory; absent when config.json has no key. */
    let memoryService: ZhiHuddyService | undefined
    let service: ChatService | undefined
    let serviceReady = false
    try {
      const config = loadConfig(userData)
      const storedSession = readAppState(userData).sessionId
      memoryService = new ZhiHuddyService({
        apiKey: config.apiKey,
        dataDir: userData,
        ...(config.baseUrl === undefined ? {} : { baseUrl: config.baseUrl }),
        ...(config.model === undefined ? {} : { model: config.model }),
        ...(config.maxSteps === undefined ? {} : { maxSteps: config.maxSteps }),
        ...(zhihuCliHome === undefined ? {} : { zhihuCliHome }),
        ...(storedSession === undefined ? {} : { sessionId: storedSession }),
        positionProvider: describePetPlacement,
        memory: resolveMemoryOptions(rawConfig.memory),
      })
      service = memoryService
      serviceReady = true
      log('service ready')
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error)
      log(`config error: ${message}`)
      service = { chat: async () => { throw new Error(message) } }
    }

    // Cards talk to the CLI directly; they do not need the chat service to be
    // configured, so a missing API key still leaves search working.
    const gateway = createGateway(zhihuCliHome)
    const hotCache = new HotTopicCache({
      fetchTopics: async () => {
        const result = await gateway.call(['hot', '--limit=30'])
        return result.ok ? mapHotTopics(result.data) : []
      },
    })
    const cardService = new CardService({ gateway, hot: hotCache })

    const initialScale = clampScale(rawConfig.uiScale)
    let guideWindow: BrowserWindow | null = null
    let settingsWindow: BrowserWindow | null = null
    const window = createPetWindow({
      preloadPath: join(__dirname, 'preload.js'),
      rendererPath: join(__dirname, 'renderer', 'index.html'),
    })
    petWindow = window
    petWindowForPlacement = window
    if (initialScale !== 1) applyScale(window, initialScale)
    // Electron reports positions in the display's logical pixels while the OS
    // places the window in physical ones, so the intended spot is re-applied
    // through the display's own scale factor and then read back.
    const display = screen.getPrimaryDisplay()
    const ratio = display.scaleFactor
    const area = display.workArea
    const wantX = Math.round(area.x + START_INSET_X * ratio)
    const wantY = Math.round(area.y + (area.height - BASE_HEIGHT - START_INSET_Y) * ratio)
    window.setPosition(wantX, wantY)
    const placed = window.getPosition()
    log(`pet placed at (${String(placed[0])},${String(placed[1])}) scaleFactor=${String(ratio)} wanted=(${String(wantX)},${String(wantY)})`)
    // Loading the page resets the zoom factor, so it is applied once more after
    // the renderer is ready.
    window.webContents.on('did-finish-load', () => { applyScale(window, initialScale) })

    // Restored after scaling, because scaling keeps the bottom-left corner: the
    // saved corner is the only thing that survives a change of size. The sprite,
    // not the corner, decides whether the position is usable.
    const restore = resolveRestore({
      saved: readAppState(userData).pet,
      displays: screen.getAllDisplays().map(display => display.bounds),
      windowHeight: window.getSize()[1] ?? 0,
      scale: (window.getSize()[0] ?? BASE_WIDTH) / BASE_WIDTH,
    })
    if (restore !== null) {
      window.setPosition(restore.x, restore.y)
      log(`position restored to ${restore.x},${restore.y}`)
    } else if (readAppState(userData).pet !== undefined) {
      log('saved position no longer shows the pet; using the default')
    }

    const handleChat = createChatHandler({
      service: service as ChatService,
      emit: state => {
        if (!window.isDestroyed()) window.webContents.send(CHANNELS.petState, state)
      },
    })
    ipcMain.handle(CHANNELS.chatSend, (_event, text: unknown) =>
      handleChat(typeof text === 'string' ? text : ''))

    // Dragging is explicit: a CSS drag region swallows clicks, and the renderer
    // needs the movement anyway to pick a walk cycle.
    // Movement is applied as increments. Recomputing an absolute position from
    // the cursor on every event lets rounding and DPI scaling accumulate into a
    // steady drift, which is what made the pet slide away while held.
    let dragging = false
    ipcMain.on(CHANNELS.dragStart, event => {
      if (BrowserWindow.fromWebContents(event.sender) === null) return
      dragging = true
    })
    ipcMain.on(CHANNELS.dragMove, (event, dx: unknown, dy: unknown) => {
      const target = BrowserWindow.fromWebContents(event.sender)
      if (target === null || !dragging) return
      if (typeof dx !== 'number' || typeof dy !== 'number') return
      if (dx === 0 && dy === 0) return
      const position = target.getPosition()
      target.setPosition(
        Math.round((position[0] ?? 0) + dx),
        Math.round((position[1] ?? 0) + dy),
      )
    })
    ipcMain.on(CHANNELS.dragEnd, () => { dragging = false; savePosition() })
    // The resize handle drags continuously, so the scale is applied on every
    // move and written to disk only when the drag ends.
    ipcMain.on(CHANNELS.scaleSet, (_event, payload: unknown) => {
      const patch = typeof payload === 'object' && payload !== null ? payload as Record<string, unknown> : {}
      const scale = clampScale(patch.scale)
      applyScale(window, scale)
      if (patch.persist === true) {
        try {
          writeSettings(userData, { uiScale: scale })
        } catch (error) {
          log(`scale save failed: ${error instanceof Error ? error.message : String(error)}`)
        }
        savePosition()
      }
    })

    /**
     * The walkthrough lives in its own window: the pet window never changes
     * size, so the pet keeps working while the guide is open.
     */
    const openGuide = (): void => {
      if (guideWindow !== null && !guideWindow.isDestroyed()) {
        guideWindow.focus()
        return
      }
      guideWindow = createGuideWindow({
        preloadPath: join(__dirname, 'preload.js'),
        rendererPath: join(__dirname, 'guide', 'guide.html'),
      })
      guideWindow.on('closed', () => { guideWindow = null })
      log('guide window opened')
    }

    const closeGuide = (): void => {
      if (guideWindow !== null && !guideWindow.isDestroyed()) guideWindow.close()
      guideWindow = null
      try {
        writeSettings(userData, { guideSeen: true })
      } catch (error) {
        log(`guide save failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    ipcMain.on(CHANNELS.guideDone, closeGuide)
    ipcMain.on(CHANNELS.openGuide, openGuide)

    /**
     * Settings get their own window too, so the card can be dragged anywhere
     * without dragging the pet along with it.
     */
    const openSettings = (): void => {
      if (settingsWindow !== null && !settingsWindow.isDestroyed()) {
        settingsWindow.focus()
        return
      }
      settingsWindow = createSettingsWindow({
        preloadPath: join(__dirname, 'preload.js'),
        rendererPath: join(__dirname, 'settings', 'settings.html'),
      })
      settingsWindow.on('closed', () => { settingsWindow = null })
      log('settings window opened')
    }

    const closeSettings = (): void => {
      if (settingsWindow !== null && !settingsWindow.isDestroyed()) settingsWindow.close()
      settingsWindow = null
    }

    ipcMain.on(CHANNELS.openSettings, openSettings)
    ipcMain.on(CHANNELS.closeSettings, closeSettings)

    // The Access Secret is handed to zhihu-cli over stdin and lands in the OS
    // credential store; it is never written to config.json.
    ipcMain.handle(CHANNELS.zhihuAuthStatus, async () => {
      if (zhihuCliHome === undefined) return { configured: false, error: '未找到知乎 CLI' }
      return readAuthStatus(zhihuCliHome)
    })

    ipcMain.handle(CHANNELS.zhihuAuthSet, async (_event, secret: unknown) => {
      if (typeof secret !== 'string') return { ok: false, error: '密钥格式不对' }
      if (zhihuCliHome === undefined) return { ok: false, error: '未找到知乎 CLI' }
      const result = await setAccessSecret(zhihuCliHome, secret)
      // Only the outcome is logged; the secret itself never reaches the log.
      log(`zhihu auth set: ok=${String(result.ok)}`)
      return result
    })

    // A fresh install has no config at all, so the walkthrough runs once.
    const seenAtStart = readSettings(userData).guideSeen
    log(`guide check: guideSeen=${String(seenAtStart)} path=${join(userData, 'config.json')}`)
    if (seenAtStart !== true) {
      window.webContents.once('did-finish-load', () => { openGuide() })
    }

    ipcMain.handle(CHANNELS.settingsRead, () => readSettings(userData))

    // The card asks the vendor what it can serve, so the model field is a pick
    // from a real list instead of a name the user has to remember.
    ipcMain.handle(CHANNELS.settingsModels, async (_event, payload: unknown) => {
      const patch = typeof payload === 'object' && payload !== null ? payload as Record<string, unknown> : {}
      // The stored settings are re-read here: rawConfig is the snapshot taken at
      // launch, so a key saved since then would still be missing and the vendor
      // would answer 401.
      const stored = readSettings(userData)
      const baseUrl = typeof patch.baseUrl === 'string' && patch.baseUrl.trim() !== ''
        ? patch.baseUrl
        : stored.baseUrl
      const typedKey = typeof patch.apiKey === 'string' ? patch.apiKey.trim() : ''
      const apiKey = typedKey !== '' ? typedKey : text(readRawConfig(userData).apiKey) ?? ''
      return listModels({ baseUrl, apiKey })
    })
    ipcMain.handle(CHANNELS.settingsWrite, (_event, patch: unknown) => {
      if (typeof patch !== 'object' || patch === null) return readSettings(userData)
      try {
        const saved = writeSettings(userData, patch as Parameters<typeof writeSettings>[1])
        log('settings saved')
        return saved
      } catch (error) {
        log(`settings save failed: ${error instanceof Error ? error.message : String(error)}`)
        return readSettings(userData)
      }
    })

    // Restart is a full relaunch: it reloads config.json, which is the point of
    // the button, since saving settings does not re-read the file in place.
    ipcMain.on(CHANNELS.restart, () => {
      log('restart requested')
      // app.exit() does not emit before-quit, so this is the last chance to save.
      savePosition()
      app.relaunch()
      app.exit(0)
    })

    ipcMain.on(CHANNELS.uiAction, (_event, action: unknown) => {
      if (typeof action !== 'string') return
      switch (action) {
        case 'search': void requestCard('sources'); break
        case 'hot': void requestCard('hot'); break
        case 'quick-sources': void requestQuick('sources'); break
        case 'quick-hot': void requestQuick('hot'); break
        case 'observe': void observeNow(); break
        case 'quota': void openQuotaWindow(); break
        case 'settings': openSettings(); break
        default: break
      }
    })
    ipcMain.on(CHANNELS.pointerTrace, (_event, message: unknown) => {
      if (typeof message === 'string') log(`pointer ${message}`)
    })

    ipcMain.handle(CHANNELS.openExternal, (_event, url: unknown) => {
      if (typeof url === 'string' && /^https?:\/\//u.test(url)) void shell.openExternal(url)
    })

    const send = (channel: string, payload: unknown): void => {
      if (!window.isDestroyed()) window.webContents.send(channel, payload)
    }

    /** Copies the selection itself, so the gesture is select-then-click. */
    const captureQuery = async (): Promise<string | null> => captureSelection({
      read: () => clipboard.readText(),
      copy: copySelectionKeystroke,
      wait: ms => new Promise(resolve => setTimeout(resolve, ms)),
    })

    const requestCard = async (tab: CardTab): Promise<void> => {
      const query = await captureQuery()
      if (query === null) {
        const outcome: CardOutcome = {
          ok: false,
          message: tab === 'hot' ? '先选中一段文字，再按有梗快捷键' : '先选中一段文字，再按知乎检索快捷键',
        }
        send(CHANNELS.cardResult, outcome)
        return
      }
      try {
        const card = await cardService.build(query)
        send(CHANNELS.cardResult, { ok: true, card, tab })
      } catch (error) {
        const outcome: CardOutcome = {
          ok: false,
          message: error instanceof Error ? error.message : String(error),
        }
        send(CHANNELS.cardResult, outcome)
      }
    }

    /**
     * The hover chips answer in the bubble: one glanceable sentence instead of a
     * card, so the pet stays small and the result does not cover the window.
     */
    const requestQuick = async (tab: CardTab): Promise<void> => {
      send(CHANNELS.quickResult, tab === 'hot' ? '看看热榜…' : '查一下知乎…')
      const query = await captureQuery()
      if (query === null) {
        send(CHANNELS.quickResult, '先选中一段文字，再把鼠标放到我身上。')
        return
      }
      try {
        send(CHANNELS.quickResult, summarizeCard(await cardService.build(query), tab))
      } catch (error) {
        send(CHANNELS.quickResult, error instanceof Error ? error.message : String(error))
      }
    }

    const SILENT = 'SILENT'

    /**
     * Asks the model whether this moment is worth a sentence. The observer only
     * decides *when* to look; the model decides whether to speak, so a boring
     * window costs one cheap call and produces nothing.
     */
    const maybeSpeak = async (info: ForegroundInfo): Promise<void> => {
      if (!serviceReady) return
      const focused = await getFocusedElement()
      // The model gets the same friendly wording the bubble uses.
      const lines = [`正在使用：${appLabel(info.process)}`, `窗口：${info.title}`]
      if (focused !== null) {
        const focus = focused.name === undefined
          ? controlLabel(focused.controlType)
          : `${controlLabel(focused.controlType)} ${focused.name}`
        lines.push(`焦点控件：${focus}`)
      }
      const prompt = [
        '（系统观察，不是用户在说话）',
        ...lines,
        '',
        '如果此刻主动说一句话对用户有帮助，就只输出那一句话，不超过 40 字。',
        `如果没什么值得说的，只输出 ${SILENT}。`,
      ].join('\n')

      try {
        // The observer's own session: screen activity must never enter the user's history.
        const result = await (service as ChatService).chat(prompt, { onState: () => {}, sessionId: OBSERVER_SESSION })
        const reply = result.reply.trim()
        if (reply.length === 0 || reply.includes(SILENT)) return
        send(CHANNELS.proactiveSay, reply)
      } catch (error) {
        log(`proactive speech failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    const observeNow = async (): Promise<void> => {
      // Answer the click immediately, then replace it with what was found.
      send(CHANNELS.observeResult, OBSERVE_LEAD_IN)
      const info = getForeground()
      const focused = await getFocusedElement()
      if (focused === null) log(`uia bridge returned nothing (bridge=${resolveBridgePath()})`)
      send(CHANNELS.observeResult, describeActivity(info, focused))
    }

    const storedHotkeys = typeof rawConfig.hotkeys === 'object' && rawConfig.hotkeys !== null && !Array.isArray(rawConfig.hotkeys)
      ? Object.fromEntries(
          Object.entries(rawConfig.hotkeys as Record<string, unknown>)
            .filter((entry): entry is [string, string] => typeof entry[1] === 'string'),
        )
      : {}
    const report = registerHotkeys(
      (accelerator, handler) => globalShortcut.register(accelerator, handler),
      {
        'search-selection': () => { void requestCard('sources') },
        'hot-selection': () => { void requestCard('hot') },
        'observe-now': () => { void observeNow() },
        'toggle-pet': () => { if (window.isVisible()) window.hide(); else window.show() },
        'preview': () => { void runPreview() },
      },
      resolveHotkeys(storedHotkeys),
    )
    log(`hotkeys registered: ${report.registered.map(action => `${action}=${report.bound[action] ?? '?'}`).join(',')}`)
    hotkeyFailures = report.failed.map(entry => entry.accelerator)
    if (hotkeyFailures.length > 0) {
      log(`hotkeys failed: ${hotkeyFailures.join(',')}`)
    }

    const startObserver = (): void => {
      if (observerSettings === undefined) return
      observer = new ObserverWatcher({
        getForeground,
        settings: observerSettings,
        onActivity: info => {
          log(`observed ${info.process} — ${info.title}`)
          void maybeSpeak(info)
        },
      })
      observer.start()
      log(`observer started temperament=${observerSettings.temperament} tick=${observerSettings.intervalMs}ms`)
    }

    const stopObserver = (): void => {
      observer?.stop()
      observer = undefined
      log('observer stopped')
    }

    const refreshQuota = async (): Promise<void> => {
      try {
        const rows = toQuotaRows(await gateway.readQuota())
        quotaSummary = summariseQuota(rows)
      } catch (error) {
        quotaSummary = '知乎额度：读取失败'
        log(`quota read failed: ${error instanceof Error ? error.message : String(error)}`)
      }
    }

    const openQuotaWindow = async (): Promise<void> => {
      let rows: unknown[] = []
      try {
        rows = toQuotaRows(await gateway.readQuota())
      } catch (error) {
        log(`quota read failed: ${error instanceof Error ? error.message : String(error)}`)
      }
      if (quotaWindow !== undefined && !quotaWindow.isDestroyed()) {
        quotaWindow.focus()
        quotaWindow.webContents.reload()
        return
      }
      quotaWindow = new BrowserWindow({
        width: 340,
        height: 420,
        resizable: false,
        minimizable: false,
        maximizable: false,
        title: '知乎额度',
        autoHideMenuBar: true,
        webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
      })
      const payload = encodeURIComponent(JSON.stringify(rows))
      await quotaWindow.loadFile(join(__dirname, 'quota', 'quota.html'), { hash: payload })
      quotaWindow.on('closed', () => { quotaWindow = undefined })
    }

    const PREVIEW_ORDER = [
      'idle', 'walk-right', 'walk-left', 'wave', 'headpat', 'failed', 'waiting',
      'working', 'thinking', 'sleeping', 'drinking', 'sparkle', 'dragged', 'talking',
    ]

    /** Shows every animation in turn, so the art can be reviewed without a model. */
    const runPreview = async (): Promise<void> => {
      const perRow = 1400
      for (const state of PREVIEW_ORDER) {
        send(CHANNELS.preview, state)
        await new Promise(resolve => setTimeout(resolve, perRow))
      }
      send(CHANNELS.preview, 'idle')
    }

    /** Reveals the config file, for someone who would rather edit it by hand. */
    const revealConfigFile = (): void => {
      const path = join(userData, 'config.json')
      if (!existsSync(path)) {
        try {
          writeFileSync(path, JSON.stringify({ observer: { enabled: false } }, null, 2), 'utf8')
        } catch (error) {
          log(`settings create failed: ${error instanceof Error ? error.message : String(error)}`)
          return
        }
      }
      shell.showItemInFolder(path)
    }

    const buildMenu = (): Menu => Menu.buildFromTemplate(
      buildTrayMenu({
        petVisible: window.isVisible(),
        observerEnabled: observer?.running === true,
        launchAtLogin: app.getLoginItemSettings().openAtLogin,
        hotkeyFailures,
        quotaSummary,
        hotkeyHints: report.bound,
      }).map(item => {
        if (item.type === 'separator') return { type: 'separator' as const }
        const onClick = (): void => {
          switch (item.id) {
            case 'toggle-pet':
              if (window.isVisible()) window.hide()
              else window.show()
              refreshTray()
              break
            case 'search-selection': void requestCard('sources'); break
            case 'hot-selection': void requestCard('hot'); break
            case 'observe-now': void observeNow(); break
            case 'toggle-observer':
              if (observer?.running === true) stopObserver()
              else startObserver()
              refreshTray()
              break
            case 'preview': void runPreview(); break
            case 'settings': openSettings(); break
            case 'config': revealConfigFile(); break
            case 'guide': openGuide(); break
            case 'new-chat': {
              if (memoryService === undefined) break
              const id = memoryService.newSession()
              writeAppState(userData, { sessionId: id })
              log(`new chat: ${id}`)
              break
            }
            case 'show-memory': {
              if (memoryService === undefined) break
              const path = memoryService.memoryPath()
              try {
                if (!existsSync(path)) writeFileSync(path, '{"items":[]}\n', 'utf8')
                void shell.openPath(path).then(error => { if (error !== '') log(`open memory failed: ${error}`) })
              } catch (error) {
                log(`open memory failed: ${error instanceof Error ? error.message : String(error)}`)
              }
              break
            }
            case 'clear-memory': {
              if (memoryService === undefined) break
              void (async () => {
                const choice = await dialog.showMessageBox({
                  type: 'warning',
                  buttons: ['取消', '清空'],
                  defaultId: 0,
                  message: '清空记忆',
                  detail: '会删除全部对话历史与长期记忆，桌宠的位置不变。',
                })
                if (choice.response !== 1) return
                const cleared = await memoryService.clearMemory()
                if (!cleared) {
                  send(CHANNELS.proactiveSay, '还在回答上一个问题，稍等一下')
                  return
                }
                writeAppState(userData, { sessionId: 'desktop' })
                log('memory cleared')
              })()
              break
            }
            case 'restart': app.relaunch(); app.exit(0); break
            case 'quota': void openQuotaWindow(); break
            case 'launch-at-login': {
              const enabled = app.getLoginItemSettings().openAtLogin
              app.setLoginItemSettings({ openAtLogin: !enabled })
              refreshTray()
              break
            }
            case 'quit': app.quit(); break
            default: break
          }
        }
        if (item.type === 'checkbox') {
          return { label: item.label, type: 'checkbox' as const, checked: item.checked === true, click: onClick }
        }
        return { label: item.label, type: 'normal' as const, click: onClick }
      }),
    )

    const refreshTray = (): void => {
      if (tray === undefined) return
      tray.setToolTip(quotaSummary)
      tray.setContextMenu(buildMenu())
    }

    try {
      observerSettings = parseObserverConfig(rawConfig.observer) ?? undefined
      if (observerSettings === undefined) {
        log('observer disabled')
      } else {
        startObserver()
      }
    } catch (error) {
      // The observer is optional: a bad block must never stop the pet from starting.
      log(`observer failed to start: ${error instanceof Error ? error.message : String(error)}`)
    }

    try {
      const icon = nativeImage.createFromPath(join(__dirname, 'renderer', 'assets', 'tray-32.png'))
      tray = new Tray(icon)
      tray.setToolTip(quotaSummary)
      tray.setContextMenu(buildMenu())
      tray.on('click', () => {
        if (window.isVisible()) window.hide()
        else window.show()
        refreshTray()
      })
      log('tray ready')
    } catch (error) {
      // A failed tray must not take the pet down; the hotkeys still work.
      log(`tray failed: ${error instanceof Error ? error.message : String(error)}`)
    }

    void refreshQuota().then(() => { refreshTray() })
    const quotaTimer = setInterval(() => { void refreshQuota().then(() => { refreshTray() }) }, 300_000)
    quotaTimer.unref()

    window.on('closed', () => { log('window closed') })
    log('url loaded, visible=' + String(window.isVisible()))
  }).catch((error: unknown) => {
    log(`startup failed: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
    app.quit()
  })

  app.on('window-all-closed', () => { log('window-all-closed (staying alive)') })
  app.on('before-quit', () => {
    // The window is still alive here, so this is the last chance to record where it sits.
    savePosition()
    observer?.stop()
    tray?.destroy()
    globalShortcut.unregisterAll()
    log('before-quit')
  })
}

/**
 * A missing zhihu-cli must degrade to a readable card notice, never to a failed
 * start: chat and the observer do not depend on it.
 */
function createGateway(zhihuCliHome: string | undefined): ZhihuCliGateway {
  try {
    return new ZhihuCliGateway(zhihuCliHome === undefined ? {} : { homeDir: zhihuCliHome })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    log(`zhihu cli unavailable: ${message}`)
    return {
      call: async () => ({ ok: false as const, error: { code: 'CLI_NOT_CONFIGURED', message } }),
      readQuota: async () => [],
    } as unknown as ZhihuCliGateway
  }
}

/** Electron returns a string on some versions and a promise on others. */
async function readClipboardText(): Promise<string> {
  const value: unknown = clipboard.readText()
  return typeof value === 'string' ? value : await (value as Promise<string>)
}

function safeRawConfig(userData: string): Record<string, unknown> {
  try {
    return readConfigFile(userData)
  } catch (error) {
    log(`config unreadable: ${error instanceof Error ? error.message : String(error)}`)
    return {}
  }
}

/**
 * Resolves the zhihu-cli home: config first, then the environment, then the copy
 * that ships beside the app. Returns undefined when none of them exist, which
 * leaves the gateway to report its own error.
 */
function resolveZhihuCliHome(raw: Record<string, unknown>, userDataDir: string): string | undefined {
  // app.getAppPath() points at app.asar once packaged, so the directory holding
  // the executable is the only reliable anchor for a copy shipped alongside it.
  const appPath = dirname(process.execPath)
  return locateZhihuCli({
    configured: text(raw.zhihuCliHome) ?? text(process.env.ZHIHU_CLI_HOME),
    appPath,
    userData: userDataDir,
  })
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}
