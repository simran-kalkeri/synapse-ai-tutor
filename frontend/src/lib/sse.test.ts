import { afterEach, describe, expect, it, vi } from 'vitest'
import { streamSSE } from './sse'

function respond(parts: string[], init: { ok?: boolean; status?: number; statusText?: string } = {}) {
  const encoder = new TextEncoder()
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const part of parts) controller.enqueue(encoder.encode(part))
      controller.close()
    },
  })
  return { ok: init.ok ?? true, status: init.status ?? 200, statusText: init.statusText ?? 'OK', body }
}

function handlers() {
  return { onChunk: vi.fn(), onSources: vi.fn(), onMetadata: vi.fn(), onDone: vi.fn(), onError: vi.fn() }
}

afterEach(() => vi.unstubAllGlobals())

describe('streamSSE', () => {
  it('delivers chunks, sources and metadata in order, even when an event is split across reads', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond([
      'data: {"type":"chunk","content":"Self-"}\n\ndata: {"type":"chu',
      'nk","content":"attention"}\n\n',
      'data: {"type":"sources","sources":[{"source":"a.pdf","page":3}]}\n\n',
      'data: {"type":"metadata","metadata":{"provider":"groq"}}\n\ndata: {"type":"done"}\n\n',
    ])))
    const h = handlers()
    await streamSSE('/api/v1/agent/tutor', { question: 'q' }, h)
    await vi.waitFor(() => expect(h.onDone).toHaveBeenCalledTimes(1))

    expect(h.onChunk.mock.calls.map(c => c[0])).toEqual(['Self-', 'attention'])
    expect(h.onSources).toHaveBeenCalledWith([{ source: 'a.pdf', page: 3 }])
    expect(h.onMetadata).toHaveBeenCalledWith({ provider: 'groq' })
    expect(h.onError).not.toHaveBeenCalled()
  })

  it('sends the question as JSON with the stored access token', async () => {
    localStorage.setItem('synapse_access_token', 'test-token')
    const fetchMock = vi.fn().mockResolvedValue(respond(['data: {"type":"done"}\n\n']))
    vi.stubGlobal('fetch', fetchMock)
    await streamSSE('/api/v1/tutor/board', { notes: ['x'] }, handlers())

    const [url, init] = fetchMock.mock.calls[0]
    expect(url).toMatch(/\/api\/v1\/tutor\/board$/)
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body)).toEqual({ notes: ['x'] })
    expect(init.headers.Authorization).toBe('Bearer test-token')
  })

  it('reports an HTTP error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond([], { ok: false, status: 500, statusText: 'Server Error' })))
    const h = handlers()
    await streamSSE('/x', {}, h)
    expect(h.onError).toHaveBeenCalledWith('HTTP 500: Server Error')
    expect(h.onDone).not.toHaveBeenCalled()
  })

  it('reports an error event from the server', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(respond(['data: {"type":"error","content":"model offline"}\n\n'])))
    const h = handlers()
    await streamSSE('/x', {}, h)
    await vi.waitFor(() => expect(h.onError).toHaveBeenCalledWith('model offline'))
  })
})
