import { isWatchCompanionAvailable, publishWatchBattle, subscribeWatchAvailability } from './src/watchCompanion'
import { battleActivityEnabled, showBattleActivity, subscribeBattleActivityEnabled } from './src/battleActivityNative'
import { homeWidgetAvailable, saveHomeWidget } from './src/homeWidget'
import { canGateBackSwipe, setBackSwipe, setScreenCover } from './src/webSwipe'
import { offlineReferenceDataScript, readOfflineReference, storeOfflineReference } from './src/offlineReferenceStorage'
import { readLocalState, storeLocalState } from './src/localStateStorage'
import { appSnapshotScript, storeAppSnapshot } from './src/appSnapshotStorage'
import { APP_URL } from './src/navigation'
import { StatusBar } from 'expo-status-bar'
import * as KeepAwake from 'expo-keep-awake'
import * as Notifications from 'expo-notifications'
import * as Print from 'expo-print'
import { printDocument } from './src/printing'
import * as WebBrowser from 'expo-web-browser'
import PostHog, { PostHogProvider, type PostHogOptions } from 'posthog-react-native'
import { useCallback, useEffect, useRef, useState } from 'react'
import { File, Paths } from 'expo-file-system'
import {
  Alert,
  Animated,
  AppState,
  BackHandler,
  Easing,
  Image,
  Linking,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { WebView, type WebViewProps } from 'react-native-webview'
import {
  appShellActivityChanged,
  appShellRenderChanged,
  appShellRenderState,
  authDeliveryDeferred,
  authDeliveryFailed,
  authDeliverySucceeded,
  authReceived,
  confirmWebLoadSucceeded,
  drainAppShell,
  initialAppShellState,
  initialAuthReceived,
  initialUrlReceived,
  rendererTerminated,
  warmUrlReceived,
  webLoadFailed,
  webLoadFinished,
  webNavigationStarted,
  webNavigationChanged,
  type AppShellCommand,
  type AppShellState,
} from './src/appShellState'
import { appStateChanged, initialAppLifecycle, WEB_RESUME_SCRIPT } from './src/lifecycle'
import { incomingLink, initialLaunch } from './src/initialLaunch'
import {
  NATIVE_BRIDGE_SCRIPT,
  nativeCapabilityScript,
  nativeAnswerScript,
  parseNativeActionRequest,
  type NativeActionRequest,
} from './src/nativeActions'
import { applicationNavigationScript, classifyNavigation, externalOpenStrategies, isMainFrameHttpError } from './src/navigation'
import {
  authSessionEnd,
  nativeAuthCompletionScript,
  nativeAuthConsumeScript,
  nativeAuthExchangeScript,
  nativeAuthStartUrl,
  parseNativeAuthCallback,
  parseNativeAuthRequest,
} from './src/nativeAuth'
import { nativeAuthAttempts } from './src/nativeAuthAttempts'
import { parsePendingNativeAuth, pendingNativeAuth, type PendingNativeAuth } from './src/pendingNativeAuth'
import {
  parseVerifiedAuthRequest,
  parseVerifiedReturn,
  startVerifiedAuth,
  verifiedAuthAlert,
  verifiedAuthCallback,
  verifiedAuthFailure,
  type VerifiedAuthRequest,
} from './src/verifiedAuth'
import { openVerifiedAuth, VERIFIED_AUTH_CAPABILITY, verifiedAuthDevice } from './src/verifiedAuthDevice'
import { notificationNoticeId, notificationUrl } from './src/notifications'
import { pushAnswer } from './src/pushDevice'
import { NATIVE_USER_AGENT } from './src/version'
import { isNativeAuthCallback, NATIVE_AUTH_CALLBACK_URL, type NativeAuthEnding } from '../src/contracts/nativeAuth'
import { deleteSecureValue, getSecureValue, setSecureValue } from './src/secureStorage'
import { NATIVE_EVENTS } from '../src/contracts/nativeBridge'
import { playHaptic } from './src/haptics'

const BACKGROUND = '#0f1113'
/** The web header's and tab bar's `--color-sunken`, so the safe areas continue them. */
const BARS = '#090d0f'
const PENDING_AUTH_KEY = 'praetorium.native-auth.pending'

const ACTIVE_BATTLE_KEEP_AWAKE_TAG = 'praetorium-active-battle'
const alertProviderRetry = () => Alert.alert('Sign-in did not finish', 'Return to Praetorium and try the provider again.')
const POSTHOG_OPTIONS = {
  host: process.env.EXPO_PUBLIC_POSTHOG_HOST,
  // Browser replay provides DOM-aware masking; native screenshot replay cannot
  // redact the WebView's contents without masking the whole view.
  enableSessionReplay: false,
  errorTracking: {
    autocapture: { uncaughtExceptions: true, unhandledRejections: true },
  },
} satisfies PostHogOptions
// Only iOS turns 'normal' into a number; Android's WebView declares the prop numeric and crashes on launch given the word.
const WEB_DECELERATION = Platform.OS === 'ios' ? 'normal' : undefined
const posthogApiKey = __DEV__ ? undefined : process.env.EXPO_PUBLIC_POSTHOG_API_KEY
const posthog = posthogApiKey ? new PostHog(posthogApiKey, POSTHOG_OPTIONS) : null

function captureNativeException(operation: string, cause?: unknown) {
  const exception = cause instanceof Error ? cause : new Error(`Praetorium ${operation.replaceAll('_', ' ')} failed`, { cause })
  posthog?.captureException(exception, { operation })
}

async function systemCanOpen(url: string) {
  try {
    return await Linking.canOpenURL(url)
  } catch {
    return false
  }
}

WebBrowser.maybeCompleteAuthSession()

// A notice arriving while the application is open still shows, quietly: it is
// usually about somewhere other than the screen the player is on.
Notifications.setNotificationHandler({
  handleNotification: async () => ({ shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false }),
})

const SPLASH_MARK = 160
const PROGRESS_WIDTH = 96

function LoadingView() {
  const insets = useSafeAreaInsets()
  const [sweep] = useState(() => new Animated.Value(0))
  useEffect(() => {
    const animation = Animated.loop(
      Animated.timing(sweep, { toValue: 1, duration: 1100, easing: Easing.bezier(0.45, 0, 0.55, 1), useNativeDriver: true }),
    )
    animation.start()
    return () => animation.stop()
  }, [sweep])
  const translateX = sweep.interpolate({ inputRange: [0, 1], outputRange: [-PROGRESS_WIDTH / 3, PROGRESS_WIDTH] })

  // Centre the mark on the whole screen, not the safe area, so it holds still as the splash screen hands over.
  return (
    <View
      accessibilityLabel="Opening Praetorium"
      accessibilityRole="progressbar"
      style={[styles.state, { top: -insets.top, bottom: -insets.bottom }]}
    >
      <View>
        <Image source={require('./assets/splash-icon.png')} style={styles.mark} />
        <View style={styles.progressBlock}>
          {/* The web's line form: a full green segment travelling along a hairline. */}
          <View style={styles.progressTrack}>
            <View style={styles.progressRunner} />
            <Animated.View style={[styles.progressBar, { transform: [{ translateX }] }]} />
          </View>
          <Text style={styles.loading}>Opening Praetorium</Text>
        </View>
      </View>
    </View>
  )
}

function ErrorView({ retry }: { retry: () => void }) {
  return (
    <View style={styles.state}>
      <Text style={styles.title}>Praetorium could not load</Text>
      <Text style={styles.explanation}>Check your connection and try again.</Text>
      <Pressable accessibilityRole="button" onPress={retry} style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}>
        <Text style={styles.buttonText}>Try again</Text>
      </Pressable>
    </View>
  )
}

