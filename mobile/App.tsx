import { isWatchCompanionAvailable, publishWatchBattle, subscribeWatchAvailability } from './src/watchCompanion'
import { battleActivityEnabled, showBattleActivity, subscribeBattleActivityEnabled } from './src/battleActivityNative'
import { homeWidgetAvailable, saveHomeWidget } from './src/homeWidget'
import { nativeMenuAvailable, openNativeMenu } from './src/nativeMenu'
import { canGateBackSwipe, setBackSwipe, setScreenCover, warmUpWebView } from './src/webSwipe'
import { readOfflineReference, storeOfflineReference } from './src/offlineReferenceStorage'
import { readLocalState, storeLocalState } from './src/localStateStorage'
import { appSnapshotScript, storeAppSnapshot } from './src/appSnapshotStorage'
import { APP_URL } from './src/navigation'
import { StatusBar } from 'expo-status-bar'
import * as Device from 'expo-device'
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
  nativeUpdateScript,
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
import { parseVerifiedAuthRequest, type VerifiedAuthRequest } from './src/verifiedAuth'
import { runVerifiedSignIn } from './src/verifiedSignIn'
import { openVerifiedAuth, VERIFIED_AUTH_CAPABILITY, verifiedAuthDevice } from './src/verifiedAuthDevice'
import { notificationNoticeId, notificationUrl } from './src/notifications'
import { pushAnswer } from './src/pushDevice'
import { codedError, nativeException } from './src/nativeExceptions'
import { rendererCrashes, rendererCrashReport } from './src/rendererCrashes'
import { RUNNING_UPDATE } from './src/runningUpdate'
import { onSkippedCopy } from './src/savedStateStorage'
import { firstReports, firstSaveReports, type SaveOperation, type SkippedCopy } from './src/saveReports'
import { NATIVE_USER_AGENT } from './src/version'
import { isNativeAuthCallback, NATIVE_AUTH_CALLBACK_URL } from '../src/contracts/nativeAuth'
import { deleteSecureValue, getSecureValue, setSecureValue } from './src/secureStorage'
import { NATIVE_EVENTS, type NativeEvent } from '../src/contracts/nativeBridge'
import { playHaptic } from './src/haptics'

const BACKGROUND = '#0f1113'
/** The web header's and tab bar's `--color-sunken`, so the safe areas continue them. */
const BARS = '#090d0f'
const PENDING_AUTH_KEY = 'praetorium.native-auth.pending'

