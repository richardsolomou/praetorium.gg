package gg.praetorium.authtab

import android.content.Intent
import androidx.activity.result.ActivityResult
import androidx.activity.result.ActivityResultCallback
import androidx.activity.result.ActivityResultLauncher
import androidx.activity.result.ActivityResultRegistry
import androidx.activity.result.contract.ActivityResultContracts
import java.util.UUID

/**
 * Registers one Auth Tab launch under a key no other launch has used, in this process or an earlier one.
 *
 * When Android closes the app while the tab is open, the registry keeps the launch's key in the activity's saved state,
 * and the tab's answer waits under that key once the app restarts. Registering a key again hands that answer over at
 * once, before the launch opens anything, so a key that restarts with the process, such as a launch count, would end
 * the next sign-in with the earlier one's answer, whose caller died with the process.
 */
internal fun ActivityResultRegistry.registerAuthTabLaunch(callback: ActivityResultCallback<ActivityResult>): ActivityResultLauncher<Intent> =
  register("praetorium-auth-tab-${UUID.randomUUID()}", ActivityResultContracts.StartActivityForResult(), callback)
