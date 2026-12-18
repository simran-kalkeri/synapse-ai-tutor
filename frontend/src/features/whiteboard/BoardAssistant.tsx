import { useEffect, useRef, useState } from 'react'
import ReactMarkdown from 'react-markdown'
import { Sparkles, X } from 'lucide-react'
import { streamSSE } from '@/lib/sse'
import { useUIStore } from '@/store/uiStore'

export interface BoardShapes {
  path: number
  rect: number
  circle: number
}

interface Props {
  /** Text written on the board, in reading order. */
  notes: string[]
  shapes: BoardShapes
  onClose: () => void
}

/** Side panel that asks the tutor about the text on the whiteboard and streams the answer. */
export default function BoardAssistant({ notes, shapes, onClose }: Props) {
  const { currentTopic, provider } = useUIStore()
  const topic = currentTopic || 'General'
  const [question, setQuestion] = useState('')
  const [answer, setAnswer] = useState('')
  const [asking, setAsking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const stopRef = useRef<(() => void) | null>(null)

  // Stop any answer still streaming when the panel closes
  useEffect(() => () => stopRef.current?.(), [])

  const ask = async () => {
    if (asking) return
    setAnswer('')
    setError(null)
    setAsking(true)
    let text = ''
    stopRef.current = await streamSSE('/api/v1/tutor/board', {
      topic,
      question: question.trim(),
      notes,
      shapes,
      ...(provider ? { provider } : {}),
    }, {
      onChunk: (piece) => { text += piece; setAnswer(text) },
      onDone: () => setAsking(false),
      onError: (err) => { setError(err); setAsking(false) },
    })
  }

  const stop = () => {
    stopRef.current?.()
    stopRef.current = null
    setAsking(false)
  }

  const drawn = shapes.path + shapes.rect + shapes.circle

  return (
    <aside
      aria-label="Ask about your board"
      style={{
        width: 'min(380px, 100%)', flexShrink: 0, display: 'flex', flexDirection: 'column',
        borderLeft: '1px solid var(--border-subtle)', background: 'var(--bg-elevated)', minHeight: 0,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '14px 18px', borderBottom: '1px solid var(--border-subtle)' }}>
        <Sparkles size={16} color="var(--primary)" />
        <span style={{ fontWeight: 600, fontSize: 14, color: 'var(--text-primary)', flex: 1 }}>Ask about your board</span>
        <button
          type="button" onClick={onClose} aria-label="Close"
          style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', display: 'flex', padding: 4 }}
        >
          <X size={16} />
        </button>
      </div>

      <div style={{ padding: '14px 18px', display: 'flex', flexDirection: 'column', gap: 12, borderBottom: '1px solid var(--border-subtle)' }}>
        <p style={{ margin: 0, fontSize: 12.5, lineHeight: 1.5, color: 'var(--text-secondary)' }}>
          {notes.length === 0
            ? 'There’s no text on the board yet. Synapse reads text, not drawings, so use the Text tool to write what you want checked.'
            : `Synapse reads the ${notes.length} text ${notes.length === 1 ? 'note' : 'notes'} on your board.`}
          {drawn > 0 && ' It can’t see drawings, so label anything you want it to check.'}
        </p>

        {notes.length > 0 && (
          <ol style={{ margin: 0, paddingLeft: 18, maxHeight: 110, overflowY: 'auto', fontSize: 12.5, color: 'var(--text-primary)', lineHeight: 1.45 }}>
            {notes.map((n, i) => (
              <li key={i} style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n}</li>
            ))}
          </ol>
        )}

        <label htmlFor="board-question" style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-secondary)' }}>
          Your question
        </label>
        <textarea
          id="board-question"
          value={question}
          onChange={e => setQuestion(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); ask() } }}
          placeholder="Leave blank to have your board reviewed"
          rows={3}
          maxLength={2000}
          style={{
            resize: 'vertical', padding: '8px 10px', borderRadius: 10, fontSize: 13.5, lineHeight: 1.45,
            border: '1px solid var(--border)', background: 'var(--bg-base)', color: 'var(--text-primary)',
            fontFamily: 'Inter, sans-serif', outline: 'none',
          }}
        />
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button" onClick={ask} disabled={asking}
            style={{
              flex: 1, padding: '8px 14px', borderRadius: 10, border: 'none', fontSize: 13, fontWeight: 600,
              background: asking ? 'var(--bg-hover)' : 'var(--primary)', color: asking ? 'var(--text-muted)' : '#fff',
              cursor: asking ? 'default' : 'pointer',
            }}
          >
            {asking ? 'Answering…' : 'Ask'}
          </button>
          {asking && (
            <button
              type="button" onClick={stop}
              style={{
                padding: '8px 14px', borderRadius: 10, fontSize: 13, fontWeight: 500, cursor: 'pointer',
                border: '1px solid var(--border-subtle)', background: 'var(--bg-surface)', color: 'var(--text-primary)',
              }}
            >
              Stop
            </button>
          )}
        </div>
      </div>

      <div aria-live="polite" className="markdown-content" style={{ flex: 1, overflowY: 'auto', padding: '14px 18px', fontSize: 14, lineHeight: 1.6, color: 'var(--text-primary)' }}>
        {error && <p style={{ margin: 0, color: 'var(--danger)' }}>Couldn’t get an answer: {error}</p>}
        {!error && answer && <ReactMarkdown>{answer}</ReactMarkdown>}
        {!error && !answer && !asking && (
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13 }}>The answer appears here as Synapse writes it.</p>
        )}
      </div>
    </aside>
  )
}
