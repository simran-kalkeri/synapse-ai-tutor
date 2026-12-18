import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeStream, renderPage } from '@/test/utils'
import { useUIStore } from '@/store/uiStore'

const stream = fakeStream()
vi.mock('@/lib/sse', () => ({ streamSSE: vi.fn((...args: Parameters<typeof stream.impl>) => stream.impl(...args)) }))

import BoardAssistant from './BoardAssistant'
import WhiteboardPage from './WhiteboardPage'

const noShapes = { path: 0, rect: 0, circle: 0 }

beforeEach(() => {
  stream.calls.length = 0
  useUIStore.setState({ currentTopic: 'Neural Networks', provider: '' })
})

describe('BoardAssistant', () => {
  it('explains that it reads text, not drawings', () => {
    render(<BoardAssistant notes={[]} shapes={{ path: 3, rect: 1, circle: 0 }} onClose={() => {}} />)
    expect(screen.getByText(/no text on the board yet/)).toBeInTheDocument()
    expect(screen.getByText(/label anything you want it to check/)).toBeInTheDocument()
  })

  it('sends the notes, shapes, question and chosen model', async () => {
    useUIStore.setState({ provider: 'nvidia' })
    const notes = ['ReLU(x) = max(0, x)', 'sigmoid(x) = 1 / (1 + e^x)']
    render(<BoardAssistant notes={notes} shapes={{ path: 2, rect: 0, circle: 1 }} onClose={() => {}} />)

    expect(within(screen.getByRole('list')).getAllByRole('listitem').map(li => li.textContent)).toEqual(notes)
    await userEvent.type(screen.getByLabelText('Your question'), 'Is the sigmoid right?')
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }))

    expect(stream.calls[0].path).toBe('/api/v1/tutor/board')
    expect(stream.calls[0].body).toEqual({
      topic: 'Neural Networks', question: 'Is the sigmoid right?', notes,
      shapes: { path: 2, rect: 0, circle: 1 }, provider: 'nvidia',
    })
  })

  it('streams the answer, can be stopped, and shows errors', async () => {
    render(<BoardAssistant notes={['x']} shapes={noShapes} onClose={() => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Ask' }))
    const call = stream.calls[0]

    expect(screen.getByRole('button', { name: 'Answering…' })).toBeDisabled()
    act(() => call.options.onChunk('The exponent should be **negative**.'))
    expect(screen.getByText('negative').tagName).toBe('STRONG')

    await userEvent.click(screen.getByRole('button', { name: 'Stop' }))
    expect(call.stop).toHaveBeenCalled()
    expect(screen.getByRole('button', { name: 'Ask' })).toBeEnabled()

    await userEvent.click(screen.getByRole('button', { name: 'Ask' }))
    act(() => stream.calls[1].options.onError('HTTP 500: Server Error'))
    expect(screen.getByText('Couldn’t get an answer: HTTP 500: Server Error')).toBeInTheDocument()
  })

  it('closes', async () => {
    const onClose = vi.fn()
    render(<BoardAssistant notes={[]} shapes={noShapes} onClose={onClose} />)
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onClose).toHaveBeenCalled()
  })
})

describe('WhiteboardPage Ask AI', () => {
  async function write(canvas: HTMLCanvasElement, x: number, y: number, text: string) {
    fireEvent.mouseDown(canvas, { clientX: x, clientY: y })
    fireEvent.mouseUp(canvas, { clientX: x, clientY: y })
    const box = await screen.findByPlaceholderText('Type here…')
    await userEvent.type(box, `${text}{Enter}`)
  }

  it('sends the notes on the board in reading order', async () => {
    const { container } = renderPage(<WhiteboardPage />)
    const canvas = container.querySelector('canvas')!
    await userEvent.click(screen.getByRole('button', { name: 'Text' }))

    await write(canvas, 40, 300, 'bottom note')
    await write(canvas, 400, 80, 'top right')
    await write(canvas, 40, 85, 'top left')

    await userEvent.click(screen.getByRole('button', { name: /Ask AI/ }))
    const panel = screen.getByRole('complementary', { name: 'Ask about your board' })
    expect(within(panel).getAllByRole('listitem').map(li => li.textContent)).toEqual(['top left', 'top right', 'bottom note'])

    await userEvent.click(within(panel).getByRole('button', { name: 'Ask' }))
    expect(stream.calls[0].body).toMatchObject({ notes: ['top left', 'top right', 'bottom note'] })
  })
})
