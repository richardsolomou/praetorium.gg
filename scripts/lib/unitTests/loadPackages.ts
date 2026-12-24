// These decide as they load whether they run in a browser. They load once per worker, so load them before a test file
// that fakes `window` can, or the answer depends on which file ran first.
import '@tanstack/react-query'
import '@tanstack/react-router'
import '@tanstack/react-table'
import '@tanstack/react-virtual'
import 'posthog-js'
