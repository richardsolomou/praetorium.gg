import { vi } from 'vitest'

// Runs before each test file is imported: the file and every module of ours it reaches load again, so a mock or a value
// another file left in one can't reach it. Packages stay loaded in the worker, which is what makes sharing it fast.
vi.resetModules()