function AppShell() {
  // react-native-webview 14 defaults its props generic to undefined, which types every prop as never (react-native-webview#3977).
  const webView = useRef<WebView<object>>(null)
  const [watchAvailable, setWatchAvailable] = useState(isWatchCompanionAvailable)
  useEffect(() => subscribeWatchAvailability(setWatchAvailable), [])
  useEffect(() => {
    webView.current?.injectJavaScript(nativeCapabilityScript('watch-battle', watchAvailable))
  }, [watchAvailable])
  const [activityEnabled, setActivityEnabled] = useState(false)
  useEffect(() => {
    const refresh = () => void battleActivityEnabled().then(setActivityEnabled, () => setActivityEnabled(false))
    refresh()
    const appState = AppState.addEventListener('change', (status) => {
      if (status === 'active') refresh()
    })
    const unsubscribe = subscribeBattleActivityEnabled(setActivityEnabled)
    return () => {
      appState.remove()
      unsubscribe()
    }
  }, [])
  useEffect(() => {
    webView.current?.injectJavaScript(nativeCapabilityScript('battle-activity', activityEnabled))
  }, [activityEnabled])
  const [referenceCacheScript, setReferenceCacheScript] = useState(() => {
    try {
      return offlineReferenceDataScript()
    } catch {
      return ''
    }
  })
  const [offlineView, setOfflineView] = useState<{ path: string; html: string } | null>(null)
  const [offlineRenderKey, setOfflineRenderKey] = useState(0)
  const offlinePath = useRef('/')
  const [snapshotScript, setSnapshotScript] = useState(appSnapshotScript)
  const [historyBack, setHistoryBack] = useState(false)
  const [backSwipeGated, setBackSwipeGated] = useState(canGateBackSwipe)
  const authOpen = useRef(false)
  const battleAwake = useRef(false)
  const battleAwakeOperation = useRef<Promise<void>>(Promise.resolve())
  // Kept per mount: when Android rebuilds the screen mid-sign-in, the old mount's browser result must not use up a
  // callback that only the new mount can deliver.
  const [authAttempts] = useState(() =>
    nativeAuthAttempts(
      {
        set: (value) => setSecureValue(PENDING_AUTH_KEY, value),
        remove: () => deleteSecureValue(PENDING_AUTH_KEY),
      },
      (error) => captureNativeException('native_auth', error),
    ),
  )
  const lifecycle = useRef(initialAppLifecycle(AppState.currentState))
  const [initialShell] = useState(() => initialAppShellState(AppState.currentState === 'active'))
  const shellRef = useRef(initialShell)
  const loadDrainTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const loadGeneration = useRef(0)
  const mainFrameUrl = useRef<string | null>(null)
  const [renderedShell, setRenderedShell] = useState(() => appShellRenderState(initialShell))

  const commitShell = useCallback((state: AppShellState) => {
    const shouldRender = appShellRenderChanged(shellRef.current, state)
    shellRef.current = state
    if (shouldRender) setRenderedShell(appShellRenderState(state))
  }, [])

  const deliver = useCallback((command: AppShellCommand) => {
    const script = command.kind === 'auth' ? nativeAuthExchangeScript(command.callback) : applicationNavigationScript(command.url)
    if (script) webView.current?.injectJavaScript(script)
  }, [])

  const commitAndDrain = useCallback(
    (state: AppShellState) => {
      const drained = drainAppShell(state)
      commitShell(drained.state)
      if (drained.command) deliver(drained.command)
    },
    [commitShell, deliver],
  )

  const cancelScheduledDrain = useCallback(() => {
    loadGeneration.current += 1
    if (loadDrainTimer.current !== null) clearTimeout(loadDrainTimer.current)
    loadDrainTimer.current = null
  }, [])

  const finishWebLoad = (url: string) => {
    cancelScheduledDrain()
    commitShell(webLoadFinished(shellRef.current, url))
    const generation = loadGeneration.current
    loadDrainTimer.current = setTimeout(() => {
      if (generation !== loadGeneration.current) return
      loadDrainTimer.current = null
      commitAndDrain(confirmWebLoadSucceeded(shellRef.current))
    }, 0)
  }

  const handleAuthCallback = useCallback(
    async (url: string, knownPending?: PendingNativeAuth) => {
      const pending = knownPending ?? parsePendingNativeAuth(await getSecureValue(PENDING_AUTH_KEY))
      const callback = parseNativeAuthCallback(url, pending ?? undefined)
      if (callback.kind === 'success') {
        if (!(await authAttempts.finish(pending!, url))) return
        setOfflineView(null)
        commitAndDrain(authReceived(shellRef.current, callback))
      } else {
        // Only the browser's own answer decides the attempt; a link that fails to parse may belong to no attempt at all.
        if (!knownPending) await deleteSecureValue(PENDING_AUTH_KEY)
        else if (!(await authAttempts.close(knownPending))) return
        commitShell(warmUrlReceived(shellRef.current, url))
        alertProviderRetry()
      }
    },
    [authAttempts, commitAndDrain, commitShell],
  )

  /**
   * Proves the start, opens the provider, and on the verified https return collects the session through the same
   * exchange as the custom-scheme flow. The shell's own PKCE verifier never leaves it.
   */
  const openVerifiedNativeAuth = async (request: VerifiedAuthRequest) => {
    authOpen.current = true
    // The page records how it ended, since it knows what the player asked for.
    const tellPage = (ending: { reason: NativeAuthEnding; code?: string }) =>
      webView.current?.injectJavaScript(nativeAnswerScript(NATIVE_EVENTS.authEnded, ending))
    try {
      const start = await startVerifiedAuth(request, verifiedAuthDevice)
      const returned = await openVerifiedAuth(start.url)
      if (returned === null) {
        tellPage({ reason: 'cancelled' })
        return
      }
      const answer = parseVerifiedReturn(returned)
      if (answer?.kind !== 'success') {
        tellPage({ reason: 'provider' })
        alertProviderRetry()
        return
      }
      const callback = verifiedAuthCallback(request, start, answer.code)
      setOfflineView(null)
      commitAndDrain(authReceived(shellRef.current, callback))
    } catch (error) {
      captureNativeException('native_verified_auth', error)
      const failure = verifiedAuthFailure(error)
      tellPage(failure)
      const { title, message } = verifiedAuthAlert(failure.reason, request.action)
      Alert.alert(title, message)
    } finally {
      authOpen.current = false
    }
  }

  const openNativeAuth = async (message: string) => {
    const verified = parseVerifiedAuthRequest(message)
    if (verified) {
      if (!authOpen.current) await openVerifiedNativeAuth(verified)
      return
    }
    const request = parseNativeAuthRequest(message)
    if (!request || authOpen.current) return
    authOpen.current = true
    const pending = pendingNativeAuth(request)
    try {
      await setSecureValue(PENDING_AUTH_KEY, JSON.stringify(pending))
      const end = authSessionEnd(await WebBrowser.openAuthSessionAsync(nativeAuthStartUrl(request), NATIVE_AUTH_CALLBACK_URL))
      if (end.kind === 'callback') await handleAuthCallback(end.url, pending)
      else if ((await authAttempts.close(pending)) && end.kind === 'failed') alertProviderRetry()
    } catch (error) {
      captureNativeException('native_auth', error)
      if (!(await authAttempts.close(pending))) return
      Alert.alert('Could not open sign-in', 'The secure system sign-in session could not be opened.')
    } finally {
      authOpen.current = false
    }
  }

  const openExternal = async (url: string) => {
    for (const strategy of externalOpenStrategies(url, await systemCanOpen(url))) {
      try {
        if (strategy === 'system') await Linking.openURL(url)
        else await WebBrowser.openBrowserAsync(url)
        return
      } catch (error) {
        captureNativeException('external_link', error)
      }
    }
    Alert.alert('Could not open link', 'No application on this device can open that link.')
  }

  const setBattleActive = useCallback((active: boolean) => {
    if (active === battleAwake.current) return battleAwakeOperation.current
    battleAwake.current = active
    const operation = battleAwakeOperation.current
      .catch(() => undefined)
      .then(() =>
        active
          ? KeepAwake.activateKeepAwakeAsync(ACTIVE_BATTLE_KEEP_AWAKE_TAG)
          : KeepAwake.deactivateKeepAwake(ACTIVE_BATTLE_KEEP_AWAKE_TAG),
      )
      .catch((error: unknown) => {
        if (battleAwake.current === active) battleAwake.current = !active
        throw error
      })
    battleAwakeOperation.current = operation
    return operation
  }, [])

  const navigateApplication = useCallback(
    (url: string) => {
      if (offlineView && classifyNavigation(url).kind === 'internal') {
        webView.current?.injectJavaScript(nativeAnswerScript(NATIVE_EVENTS.navigate, url))
        return
      }
      setOfflineView(null)
      commitAndDrain(warmUrlReceived(shellRef.current, url))
    },
    [commitAndDrain, offlineView],
  )

  const handleNativeAction = async (action: NativeActionRequest) => {
    switch (action.kind) {
      case 'export-work': {
        let error: string | undefined
        const file = new File(Paths.cache, `praetorium-offline-${action.id}.json`)
        try {
          if (Platform.OS !== 'ios') throw new Error('File export is currently available on iOS and the website.')
          file.writeSync(JSON.stringify(action.state, null, 2))
          await Share.share({ url: file.uri, title: 'Praetorium saved changes' })
        } catch (problem) {
          error = problem instanceof Error ? problem.message : 'Your saved changes could not be exported.'
        } finally {
          if (file.exists) file.delete()
        }
        webView.current?.injectJavaScript(nativeAnswerScript(NATIVE_EVENTS.exportWork, { id: action.id, error }))
        break
      }
      case 'local-state': {
        let answer
        try {
          answer =
            action.state === undefined
              ? { ...readLocalState(action.owner), saved: true }
              : storeLocalState(action.owner, action.state, action.epoch!, action.expectedRevision!, action.id)
        } catch (error) {
          captureNativeException('local_state_save', error)
          answer = { saved: false, error: 'Changes could not be saved on this device.' }
        }
        webView.current?.injectJavaScript(nativeAnswerScript(NATIVE_EVENTS.localState, { id: action.id, ...answer }))
        break
      }
      case 'home-widget':
        saveHomeWidget(action.widget)
        break
      case 'watch-battle':
        await Promise.all([publishWatchBattle(action.snapshot), showBattleActivity(action.snapshot)])
        break
      case 'app-snapshot': {
        let saved = false
        try {
          storeAppSnapshot(action.snapshot, action.id)
          setSnapshotScript(appSnapshotScript(action.snapshot))
          saved = true
        } catch (error) {
          captureNativeException('app_snapshot_save', error)
        }
        webView.current?.injectJavaScript(nativeAnswerScript(NATIVE_EVENTS.appSnapshot, { id: action.id, saved }))
        break
      }
      case 'offline-save': {
        let saved = false
        try {
          storeOfflineReference(action.reference, action.id)
          setReferenceCacheScript(offlineReferenceDataScript(action.reference))
          saved = true
        } catch (error) {
          captureNativeException('offline_reference_save', error)
        }
        webView.current?.injectJavaScript(nativeAnswerScript(NATIVE_EVENTS.offline, { id: action.id, saved }))
        break
      }
      case 'back-gesture':
        setHistoryBack(action.enabled)
        break
      case 'screen-cover':
        await setScreenCover(action.covered)
        break
      case 'battle-active':
        await setBattleActive(action.active)
        break
      case 'haptic':
        await playHaptic(action.haptic)
        break
      case 'open-window': {
        const decision = classifyNavigation(action.url)
        // The application is one screen: a second window would stack a separate
        // web context over the one the player is already in.
        if (decision.kind === 'internal') navigateApplication(decision.url)
        if (decision.kind === 'external') await openExternal(decision.url)
        break
      }
      case 'print':
        await printDocument(action.html, Print.printAsync)
        break
      case 'push': {
        const answer = await pushAnswer(action.prompt).catch((error: unknown) => {
          captureNativeException('native_push', error)
          return { status: 'unavailable' } as const
        })
        webView.current?.injectJavaScript(nativeAnswerScript(NATIVE_EVENTS.push, { id: action.id, ...answer }))
        break
      }
      case 'share':
        await Share.share({ message: action.url, url: action.url, title: action.title })
        break
      case 'notices': {
        await Notifications.setBadgeCountAsync(action.unread)
        const read = new Set(action.readIds)
        const delivered = await Notifications.getPresentedNotificationsAsync()
        await Promise.all(
          delivered
            .filter((notification) => read.has(notificationNoticeId(notification.request.content.data) ?? ''))
            .map((notification) => Notifications.dismissNotificationAsync(notification.request.identifier)),
        )
        break
      }
    }
  }

  const handleNativeActionMessage = (message: string) => {
    const action = parseNativeActionRequest(message)
    if (!action) return false
    void handleNativeAction(action).catch((error) => {
      captureNativeException(`native_${action.kind.replace('-', '_')}`, error)
      if (action.kind === 'print') Alert.alert('Could not print', 'The system print service could not open this roster.')
      if (action.kind === 'share') Alert.alert('Could not share', 'The system share sheet could not open this link.')
    })
    return true
  }

  const handleIncomingUrl = useCallback(
    (url: string) =>
      incomingLink(url, navigateApplication, (callbackUrl) => {
        setOfflineView(null)
        void handleAuthCallback(callbackUrl).catch((error) => {
          captureNativeException('native_auth_callback', error)
          Alert.alert('Sign-in did not finish', 'The secure sign-in result could not be saved. Try again.')
        })
      }),
    [handleAuthCallback, navigateApplication],
  )

  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (!historyBack) return false
      if (offlineView) webView.current?.injectJavaScript(nativeAnswerScript(NATIVE_EVENTS.appBack, null))
      else webView.current?.goBack()
      return true
    })
    return () => subscription.remove()
  }, [historyBack, offlineView])

  const gateBackSwipe = useCallback(() => {
    if (!backSwipeGated) return
    void setBackSwipe(historyBack).then((gated) => {
      if (!gated) setBackSwipeGated(false)
    })
  }, [backSwipeGated, historyBack])
  useEffect(gateBackSwipe, [gateBackSwipe])

  useEffect(() => {
    let active = true
    // A notification the player tapped to launch the application is its first page,
    // unless a link opened it. The listener hears the same tap again, so each is handled once.
    const handledNotifications = new Set<string>()
    const launchedBy = Notifications.getLastNotificationResponse()
    if (launchedBy) {
      handledNotifications.add(launchedBy.notification.request.identifier)
      Notifications.clearLastNotificationResponse()
    }
    const notificationLaunch = launchedBy ? notificationUrl(launchedBy.notification.request.content.data) : null
    const notificationSubscription = Notifications.addNotificationResponseReceivedListener((response) => {
      const identifier = response.notification.request.identifier
      if (handledNotifications.has(identifier)) return
      handledNotifications.add(identifier)
      const url = notificationUrl(response.notification.request.content.data)
      if (url) navigateApplication(url)
    })
    const storedPromise = getSecureValue(PENDING_AUTH_KEY).then(
      (value) => ({ value, error: null }),
      (error: unknown) => ({ value: null, error }),
    )
    void Linking.getInitialURL()
      .then(async (linked) => {
        const url = linked ?? notificationLaunch
        if (!active || !shellRef.current.initialUrlPending) return
        await initialLaunch(
          url,
          storedPromise,
          (initialUrl) => commitShell(initialUrlReceived(shellRef.current, initialUrl)),
          async (initialUrl, { value: stored, error: storageError }) => {
            if (!active) return
            if (storageError) throw storageError
            const pending = parsePendingNativeAuth(stored)
            if (initialUrl && isNativeAuthCallback(initialUrl)) {
              const callback = parseNativeAuthCallback(initialUrl, pending ?? undefined)
              if (callback.kind === 'success' && pending && (await authAttempts.finish(pending, initialUrl))) {
                if (!active) return
                commitAndDrain(initialAuthReceived(shellRef.current, callback))
              } else {
                void deleteSecureValue(PENDING_AUTH_KEY)
                commitShell(initialUrlReceived(shellRef.current, null))
                alertProviderRetry()
              }
            } else if (pending?.callbackUrl) {
              await handleAuthCallback(pending.callbackUrl, pending)
            }
          },
        )
      })
      .catch((error) => {
        captureNativeException('native_initialization', error)
        if (active) commitShell(initialUrlReceived(shellRef.current, null))
      })
    const subscription = Linking.addEventListener('url', ({ url }) => {
      handleIncomingUrl(url)
    })
    return () => {
      active = false
      subscription.remove()
      notificationSubscription.remove()
    }
  }, [authAttempts, commitAndDrain, commitShell, handleAuthCallback, handleIncomingUrl, navigateApplication])

  useEffect(() => cancelScheduledDrain, [cancelScheduledDrain])

  useEffect(
    () => () => {
      void setBattleActive(false).catch(() => undefined)
    },
    [setBattleActive],
  )

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (status) => {
      const changed = appStateChanged(lifecycle.current, status)
      lifecycle.current = changed.lifecycle
      if (changed.shouldResumeWebApp && (shellRef.current.ready || offlineView)) webView.current?.injectJavaScript(WEB_RESUME_SCRIPT)
      const nextShell = appShellActivityChanged(shellRef.current, status === 'active')
      if (status === 'active') commitAndDrain(nextShell)
      else commitShell(nextShell)
    })
    return () => subscription.remove()
  }, [commitAndDrain, commitShell, offlineView])

  const recoverRenderer = () => {
    captureNativeException('web_renderer')
    cancelScheduledDrain()
    void setBattleActive(false).catch(() => undefined)
    commitShell(rendererTerminated(shellRef.current))
  }

  const openSavedReference = (url: string) => {
    try {
      const saved = readOfflineReference()
      if (!saved) return
      const target = new URL(url, APP_URL)
      offlinePath.current = target.pathname + target.search + target.hash
      setOfflineView({ path: offlinePath.current, html: saved.html })
    } catch (error) {
      captureNativeException('offline_reference_read', error)
    }
  }

  const recoverSavedRenderer = () => {
    captureNativeException('web_renderer')
    openSavedReference(offlinePath.current)
    setOfflineRenderKey((key) => key + 1)
  }

  const retryOnline = (path?: string) => {
    setOfflineView(null)
    const decision = path ? classifyNavigation(new URL(path, APP_URL).href) : null
    const state = decision?.kind === 'internal' ? webNavigationChanged(shellRef.current, decision.url) : shellRef.current
    commitShell(rendererTerminated(state))
  }

  // react-native-webview reinstalls a live page's scripts and message handler whenever its start script changes, after
  // which that page's bridge requests go unanswered, so each web view keeps the restore script it was created with.
  const webViewKey = offlineView ? `saved-${offlineRenderKey}` : String(renderedShell.renderKey)
  const [mountedSnapshot, setMountedSnapshot] = useState({ key: webViewKey, script: snapshotScript })
  if (mountedSnapshot.key !== webViewKey) setMountedSnapshot({ key: webViewKey, script: snapshotScript })

  const bridgeScript = `${NATIVE_BRIDGE_SCRIPT}\n${nativeCapabilityScript('watch-battle', watchAvailable)}\n${nativeCapabilityScript('battle-activity', activityEnabled)}\n${nativeCapabilityScript('home-widget', homeWidgetAvailable)}\n${nativeCapabilityScript('screen-cover', canGateBackSwipe)}\n${nativeCapabilityScript(VERIFIED_AUTH_CAPABILITY, true)}`
  const refreshCapabilities = () =>
    webView.current?.injectJavaScript(
      `${nativeCapabilityScript('watch-battle', isWatchCompanionAvailable())}\n${nativeCapabilityScript('battle-activity', activityEnabled)}`,
    )

  return (
    <SafeAreaView edges={['top', 'right', 'bottom', 'left']} style={styles.safeArea}>
      {/* oxlint-disable-next-line react/style-prop-object -- Expo's style prop selects a color scheme. */}
      <StatusBar style="light" />
      {offlineView ? (
        <WebView<object>
          key={`saved-${offlineRenderKey}`}
          ref={webView}
          {...WEB_VIEW_PROPS}
          source={{ html: offlineView.html, baseUrl: APP_URL + offlineView.path }}
          allowsBackForwardNavigationGestures={false}
          injectedJavaScriptBeforeContentLoaded={`${mountedSnapshot.script}\nwindow.PraetoriumOfflineStart=${JSON.stringify(offlineView.path)};\n${bridgeScript}`}
          onLoad={refreshCapabilities}
          onMessage={({ nativeEvent }) => {
            try {
              const message = JSON.parse(nativeEvent.data) as { type?: unknown; path?: unknown }
              if (message.type === 'offline-location' && typeof message.path === 'string') offlinePath.current = message.path
              if (message.type === 'offline-retry' && typeof message.path === 'string') retryOnline(message.path)
              if (!handleNativeActionMessage(nativeEvent.data)) void openNativeAuth(nativeEvent.data)
            } catch {
              // Ignore malformed bridge messages.
            }
          }}
          onShouldStartLoadWithRequest={({ url, navigationType }) => {
            if (navigationType !== 'click') return true
            const decision = classifyNavigation(url)
            if (decision.kind === 'external') void openExternal(decision.url)
            if (decision.kind === 'internal') {
              const { pathname, search } = new URL(decision.url)
              retryOnline(pathname + search)
            }
            return false
          }}
          onContentProcessDidTerminate={recoverSavedRenderer}
          onRenderProcessGone={recoverSavedRenderer}
        />
      ) : renderedShell.sourceUrl ? (
        <WebView<object>
          key={renderedShell.renderKey}
          ref={webView}
          {...WEB_VIEW_PROPS}
          source={{ uri: renderedShell.sourceUrl }}
          containerStyle={styles.webView}
          injectedJavaScriptBeforeContentLoaded={`${referenceCacheScript}\n${mountedSnapshot.script}\n${bridgeScript}\n${nativeAuthCompletionScript()}`}
          allowsBackForwardNavigationGestures={backSwipeGated || historyBack}
          startInLoadingState
          renderLoading={() => <LoadingView />}
          renderError={() => <ErrorView retry={() => retryOnline()} />}
          onLoadStart={({ nativeEvent }) => {
            mainFrameUrl.current = nativeEvent.url
            cancelScheduledDrain()
            commitShell(webNavigationStarted(shellRef.current, Platform.OS, nativeEvent.loading))
          }}
          onLoad={({ nativeEvent }) => {
            gateBackSwipe()
            refreshCapabilities()
            mainFrameUrl.current = nativeEvent.url
            finishWebLoad(nativeEvent.url)
          }}
          onError={({ nativeEvent }) => {
            captureNativeException('web_load', new Error(`WebView load failed: ${nativeEvent.description} (code ${nativeEvent.code})`))
            cancelScheduledDrain()
            commitShell(webLoadFailed(shellRef.current))
            if (!shellRef.current.pendingAuth && !shellRef.current.delivering)
              openSavedReference(nativeEvent.url || shellRef.current.lastInternalUrl)
          }}
          onHttpError={({ nativeEvent }) => {
            if (!isMainFrameHttpError(nativeEvent.url, nativeEvent.statusCode, mainFrameUrl.current)) return
            captureNativeException('web_http', new Error(`WebView HTTP error ${nativeEvent.statusCode}: ${nativeEvent.description}`))
            cancelScheduledDrain()
            commitShell(webLoadFailed(shellRef.current))
          }}
          onContentProcessDidTerminate={recoverRenderer}
          onRenderProcessGone={recoverRenderer}
          onMessage={({ nativeEvent }) => {
            if (handleNativeActionMessage(nativeEvent.data)) return
            const result = (() => {
              try {
                return JSON.parse(nativeEvent.data) as {
                  version?: unknown
                  type?: unknown
                  id?: unknown
                  ok?: unknown
                  retryable?: unknown
                }
              } catch {
                return null
              }
            })()
            if (result?.version === 2 && result.type === 'native-auth-result' && typeof result.id === 'string') {
              if (result.ok === true) {
                const delivering = shellRef.current.delivering
                if (delivering?.kind !== 'auth' || delivering.callback.id !== result.id) return
                commitShell(authDeliverySucceeded(shellRef.current, result.id))
                void deleteSecureValue(PENDING_AUTH_KEY).then(
                  () => webView.current?.injectJavaScript(nativeAuthConsumeScript(delivering.callback)),
                  (error) => captureNativeException('native_auth_cleanup', error),
                )
              } else if (result.retryable === true) {
                const deferred = authDeliveryDeferred(shellRef.current, result.id)
                if (deferred === shellRef.current) return
                commitShell(deferred)
                Alert.alert(
                  'Sign-in is waiting',
                  'Praetorium could not finish the secure sign-in exchange. Check your connection and retry.',
                  [{ text: 'Retry', onPress: () => commitAndDrain(shellRef.current) }],
                  { cancelable: false },
                )
              } else {
                const failed = authDeliveryFailed(shellRef.current, result.id)
                if (failed === shellRef.current) return
                commitAndDrain(failed)
                void deleteSecureValue(PENDING_AUTH_KEY)
                Alert.alert('Sign-in did not finish', 'The secure sign-in code expired. Try again.')
              }
              return
            }
            void openNativeAuth(nativeEvent.data)
          }}
          onNavigationStateChange={({ url }) => commitShell(webNavigationChanged(shellRef.current, url))}
          onShouldStartLoadWithRequest={({ url }) => {
            const decision = classifyNavigation(url)
            if (decision.kind === 'external') void openExternal(decision.url)
            return decision.kind === 'internal'
          }}
          onOpenWindow={({ nativeEvent }) => {
            void handleNativeAction({ kind: 'open-window', url: nativeEvent.targetUrl })
          }}
        />
      ) : (
        <View style={styles.webView}>
          <LoadingView />
        </View>
      )}
    </SafeAreaView>
  )
}

