package dev.mavis.relay

import android.app.AlertDialog
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.FrameMetrics
import android.view.Window
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import dev.mavis.relay.ui.Relay
import java.util.Locale
import kotlin.math.ceil

class MainActivity : ComponentActivity() {
    private val main = Handler(Looper.getMainLooper())
    private var listener: Window.OnFrameMetricsAvailableListener? = null

    override fun onCreate(savedInstanceState: Bundle?) {
        setTheme(R.style.RelayHostTheme)
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 31) splashScreen.setOnExitAnimationListener { it.remove() }
        setContent {
            Box(Modifier.fillMaxSize().background(Color(0xFF0B0B0B))
                .windowInsetsPadding(WindowInsets.safeDrawing.only(WindowInsetsSides.Horizontal + WindowInsetsSides.Top))
                .imePadding()) {
                Relay(onMeasure = ::measure)
            }
        }
    }

    // The benchmark driver leaves this opt-in panel closed for the measured comparisons.
    private fun measure() {
        if (Build.VERSION.SDK_INT < 24) {
            Toast.makeText(this, "Frame metrics need Android 7 or later.", Toast.LENGTH_SHORT).show()
            return
        }
        if (listener != null) return
        val frames = mutableListOf<Long>()
        var dropped = 0
        val observer = Window.OnFrameMetricsAvailableListener { _, metrics, missed ->
            val nanos = metrics.getMetric(FrameMetrics.TOTAL_DURATION)
            if (nanos >= 0) frames.add(nanos)
            dropped += missed
        }
        listener = observer
        window.addOnFrameMetricsAvailableListener(observer, main)
        Toast.makeText(this, "Scroll through the chat for six seconds.", Toast.LENGTH_SHORT).show()
        main.postDelayed({
            window.removeOnFrameMetricsAvailableListener(observer)
            listener = null
            frames.sort()
            val report = if (frames.isEmpty()) "No frames sampled. Try again." else {
                val p95 = frames[ceil(frames.size * .95).toInt() - 1] / 1e6
                String.format(Locale.US, "Native frame p95 %.1f ms · %d frames · %d missing reports", p95, frames.size, dropped)
            }
            AlertDialog.Builder(this).setTitle("Scroll performance").setMessage(report)
                .setPositiveButton("Done", null).show()
        }, 6000)
    }

    override fun onDestroy() {
        main.removeCallbacksAndMessages(null)
        if (Build.VERSION.SDK_INT >= 24) listener?.let(window::removeOnFrameMetricsAvailableListener)
        super.onDestroy()
    }
}
