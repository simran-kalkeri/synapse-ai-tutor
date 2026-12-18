import type { ReactElement } from 'react'
import { render } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router-dom'
import { vi } from 'vitest'
import type { SSEOptions } from '@/lib/sse'

/** Render inside the providers the app's pages expect. */
export function renderPage(ui: ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  )
}

export interface StreamCall {
  path: string
  body: Record<string, unknown>
  options: SSEOptions
  stop: ReturnType<typeof vi.fn>
}

/** A stand-in for streamSSE that records each call so a test can play the server's events. */
export function fakeStream() {
  const calls: StreamCall[] = []
  const impl = async (path: string, body: Record<string, unknown>, options: SSEOptions) => {
    const stop = vi.fn()
    calls.push({ path, body, options, stop })
    return stop
  }
  return { calls, impl }
}