export default function App() {
  const application = (
    <SafeAreaProvider>
      <AppShell />
    </SafeAreaProvider>
  )
  if (!posthog) return application

  return (
    <PostHogProvider client={posthog} autocapture={{ captureScreens: false }}>
      {application}
    </PostHogProvider>
  )
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: BARS,
  },
  webView: {
    flex: 1,
    backgroundColor: BACKGROUND,
  },
  state: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 32,
    backgroundColor: BARS,
  },
  title: {
    color: '#e7ece9',
    fontSize: 24,
    fontWeight: '700',
    textAlign: 'center',
  },
  explanation: {
    color: '#a6b0ae',
    fontSize: 15,
    lineHeight: 22,
    textAlign: 'center',
  },
  mark: {
    width: SPLASH_MARK,
    height: SPLASH_MARK,
  },
  progressBlock: {
    position: 'absolute',
    top: SPLASH_MARK + 40,
    left: 0,
    right: 0,
    alignItems: 'center',
    gap: 14,
  },
  progressTrack: {
    width: PROGRESS_WIDTH,
    height: 3,
    borderRadius: 1.5,
    overflow: 'hidden',
  },
  progressRunner: {
    position: 'absolute',
    top: 1,
    left: 0,
    right: 0,
    height: 1,
    backgroundColor: '#28323a',
  },
  progressBar: {
    width: PROGRESS_WIDTH / 3,
    height: 3,
    borderRadius: 1.5,
    backgroundColor: '#9bd0a9',
  },
  loading: {
    color: '#a6b0ae',
    fontSize: 14,
    fontWeight: '500',
  },
  button: {
    minHeight: 44,
    justifyContent: 'center',
    marginTop: 8,
    paddingHorizontal: 20,
    borderRadius: 9,
    backgroundColor: '#9bd0a9',
  },
  buttonPressed: {
    opacity: 0.8,
  },
  buttonText: {
    color: '#0c2014',
    fontSize: 15,
    fontWeight: '700',
  },
})

const WEB_VIEW_PROPS = {
  style: styles.webView,
  originWhitelist: ['*'],
  applicationNameForUserAgent: NATIVE_USER_AGENT,
  sharedCookiesEnabled: true,
  thirdPartyCookiesEnabled: false,
  allowsLinkPreview: false,
  decelerationRate: WEB_DECELERATION,
  setSupportMultipleWindows: true,
} satisfies WebViewProps
