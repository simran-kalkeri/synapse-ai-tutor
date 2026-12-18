import '@testing-library/jest-dom/vitest'
import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
import { MotionGlobalConfig } from 'framer-motion'

// Animations finish instantly so tests don't wait on them
MotionGlobalConfig.skipAnimations = true

// jsdom has no layout or canvas
Element.prototype.scrollIntoView = function scrollIntoView() {}
HTMLCanvasElement.prototype.getContext = (() => null) as typeof HTMLCanvasElement.prototype.getContext

afterEach(() => {
  cleanup()
  localStorage.clear()
})