const ACTIVE_BATTLE_KEEP_AWAKE_TAG = 'praetorium-active-battle'
const alertProviderRetry = () => Alert.alert('Sign-in did not finish', 'Return to Praetorium and try the provider again.')
const POSTHOG_OPTIONS = {
  host: process.env.EXPO_PUBLIC_POSTHOG_HOST,
  customAppProperties: (properties) => ({ ...properties, ...RUNNING_UPDATE }),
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

function captureNativeException(operation: string, cause?: unknown, details?: Record<string, string | boolean | null>) {
  const { error, properties } = nativeException(operation, cause, details)
  posthog?.captureException(error, properties)
}

const reportSave = firstSaveReports((report) => posthog?.capture('native_save_finished', report))
onSkippedCopy(firstReports<SkippedCopy>((skipped) => posthog?.capture('native_saved_copy_skipped', skipped)))

async function systemCanOpen(url: string) {
  try {
    return await Linking.canOpenURL(url)
  } catch {
    return false
  }
}

WebBrowser.maybeCompleteAuthSession()

// A notice arriving while the app is open is usually about another screen, so it shows quietly.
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

  // Centred on the whole screen, not the safe area, so it holds still as the splash screen hands over.
  return (
    <View
      accessibilityLabel="Opening Praetorium"
      accessibilityRole="progressbar"
      style={[styles.state, { top: -insets.top, bottom: -insets.bottom }]}
    >
      <View>
        <Image source={require('./assets/splash-icon.png')} style={styles.mark} />
        <View style={styles.progressBlock}>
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

function ErrorView({ retry, explanation = 'Check your connection and try again.' }: { retry: () => void; explanation?: string }) {
  return (
    <View style={styles.state}>
      <Text style={styles.title}>Praetorium could not load</Text>
      <Text style={styles.explanation}>{explanation}</Text>
      <Pressable accessibilityRole="button" onPress={retry} style={({ pressed }) => [styles.button, pressed && styles.buttonPressed]}>
        <Text style={styles.buttonText}>Try again</Text>
      </Pressable>
    </View>
  )
}

function useBattleActivityEnabled() {
  const [enabled, setEnabled] = useState(false)
  useEffect(() => {
    const refresh = () => void battleActivityEnabled().then(setEnabled, () => setEnabled(false))
    refresh()
    const appState = AppState.addEventListener('change', (status) => {
      if (status === 'active') refresh()
    })
    const unsubscribe = subscribeBattleActivityEnabled(setEnabled)
    return () => {
      appState.remove()
      unsubscribe()
    }
  }, [])
  return enabled
}

/** One change at a time, in the order asked for, and released when the screen goes. */
function useBattleKeepAwake() {
  const battleAwake = useRef(false)
  const battleAwakeOperation = useRef<Promise<void>>(Promise.resolve())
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
  useEffect(
    () => () => {
      void setBattleActive(false).catch(() => undefined)
    },
    [setBattleActive],
  )
  return setBattleActive
}

function AppShell() {
  // react-native-webview 14 defaults its props generic to undefined, which types every prop as never (react-native-webview#3977).
  const webView = useRef<WebView<object>>(null)
  const tellPage = useCallback((event: NativeEvent, detail: unknown) => {
    webView.current?.injectJavaScript(nativeAnswerScript(event, detail))
  }, [])
  const [watchAvailable, setWatchAvailable] = useState(isWatchCompanionAvailable)
  useEffect(() => subscribeWatchAvailability(setWatchAvailable), [])
  useEffect(() => {
    webView.current?.injectJavaScript(nativeCapabilityScript('watch-battle', watchAvailable))
  }, [watchAvailable])
  const activityEnabled = useBattleActivityEnabled()
  useEffect(() => {
    webView.current?.injectJavaScript(nativeCapabilityScript('battle-activity', activityEnabled))
  }, [activityEnabled])
  const [offlineView, setOfflineView] = useState<{ path: string; html: string } | null>(null)
  const [offlineRenderKey, setOfflineRenderKey] = useState(0)
  const offlinePath = useRef('/')
  const [crashes] = useState(() => rendererCrashes())
  const [crashedOut, setCrashedOut] = useState(false)
  const [historyBack, setHistoryBack] = useState(false)
  const [backSwipeGated, setBackSwipeGated] = useState(canGateBackSwipe)
  const authOpen = useRef(false)
  const setBattleActive = useBattleKeepAwake()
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
  const [loadedPage, setLoadedPage] = useState<number | null>(null)
  const pageLoaded = loadedPage === renderedShell.renderKey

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

  const openVerifiedNativeAuth = async (request: VerifiedAuthRequest) => {
    authOpen.current = true
    try {
      await runVerifiedSignIn(request, {
        device: verifiedAuthDevice,
        open: openVerifiedAuth,
        collect: (callback) => {
          setOfflineView(null)
          commitAndDrain(authReceived(shellRef.current, callback))
        },
        tellPage: (ending) => tellPage(NATIVE_EVENTS.authEnded, ending),
        alert: (title, message) => Alert.alert(title, message),
        captureException: (error) => captureNativeException('native_verified_auth', error),
      })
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

  const navigateApplication = useCallback(
    (url: string) => {
      if (offlineView && classifyNavigation(url).kind === 'internal') {
        tellPage(NATIVE_EVENTS.navigate, url)
        return
      }
      setOfflineView(null)
      commitAndDrain(warmUrlReceived(shellRef.current, url))
    },
    [commitAndDrain, offlineView, tellPage],
  )

  const storeForPage = (operation: SaveOperation, event: NativeEvent, id: string, store: () => void) => {
    let saved = false
    try {
      store()
      saved = true
    } catch (error) {
      captureNativeException(operation, error)
    }
    tellPage(event, { id, saved })
    return saved
  }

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
        tellPage(NATIVE_EVENTS.exportWork, { id: action.id, error })
        break
      }
      case 'local-state': {
        let answer
        try {
          answer =
            action.state === undefined
              ? { ...readLocalState(action.owner), saved: true }
              : storeLocalState(action.owner, action.state, action.epoch!, action.expectedRevision!, action.id, action.brief)
        } catch (error) {
          captureNativeException('local_state_save', error)
          answer = { saved: false, error: 'Changes could not be saved on this device.' }
        }
        tellPage(NATIVE_EVENTS.localState, { id: action.id, ...answer })
        if (action.state && !('error' in answer)) reportSave('local_state_save', answer.saved)
        break
      }
      case 'home-widget':
        saveHomeWidget(action.widget)
        break
      case 'watch-battle':
        await Promise.all([publishWatchBattle(action.snapshot), showBattleActivity(action.snapshot)])
        break
      case 'app-snapshot': {
        const saved = storeForPage('app_snapshot_save', NATIVE_EVENTS.appSnapshot, action.id, () =>
          storeAppSnapshot(action.snapshot, action.id),
        )
        if (saved && action.snapshot) reportSave('app_snapshot_save', saved)
        break
      }
      case 'offline-save': {
        const saved = storeForPage('offline_reference_save', NATIVE_EVENTS.offline, action.id, () =>
          storeOfflineReference(action.reference, action.id),
        )
        if (saved) reportSave('offline_reference_save', saved)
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
      case 'menu':
        tellPage(NATIVE_EVENTS.menu, { id: action.id, ...(await openNativeMenu(action.menu).catch(() => ({ status: 'unavailable' }))) })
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
          // Firebase gives an emulator few registrations, so one failing there says nothing of a player's phone.
          if (Device.isDevice) captureNativeException('native_push', error)
          return { status: 'unavailable' } as const
        })
        tellPage(NATIVE_EVENTS.push, { id: action.id, ...answer })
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
      // With no page left to go back in, Back leaves the app.
      if (!historyBack || crashedOut) return false
      if (offlineView) tellPage(NATIVE_EVENTS.appBack, null)
      else webView.current?.goBack()
      return true
    })
    return () => subscription.remove()
  }, [crashedOut, historyBack, offlineView, tellPage])

  const gateBackSwipe = useCallback(() => {
    if (!backSwipeGated) return
    void setBackSwipe(historyBack).then((gated) => {
      if (!gated) setBackSwipeGated(false)
    })
  }, [backSwipeGated, historyBack])
  useEffect(gateBackSwipe, [gateBackSwipe])

  useEffect(() => {
    let active = true
    // The listener hears a launching tap again, so each notification is handled once.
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

  const rendererLost = (didCrash?: boolean) => {
    const stopped = crashes.lost()
    const report = rendererCrashReport({ away: lifecycle.current.backgrounded, stopped, didCrash })
    if (report) captureNativeException('web_renderer', undefined, report)
    if (stopped) setCrashedOut(true)
  }

  const retryAfterCrashes = () => {
    crashes.forget()
    setCrashedOut(false)
  }

  const recoverRenderer = (didCrash?: boolean) => {
    rendererLost(didCrash)
    cancelScheduledDrain()
    void setBattleActive(false).catch(() => undefined)
    commitShell(rendererTerminated(shellRef.current))
  }

  const openSavedReference = (url: string) => {
    warmUpWebView()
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

  const recoverSavedRenderer = (didCrash?: boolean) => {
    rendererLost(didCrash)
    openSavedReference(offlinePath.current)
    setOfflineRenderKey((key) => key + 1)
  }

  const retryOnline = (path?: string) => {
    setOfflineView(null)
    const decision = path ? classifyNavigation(new URL(path, APP_URL).href) : null
    const state = decision?.kind === 'internal' ? webNavigationChanged(shellRef.current, decision.url) : shellRef.current
    commitShell(rendererTerminated(state))
  }

  /** False for a message about anything else. */
  const handleNativeAuthResult = (message: string) => {
    const result = (() => {
      try {
        return JSON.parse(message) as {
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
    if (result?.version !== 2 || result.type !== 'native-auth-result' || typeof result.id !== 'string') return false
    if (result.ok === true) {
      const delivering = shellRef.current.delivering
      if (delivering?.kind !== 'auth' || delivering.callback.id !== result.id) return true
      commitShell(authDeliverySucceeded(shellRef.current, result.id))
      void deleteSecureValue(PENDING_AUTH_KEY).then(
        () => webView.current?.injectJavaScript(nativeAuthConsumeScript(delivering.callback)),
        (error) => captureNativeException('native_auth_cleanup', error),
      )
    } else if (result.retryable === true) {
      const deferred = authDeliveryDeferred(shellRef.current, result.id)
      if (deferred === shellRef.current) return true
      commitShell(deferred)
      Alert.alert(
        'Sign-in is waiting',
        'Praetorium could not finish the secure sign-in exchange. Check your connection and retry.',
        [{ text: 'Retry', onPress: () => commitAndDrain(shellRef.current) }],
        { cancelable: false },
      )
    } else {
      const failed = authDeliveryFailed(shellRef.current, result.id)
      if (failed === shellRef.current) return true
      commitAndDrain(failed)
      void deleteSecureValue(PENDING_AUTH_KEY)
      Alert.alert('Sign-in did not finish', 'The secure sign-in code expired. Try again.')
    }
    return true
  }

  // react-native-webview reinstalls a live page's scripts when its start script changes, after which that page's bridge
  // requests go unanswered, so each web view keeps the restore script it was created with.
  const webViewKey = offlineView ? `saved-${offlineRenderKey}` : String(renderedShell.renderKey)
  const [mountedSnapshot, setMountedSnapshot] = useState(() => ({ key: webViewKey, script: appSnapshotScript() }))
  if (mountedSnapshot.key !== webViewKey) setMountedSnapshot({ key: webViewKey, script: appSnapshotScript() })

  const bridgeScript = `${NATIVE_BRIDGE_SCRIPT}\n${nativeUpdateScript(RUNNING_UPDATE)}\n${nativeCapabilityScript('watch-battle', watchAvailable)}\n${nativeCapabilityScript('battle-activity', activityEnabled)}\n${nativeCapabilityScript('home-widget', homeWidgetAvailable)}\n${nativeCapabilityScript('native-menu', nativeMenuAvailable)}\n${nativeCapabilityScript('screen-cover', canGateBackSwipe)}\n${nativeCapabilityScript(VERIFIED_AUTH_CAPABILITY, true)}`
  const refreshCapabilities = () =>
    webView.current?.injectJavaScript(
      `${nativeCapabilityScript('watch-battle', isWatchCompanionAvailable())}\n${nativeCapabilityScript('battle-activity', activityEnabled)}`,
    )

  return (
    <SafeAreaView edges={['top', 'right', 'bottom', 'left']} style={styles.safeArea}>
      {/* oxlint-disable-next-line react/style-prop-object -- Expo's style prop selects a color scheme. */}
      <StatusBar style="light" />
      {crashedOut ? (
        <View style={styles.webView}>
          <ErrorView retry={retryAfterCrashes} explanation="The page keeps closing. Try again, or restart the app." />
        </View>
      ) : offlineView ? (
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
              // Malformed bridge messages are ignored.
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
          onContentProcessDidTerminate={() => recoverSavedRenderer()}
          onRenderProcessGone={({ nativeEvent }) => recoverSavedRenderer(nativeEvent.didCrash)}
        />
      ) : renderedShell.sourceUrl ? (
        <View style={styles.webView}>
          {/* Behind the see-through web view, so the page covers it the moment it paints, without waiting for its load. */}
          {!pageLoaded && <LoadingView />}
          <WebView<object>
            key={renderedShell.renderKey}
            ref={webView}
            {...WEB_VIEW_PROPS}
            source={{ uri: renderedShell.sourceUrl }}
            style={pageLoaded ? styles.webView : styles.unpaintedPage}
            containerStyle={pageLoaded ? styles.webView : styles.unpaintedPage}
            injectedJavaScriptBeforeContentLoaded={`${mountedSnapshot.script}\n${bridgeScript}\n${nativeAuthCompletionScript()}`}
            allowsBackForwardNavigationGestures={backSwipeGated || historyBack}
            renderError={() => <ErrorView retry={() => retryOnline()} />}
            onLoadStart={({ nativeEvent }) => {
              mainFrameUrl.current = nativeEvent.url
              cancelScheduledDrain()
              commitShell(webNavigationStarted(shellRef.current, Platform.OS, nativeEvent.loading))
            }}
            onLoad={({ nativeEvent }) => {
              setLoadedPage(renderedShell.renderKey)
              gateBackSwipe()
              refreshCapabilities()
              mainFrameUrl.current = nativeEvent.url
              finishWebLoad(nativeEvent.url)
            }}
            onError={({ nativeEvent }) => {
              setLoadedPage(renderedShell.renderKey)
              captureNativeException(
                'web_load',
                codedError(`WebView load failed: ${nativeEvent.description} (code ${nativeEvent.code})`, nativeEvent.code),
              )
              cancelScheduledDrain()
              commitShell(webLoadFailed(shellRef.current))
              if (!shellRef.current.pendingAuth && !shellRef.current.delivering)
                openSavedReference(nativeEvent.url || shellRef.current.lastInternalUrl)
            }}
            onHttpError={({ nativeEvent }) => {
              if (!isMainFrameHttpError(nativeEvent.url, nativeEvent.statusCode, mainFrameUrl.current)) return
              captureNativeException(
                'web_http',
                codedError(`WebView HTTP error ${nativeEvent.statusCode}: ${nativeEvent.description}`, nativeEvent.statusCode),
              )
              cancelScheduledDrain()
              commitShell(webLoadFailed(shellRef.current))
            }}
            onContentProcessDidTerminate={() => recoverRenderer()}
            onRenderProcessGone={({ nativeEvent }) => recoverRenderer(nativeEvent.didCrash)}
            onMessage={({ nativeEvent }) => {
              if (handleNativeActionMessage(nativeEvent.data)) return
              if (!handleNativeAuthResult(nativeEvent.data)) void openNativeAuth(nativeEvent.data)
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
        </View>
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
  unpaintedPage: {
    flex: 1,
    backgroundColor: 'transparent',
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
