// These decide as they load, once per worker, whether they run in a browser, so load them before a test file can fake `window`.
import '@tanstack/react-query'
import '@tanstack/react-router'
import '@tanstack/react-table'
import '@tanstack/react-virtual'
import 'posthog-js'
