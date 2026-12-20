package gg.praetorium.authtab

import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.browser.auth.AuthTabIntent
import androidx.browser.customtabs.CustomTabsClient
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID

/**
 * Opens a provider sign-in in Chrome's Auth Tab, which hands back only an https address Digital Asset Links verify
 * belongs to this app. It never falls back to a Custom Tab: a browser without Auth Tab reports unsupported, and the shell
 * offers password sign-in instead.
 */
class PraetoriumAuthTabModule : Module() {
  private var open: ActivityResultLauncher<android.content.Intent>? = null

  override fun definition() = ModuleDefinition {
    Name("PraetoriumAuthTab")

    Function("isSupported") { authTabBrowser() != null }

    AsyncFunction("openAsync") { url: String, host: String, path: String, promise: Promise ->
      val activity = appContext.currentActivity as? ComponentActivity
      val browser = authTabBrowser()
      if (activity == null || browser == null) {
        promise.reject("ERR_AUTH_TAB_UNSUPPORTED", "Auth Tab is not available", null)
        return@AsyncFunction
      }
      if (open != null) {
        promise.reject("ERR_AUTH_TAB_BUSY", "An Auth Tab is already open", null)
        return@AsyncFunction
      }
      var settled = false
      lateinit var destroyed: LifecycleEventObserver
      // Settles the call once, and frees the module for the next tap.
      fun settle(answer: () -> Unit) {
        if (settled) return
        settled = true
        activity.lifecycle.removeObserver(destroyed)
        open?.unregister()
        open = null
        answer()
      }
      // An activity recreated while the tab is open, such as after a locale or font-size change, never delivers this
      // launcher's result. The sign-in then ends as if the person closed it, so the shell isn't left waiting and the
      // next tap opens a new tab.
      destroyed = LifecycleEventObserver { _, event -> if (event == Lifecycle.Event.ON_DESTROY) settle { promise.resolve(null) } }
      activity.lifecycle.addObserver(destroyed)
      // A key of its own: a result the system saved for a tab opened before the process died must never answer this tap.
      val launchKey = "praetorium-auth-tab-${UUID.randomUUID()}"
      // The registry's own register, unlike a lifecycle owner's, works after the activity has started. Auth Tab's own
      // result contract can't be built outside its library, so this reads the result it wraps: the returned address is
      // the result intent's data.
      val launcher = activity.activityResultRegistry.register(launchKey, ActivityResultContracts.StartActivityForResult()) { result ->
        val returned: Uri? = result.data?.data
        settle {
          when {
            result.resultCode == AuthTabIntent.RESULT_OK && returned != null && isExpectedReturn(returned, host, path) -> promise.resolve(returned.toString())
            result.resultCode == AuthTabIntent.RESULT_CANCELED -> promise.resolve(null)
            else -> promise.reject("ERR_AUTH_TAB_REFUSED", "Auth Tab did not return a verified address", null)
          }
        }
      }
      open = launcher
      val authTab = AuthTabIntent.Builder().build()
      authTab.intent.setPackage(browser)
      try {
        authTab.launch(launcher, Uri.parse(url), host, path)
      } catch (error: Exception) {
        settle { promise.reject("ERR_AUTH_TAB_UNSUPPORTED", "Auth Tab could not open", error) }
      }
    }.runOnQueue(Queues.MAIN)
  }

  /** The default browser, only when it supports Auth Tab. */
  private fun authTabBrowser(): String? {
    val context = appContext.reactContext ?: return null
    val browser = CustomTabsClient.getPackageName(context, null) ?: return null
    return if (CustomTabsClient.isAuthTabSupported(context, browser)) browser else null
  }

  private fun isExpectedReturn(returned: Uri, host: String, path: String) =
    returned.scheme == "https" && returned.host == host && returned.path == path
}
