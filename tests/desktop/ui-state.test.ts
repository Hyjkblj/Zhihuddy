import { describe, expect, it } from 'vitest'
import { reduceUiState } from '../../src/desktop/renderer/state.js'

describe('reduceUiState', () => {
  it('starts thinking on submit', () => {
    expect(reduceUiState('idle', { type: 'submit' })).toBe('thinking')
  })

  it('follows the service states', () => {
    expect(reduceUiState('thinking', { type: 'state', state: 'tool' })).toBe('tool')
    expect(reduceUiState('tool', { type: 'state', state: 'speaking' })).toBe('speaking')
    expect(reduceUiState('speaking', { type: 'state', state: 'idle' })).toBe('idle')
  })

  it('ignores a second submit while a run is in flight', () => {
    expect(reduceUiState('thinking', { type: 'submit' })).toBe('thinking')
    expect(reduceUiState('tool', { type: 'submit' })).toBe('tool')
  })

  it('enters error on failure and can recover', () => {
    expect(reduceUiState('speaking', { type: 'failure', message: 'x' })).toBe('error')
    expect(reduceUiState('error', { type: 'submit' })).toBe('thinking')
  })
})
