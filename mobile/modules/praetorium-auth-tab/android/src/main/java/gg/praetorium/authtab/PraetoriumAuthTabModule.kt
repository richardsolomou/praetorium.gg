package gg.praetorium.authtab

import android.net.Uri
import androidx.activity.ComponentActivity
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.contract.ActivityResultContracts
import androidx.browser.auth.AuthTabIntent
import androidx.browser.customtabs.CustomTabsClient
import expo.modules.kotlin.Promise
import expo.modules.kotlin.functions.Queues
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Opens a provider sign-in in Chrome's Auth Tab, which hands back only an https address Digital Asset Links verify
 * belongs to this app. It never falls back to a Custom Tab: a browser without Auth Tab reports unsupported, and the shell
 * offers password sign-in instead.
 */
class PraetoriumAuthTabModule : Module() {
  private var launches = 0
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
      launches += 1
      // The registry's own register, unlike a lifecycle owner's, works after the activity has started. Auth Tab's own
      // result contract can't be built outside its library, so this reads the result it wraps: the returned address is
      // the result intent's data.
      val launcher = activity.activityResultRegistry.register("praetorium-auth-tab-$launches", ActivityResultContracts.StartActivityForResult()) { result ->
        open?.unregister()
        open = null
        val returned: Uri? = result.data?.data
        when {
          result.resultCode == AuthTabIntent.RESULT_OK && returned != null && isExpectedReturn(returned, host, path) -> promise.resolve(returned.toString())
          result.resultCode == AuthTabIntent.RESULT_CANCELED -> promise.resolve(null)
          else -> promise.reject("ERR_AUTH_TAB_REFUSED", "Auth Tab did not return a verified address", null)
        }
      }
      open = launcher
      val authTab = AuthTabIntent.Builder().build()
      authTab.intent.setPackage(browser)
      try {
        authTab.launch(launcher, Uri.parse(url), host, path)
      } catch (error: Exception) {
        launcher.unregister()
        open = null
        promise.reject("ERR_AUTH_TAB_UNSUPPORTED", "Auth Tab could not open", error)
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
