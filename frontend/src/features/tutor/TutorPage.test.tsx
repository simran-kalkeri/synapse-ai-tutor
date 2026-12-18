import { act, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeStream, renderPage } from '@/test/utils'
import { useUIStore } from '@/store/uiStore'

const stream = fakeStream()
vi.mock('@/lib/sse', () => ({ streamSSE: vi.fn((...args: Parameters<typeof stream.impl>) => stream.impl(...args)) }))
vi.mock('@/lib/api', () => ({
  default: { post: vi.fn() },
  voiceApi: {},
  ragApi: {},
  tutorApi: {
    providers: vi.fn().mockResolvedValue({
      data: {
        default: 'groq',
        providers: [
          { id: 'groq', label: 'Groq · Llama 3', available: true },
          { id: 'nvidia', label: 'NVIDIA NIM · Nemotron', available: true },
          { id: 'ollama', label: 'Ollama (local)', available: false },
        ],
      },
    }),
  },
}))

import TutorPage from './TutorPage'

async function ask(question: string) {
  const box = screen.getByPlaceholderText(/Ask about/)
  await userEvent.type(box, `${question}{Enter}`)
  return stream.calls[stream.calls.length - 1]
}

beforeEach(() => {
  stream.calls.length = 0
  useUIStore.setState({ currentTopic: 'Transformers', selectedLevel: 'Intermediate', provider: '' })
})

describe('TutorPage', () => {
  it('lists the server\'s models and disables the ones it hasn\'t set up', async () => {
    renderPage(<TutorPage />)
    const groq = await screen.findByRole('button', { name: 'Groq · Llama 3' })
    expect(groq).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: 'NVIDIA NIM · Nemotron' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Ollama (local)' })).toBeDisabled()
  })

  it('sends the question with the topic, level, explain mode and chosen model', async () => {
    renderPage(<TutorPage />)
    await screen.findByRole('button', { name: 'Groq · Llama 3' })

    const first = await ask('What is self-attention?')
    expect(first.path).toBe('/api/v1/agent/tutor')
    expect(first.body).toEqual({
      question: 'What is self-attention?', topic: 'Transformers', explain_mode: 'college',
      level: 'Intermediate', provider: 'groq',
    })
    act(() => first.options.onDone())

    await userEvent.click(screen.getByRole('button', { name: 'NVIDIA NIM · Nemotron' }))
    await userEvent.click(screen.getByRole('button', { name: /ELI5/ }))
    const second = await ask('Explain it again')
    expect(second.body).toMatchObject({ provider: 'nvidia', explain_mode: 'eli5' })
    expect(useUIStore.getState().provider).toBe('nvidia')  // remembered for next time
  })

  it('shows the answer as it streams, then its sources and the model that wrote it', async () => {
    renderPage(<TutorPage />)
    await screen.findByRole('button', { name: 'Groq · Llama 3' })
    const call = await ask('What is self-attention?')

    act(() => call.options.onChunk('## Explanation\nSelf-attention '))
    act(() => call.options.onChunk('compares every token.'))
    expect(screen.getByText(/compares every token\./)).toBeInTheDocument()

    act(() => {
      call.options.onSources?.([{ source: 'deep-learning.pdf', page: 42, text: '…' }])
      call.options.onMetadata?.({ provider: 'groq', requested_provider: 'groq', model: 'llama-3.1-8b-instant' })
      call.options.onDone()
    })
    expect(screen.getByText('Answered by Groq · Llama 3 (llama-3.1-8b-instant)')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Sources \(1\)/ })).toBeInTheDocument()
  })

  it('says when the chosen model didn\'t respond and another answered', async () => {
    renderPage(<TutorPage />)
    await screen.findByRole('button', { name: 'Groq · Llama 3' })
    const call = await ask('What is self-attention?')
    act(() => {
      call.options.onChunk('Answer')
      call.options.onMetadata?.({ provider: 'groq', requested_provider: 'nvidia', model: 'llama-3.3-70b-versatile' })
      call.options.onDone()
    })
    expect(screen.getByText(/NVIDIA NIM · Nemotron didn't respond, so Synapse switched\./)).toBeInTheDocument()
  })

  it('says when no model was reachable', async () => {
    renderPage(<TutorPage />)
    await screen.findByRole('button', { name: 'Groq · Llama 3' })
    const call = await ask('What is self-attention?')
    act(() => {
      call.options.onChunk('## Explanation\nTextbook passages…')
      call.options.onMetadata?.({ fallback_used: true })
      call.options.onDone()
    })
    expect(screen.getByText(/No model was reachable/)).toBeInTheDocument()
  })
})
