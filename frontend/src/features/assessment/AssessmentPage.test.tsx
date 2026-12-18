import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { renderPage } from '@/test/utils'

const start = vi.fn()
const submit = vi.fn()
vi.mock('@/lib/api', () => ({
  assessmentApi: { start: (...a: unknown[]) => start(...a), submit: (...a: unknown[]) => submit(...a) },
}))

import AssessmentPage from './AssessmentPage'

const questions = [
  { id: 0, question: 'What does an embedding map?', options: ['Tokens to vectors', 'Vectors to tokens'], difficulty: 'easy', topic: 'Transformers' },
  { id: 1, question: 'Why scale dot products?', options: ['Speed', 'Keep softmax gradients usable'], difficulty: 'intermediate', topic: 'Transformers' },
  { id: 2, question: 'What does masking prevent?', options: ['Looking ahead', 'Overfitting'], difficulty: 'hard', topic: 'Transformers' },
]

describe('AssessmentPage', () => {
  it('runs an assessment from topic to results, showing mastery and gaps', async () => {
    start.mockResolvedValue({ data: { session_id: 'abc', topic: 'Transformers', questions } })
    submit.mockResolvedValue({
      data: {
        topic: 'Transformers', score: 19, max_score: 30, percentage: 63, level: 'Intermediate', mastery: 63,
        knowledge_gaps: ['Vectors & Embeddings', 'Sequence Modeling'], correct: 2, total: 3, mistakes: ['Why scale dot products?'],
      },
    })
    renderPage(<AssessmentPage />)

    await userEvent.click(screen.getByRole('button', { name: /^Transformers/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Start Assessment' }))
    expect(start).toHaveBeenCalledWith('Transformers')

    await userEvent.click(await screen.findByRole('button', { name: /Tokens to vectors/ }))
    await userEvent.click(screen.getByRole('button', { name: /Next/ }))
    await userEvent.click(await screen.findByRole('button', { name: /Speed/ }))
    await userEvent.click(screen.getByRole('button', { name: /Next/ }))
    expect(await screen.findByText('Question 3 of 3')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: /Looking ahead/ }))
    await userEvent.click(screen.getByRole('button', { name: /Submit/ }))

    expect(submit).toHaveBeenCalledWith({
      session_id: 'abc', topic: 'Transformers',
      answers: [
        { question_id: 0, selected_option: 0 },
        { question_id: 1, selected_option: 0 },
        { question_id: 2, selected_option: 0 },
      ],
    })
    expect(await screen.findByText('63%')).toBeInTheDocument()
    expect(screen.getByText('Intermediate Level')).toBeInTheDocument()
    expect(screen.getByText('Vectors & Embeddings')).toBeInTheDocument()
    expect(screen.getByText('Sequence Modeling')).toBeInTheDocument()
  })

  it('does not move on until an answer is picked', async () => {
    start.mockResolvedValue({ data: { session_id: 'abc', topic: 'GANs', questions } })
    renderPage(<AssessmentPage />)
    await userEvent.click(screen.getByRole('button', { name: /^GANs/ }))
    await userEvent.click(screen.getByRole('button', { name: 'Start Assessment' }))
    expect(await screen.findByRole('button', { name: /Next/ })).toBeDisabled()
  })
})
