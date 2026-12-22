package gg.praetorium.authtab

import android.app.Activity
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.result.ActivityResult
import androidx.activity.result.ActivityResultRegistry
import androidx.activity.result.contract.ActivityResultContract
import androidx.core.app.ActivityOptionsCompat
import org.junit.Assert.assertEquals
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner

@RunWith(RobolectricTestRunner::class)
class AuthTabRegistrationTest {
  /** An activity's result registry, without the activity: it records each launch's request code. */
  private class Registry : ActivityResultRegistry() {
    val launched = mutableListOf<Int>()

    override fun <I, O> onLaunch(requestCode: Int, contract: ActivityResultContract<I, O>, input: I, options: ActivityOptionsCompat?) {
      launched += requestCode
    }
  }

  @Test
  fun `a sign-in after Android closed the app mid-sign-in gets only its own answer`() {
    val beforeClose = Registry()
    beforeClose.registerAuthTabLaunch {}.launch(Intent())
    val savedState = Bundle().also(beforeClose::onSaveInstanceState)
    // The restarted app restores the registry, and the open tab's answer arrives before anyone taps again.
    val afterRestart = Registry().apply { onRestoreInstanceState(savedState) }
    afterRestart.dispatchResult(beforeClose.launched.single(), Activity.RESULT_OK, answer("stale"))

    val answers = mutableListOf<ActivityResult>()
    afterRestart.registerAuthTabLaunch { answers += it }.launch(Intent())
    afterRestart.dispatchResult(afterRestart.launched.single(), Activity.RESULT_OK, answer("fresh"))

    assertEquals(listOf(address("fresh")), answers.map { it.data?.dataString })
  }

  private fun address(code: String) = "https://praetorium.gg/native-auth/return?code=$code"

  private fun answer(code: String) = Intent().setData(Uri.parse(address(code)))
}
