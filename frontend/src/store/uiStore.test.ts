import { describe, expect, it } from 'vitest'
import { useUIStore } from './uiStore'

describe('uiStore', () => {
  it('remembers the chosen model across reloads', () => {
    useUIStore.getState().setProvider('nvidia')
    const saved = JSON.parse(localStorage.getItem('synapse-ui') ?? '{}')
    expect(saved.state.provider).toBe('nvidia')
  })
})
