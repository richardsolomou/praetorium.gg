import { vi } from 'vitest'

// A mock or value another file left in one of our modules can't reach the next file; packages stay loaded, which is what makes
// sharing the worker fast.
vi.resetModules()
