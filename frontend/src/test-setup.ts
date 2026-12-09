import { afterEach } from 'vitest'
import { cleanup } from '@testing-library/react'
afterEach(cleanup)
// jsdom does not implement object URLs for media elements.
URL.createObjectURL = () => 'blob:test-audio'
URL.revokeObjectURL = () => {}
