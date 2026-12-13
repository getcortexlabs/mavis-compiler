package mavis.generated

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.hardware.biometrics.BiometricManager
import android.hardware.biometrics.BiometricPrompt
import android.location.LocationManager
import android.net.Uri
import android.os.Build
import android.os.CancellationSignal
import android.view.HapticFeedbackConstants
import android.widget.Toast
import androidx.core.content.ContextCompat
import androidx.core.location.LocationManagerCompat
import kotlinx.coroutines.suspendCancellableCoroutine
import kotlin.coroutines.resume

private fun mvContext(): Context? = MvPermissions.activity ?: MvPermissions.context

private fun Context.mvStart(intent: Intent): Boolean {
    if (MvPermissions.activity == null) intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return runCatching { startActivity(intent) }.isSuccess
}

/** Opens a link in the app that handles it, as the browser does a web address. Gives whether it opened. */
suspend fun openUrl(url: String): Boolean =
    mvContext()?.mvStart(Intent(Intent.ACTION_VIEW, Uri.parse(url))) ?: false

/** Offers a text to the apps and people the platform shares with. */
fun share(text: String) {
    val send = Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text)
    mvContext()?.mvStart(Intent.createChooser(send, null))
}

/** Puts a text on the clipboard. */
fun copyToClipboard(text: String) {
    mvContext()?.getSystemService(ClipboardManager::class.java)?.setPrimaryClip(ClipData.newPlainText("text", text))
}

/** The text on the clipboard, when there is one. */
suspend fun readClipboard(): String? {
    val context = mvContext() ?: return null
    val clip = context.getSystemService(ClipboardManager::class.java)?.primaryClip ?: return null
    return if (clip.itemCount == 0) null else clip.getItemAt(0).coerceToText(context)?.toString()
}

/** A tap that is felt: light, medium or heavy, the success, warning or error of something, or a selection. */
fun haptic(kind: String) {
    val view = MvPermissions.activity?.window?.decorView ?: return
    val modern = Build.VERSION.SDK_INT >= 30
    view.performHapticFeedback(
        when (kind) {
            "success" -> if (modern) HapticFeedbackConstants.CONFIRM else HapticFeedbackConstants.VIRTUAL_KEY
            "warning", "error" -> if (modern) HapticFeedbackConstants.REJECT else HapticFeedbackConstants.LONG_PRESS
            "selection" -> HapticFeedbackConstants.CLOCK_TICK
            "light" -> HapticFeedbackConstants.KEYBOARD_TAP
            "heavy" -> HapticFeedbackConstants.LONG_PRESS
            else -> HapticFeedbackConstants.VIRTUAL_KEY
        },
    )
}

/** Asks the person to show it is them, with a fingerprint, their face or the lock of the screen. */
suspend fun confirmWithBiometrics(reason: String): Boolean {
    val activity = MvPermissions.activity ?: return false
    if (Build.VERSION.SDK_INT < 28) return false
    return suspendCancellableCoroutine { continuation ->
        val done = { passed: Boolean -> if (continuation.isActive) continuation.resume(passed) }
        val cancel = CancellationSignal()
        val prompt = BiometricPrompt.Builder(activity).setTitle(reason)
        if (Build.VERSION.SDK_INT >= 30)
            prompt.setAllowedAuthenticators(
                BiometricManager.Authenticators.BIOMETRIC_STRONG or BiometricManager.Authenticators.DEVICE_CREDENTIAL,
            )
        else prompt.setNegativeButton(activity.getString(android.R.string.cancel), activity.mainExecutor) { _, _ -> done(false) }
        prompt.build().authenticate(cancel, activity.mainExecutor, object : BiometricPrompt.AuthenticationCallback() {
            override fun onAuthenticationSucceeded(result: BiometricPrompt.AuthenticationResult) = done(true)
            override fun onAuthenticationError(code: Int, message: CharSequence) = done(false)
        })
        continuation.invokeOnCancellation { cancel.cancel() }
    }
}

/** Where the device is, as its latitude and longitude, once the person allows it. */
suspend fun currentLocation(reason: String): List<Double>? {
    val wanted = arrayOf("android.permission.ACCESS_COARSE_LOCATION", "android.permission.ACCESS_FINE_LOCATION")
    if (!mvAsk(wanted) { given -> given.any { it } }) return null
    val context = mvContext() ?: return null
    val manager = context.getSystemService(LocationManager::class.java) ?: return null
    val providers = buildList {
        if (Build.VERSION.SDK_INT >= 31) add(LocationManager.FUSED_PROVIDER)
        add(LocationManager.NETWORK_PROVIDER)
        add(LocationManager.GPS_PROVIDER)
    }
    val provider = providers.firstOrNull { runCatching { manager.isProviderEnabled(it) }.getOrDefault(false) } ?: return null
    return suspendCancellableCoroutine { continuation ->
        val cancel = CancellationSignal()
        try {
            LocationManagerCompat.getCurrentLocation(manager, provider, cancel, ContextCompat.getMainExecutor(context)) { found ->
                if (continuation.isActive) continuation.resume(found?.let { listOf(it.latitude, it.longitude) })
            }
        } catch (_: SecurityException) {
            if (continuation.isActive) continuation.resume(null)
        }
        continuation.invokeOnCancellation { cancel.cancel() }
    }
}

/** Has TalkBack read a message out, when it is on. */
@Suppress("DEPRECATION")
fun announce(message: String) {
    MvPermissions.activity?.window?.decorView?.announceForAccessibility(message)
}

/** Shows a short message over the app, which goes away by itself. */
fun showToast(message: String) {
    val context = mvContext() ?: return
    Toast.makeText(context, message, Toast.LENGTH_SHORT).show()
}
