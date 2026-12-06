import type { CardData } from '../service/card-types.js'
import type { ChatFinishReason, ChatResult, PetState } from '../service/zhi-huddy-service.js'

export const CHANNELS = {
  chatSend: 'chat:send',
  petState: 'pet:state',
  cardResult: 'card:result',
  observeResult: 'observe:result',
  proactiveSay: 'proactive:say',
  openExternal: 'shell:open-external',
  dragStart: 'window:drag-start',
  dragMove: 'window:drag-move',
  dragEnd: 'window:drag-end',
  pointerTrace: 'debug:pointer',
  preview: 'pet:preview',
  uiAction: 'ui:action',
  openSettings: 'settings:open',
  openGuide: 'guide:open',
  guideDone: 'guide:done',
  closeSettings: 'settings:close',
  zhihuAuthStatus: 'zhihu:auth-status',
  zhihuAuthSet: 'zhihu:auth-set',
  settingsRead: 'settings:read',
  settingsWrite: 'settings:write',
  restart: 'app:restart',
  settingsModels: 'settings:models',
  quickResult: 'quick:result',
  scaleSet: 'ui:scale',
} as const

export type { CardData, ChatFinishReason, ChatResult, PetState }

/** What the renderer receives for one submitted prompt. Never a rejected promise. */
export type ChatOutcome =
  | { ok: true; reply: string; steps: number; finishReason: ChatFinishReason }
  | { ok: false; message: string }

/** Which half of the card the caller asked for. */
export type CardTab = 'sources' | 'hot'

/** Pushed from the main process when a hotkey or the tray asks for a card. */
export type CardOutcome =
  | { ok: true; card: CardData; tab?: CardTab }
  | { ok: false; message: string }
