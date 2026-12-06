import type { PetState } from './types.js'

export type UiMode = 'idle' | 'thinking' | 'tool' | 'speaking' | 'error'

export type UiEvent =
  | { type: 'submit' }
  | { type: 'state'; state: PetState }
  | { type: 'failure'; message: string }

/**
 * Pure UI state machine. Illegal transitions keep the current mode so a stray
 * event can never wedge the pet into a state it cannot leave.
 */
export function reduceUiState(current: UiMode, event: UiEvent): UiMode {
  switch (event.type) {
    case 'submit':
      return current === 'thinking' || current === 'tool' ? current : 'thinking'
    case 'failure':
      return 'error'
    case 'state':
      return fromPetState(event.state, current)
    default:
      return current
  }
}

function fromPetState(state: PetState, current: UiMode): UiMode {
  switch (state) {
    case 'idle':
      return 'idle'
    case 'thinking':
      return 'thinking'
    case 'tool':
      return 'tool'
    case 'speaking':
      return 'speaking'
    case 'error':
      return 'error'
    default:
      return current
  }
}
