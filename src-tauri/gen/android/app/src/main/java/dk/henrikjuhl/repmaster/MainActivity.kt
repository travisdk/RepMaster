package dk.henrikjuhl.repmaster

import android.os.Bundle
import android.view.View
import android.webkit.JavascriptInterface
import android.webkit.WebView
import android.view.WindowManager
import androidx.activity.OnBackPressedCallback
import androidx.activity.enableEdgeToEdge
import androidx.core.view.ViewCompat
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
    // the page stays clear of the status bar, the navigation bar, a notch and the keyboard
    val content = findViewById<View>(android.R.id.content)
    ViewCompat.setOnApplyWindowInsetsListener(content) { view, insets ->
      val safe = insets.getInsets(
        WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime()
      )
      view.setPadding(safe.left, safe.top, safe.right, safe.bottom)
      WindowInsetsCompat.CONSUMED
    }
    setDarkBars(false)
  }

  override fun onWebViewCreate(webView: WebView) {
    webView.addJavascriptInterface(Bars(), "RepMasterAndroid")
    // back closes what is open, then goes back a page (src/ui/androidBack.ts); on the first page the app is put away
    onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
      override fun handleOnBackPressed() {
        webView.evaluateJavascript("window.__repmasterBack ? window.__repmasterBack() : false") { handled ->
          if (handled != "true") moveTaskToBack(true)
        }
      }
    })
  }

  /** The strips behind the system's bars take the app's background colour, their icons the opposite. */
  private fun setDarkBars(dark: Boolean) {
    window.decorView.setBackgroundColor(if (dark) 0xFF1B1E1C.toInt() else 0xFFF6F5F1.toInt())
    val bars = WindowCompat.getInsetsController(window, window.decorView)
    bars.isAppearanceLightStatusBars = !dark
    bars.isAppearanceLightNavigationBars = !dark
  }

  inner class Bars {
    @JavascriptInterface
    fun setDark(dark: Boolean) = runOnUiThread { setDarkBars(dark) }

    /** While something the user started is running (src/ui/keepScreenOn.ts). A flag of the window: no permission. */
    @JavascriptInterface
    fun keepScreenOn(on: Boolean) = runOnUiThread {
      if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
      else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    }
  }
}
