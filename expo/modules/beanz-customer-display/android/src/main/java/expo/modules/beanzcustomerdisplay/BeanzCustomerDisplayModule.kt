package expo.modules.beanzcustomerdisplay

import android.app.Activity
import android.app.Dialog
import android.content.Context
import android.graphics.Color
import android.hardware.display.DisplayManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.view.Display
import android.view.ViewGroup
import android.view.WindowManager
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.UUID
import org.json.JSONObject

/**
 * Shows the open order on the till's second, customer-facing screen. The app sends ready-made text as JSON;
 * nothing here prices, stores or reads an order.
 */
class BeanzCustomerDisplayModule : Module() {
  private val main = Handler(Looper.getMainLooper())
  private var screen: CustomerScreen? = null
  // The branch's ads page. It is loaded once and kept, and the passcode it accepts is kept on the till
  // (AdsPasscode), so it is typed once and filled in by itself after that.
  private var ads: WebView? = null
  @Volatile private var adsUrl: String = ""
  // Known only to the script this module puts in the ads page, so nothing framed inside that page can save a passcode.
  @Volatile private var adsToken: String = ""
  private var adsOwner: Activity? = null
  /** The ads page open on the till's own screen, where its passcode is typed. */
  private var entry: Dialog? = null
  private var lastPayload: String? = null

  override fun definition() = ModuleDefinition {
    Name("BeanzCustomerDisplay")

    Function("hasScreen") {
      val found: Boolean = secondDisplay() != null
      found
    }

    Function("show") { payload: String ->
      main.post { showNow(payload) }
      true
    }

    Function("hide") {
      main.post {
        lastPayload = null
        close()
      }
      true
    }

    Function("scroll") { share: Double ->
      main.post { screen?.scrollTo(share) }
      true
    }

    Function("openAds") { url: String, done: String ->
      main.post { enterPasscode(url, done) }
      true
    }

    OnActivityDestroys {
      close()
      dropAds()
    }

    OnDestroy {
      main.post {
        close()
        dropAds()
      }
    }
  }

  /** The customer-facing screen: a presentation display, or failing that any screen besides the till's own. */
  private fun secondDisplay(): Display? {
    val context = appContext.reactContext ?: return null
    val manager = context.getSystemService(Context.DISPLAY_SERVICE) as? DisplayManager ?: return null
    val forCustomers = manager.getDisplays(DisplayManager.DISPLAY_CATEGORY_PRESENTATION)
    if (forCustomers.isNotEmpty()) return forCustomers[0]
    return manager.displays.firstOrNull { it.displayId != Display.DEFAULT_DISPLAY }
  }

  /** The loaded ads page for `url`, made on first use; null for no link or when a page cannot be made. */
  private fun adsFor(activity: Activity, url: String): WebView? {
    if (!url.startsWith("https://")) {
      dropAds()
      return null
    }
    if (adsOwner !== activity) dropAds()
    return try {
      var view = ads
      if (view == null) {
        view = WebView(activity)
        view.settings.javaScriptEnabled = true
        view.settings.domStorageEnabled = true
        view.settings.mediaPlaybackRequiresUserGesture = false
        adsToken = UUID.randomUUID().toString()
        view.addJavascriptInterface(AdsBridge(), "BeanzAds")
        view.webViewClient = object : WebViewClient() {
          // The page stays on the ads site, so the kept passcode is never typed anywhere else.
          override fun shouldOverrideUrlLoading(page: WebView, request: WebResourceRequest): Boolean =
            request.isForMainFrame && !sameSite(request.url?.toString())

          override fun onPageFinished(page: WebView, url: String?) {
            if (!sameSite(url)) return
            val kept = AdsPasscode.read(page.context.applicationContext, adsUrl)
            page.evaluateJavascript(AdsPasscode.script(adsToken, kept), null)
          }
        }
        view.setBackgroundColor(Color.BLACK)
        ads = view
        adsOwner = activity
        adsUrl = ""
      }
      if (adsUrl != url) {
        adsUrl = url
        view.loadUrl(url)
      }
      view
    } catch (error: Throwable) {
      // A device without a web view still shows the order.
      dropAds()
      null
    }
  }

  private fun sameSite(url: String?): Boolean {
    val link = adsUrl
    if (url == null || link.isEmpty()) return false
    return try {
      val host = Uri.parse(link).host
      host != null && host == Uri.parse(url).host
    } catch (error: Throwable) {
      false
    }
  }

  /** What the script in the ads page reports: the passcode the page accepted, or that the kept one is wrong. */
  private inner class AdsBridge {
    @JavascriptInterface
    fun saved(token: String, code: String) {
      val context = appContext.reactContext?.applicationContext ?: return
      if (token.isNotEmpty() && token == adsToken) AdsPasscode.save(context, adsUrl, code)
    }

    @JavascriptInterface
    fun rejected(token: String) {
      val context = appContext.reactContext?.applicationContext ?: return
      if (token.isNotEmpty() && token == adsToken) AdsPasscode.forget(context, adsUrl)
    }
  }

  private fun dropAds() {
    try {
      entry?.dismiss()
    } catch (error: Throwable) {
      // Already gone.
    }
    entry = null
    val view = ads ?: return
    ads = null
    adsOwner = null
    adsUrl = ""
    try {
      (view.parent as? ViewGroup)?.removeView(view)
      view.destroy()
    } catch (error: Throwable) {
      // Already gone.
    }
  }

  /** Shows the ads page on the till's own screen with a Done button; closing it gives the page back to the customer screen. */
  private fun enterPasscode(url: String, done: String) {
    val activity = appContext.currentActivity ?: return
    if (activity.isFinishing || entry != null) return
    val view = adsFor(activity, url) ?: return
    try {
      (view.parent as? ViewGroup)?.removeView(view)
      val box = LinearLayout(activity)
      box.orientation = LinearLayout.VERTICAL
      box.setBackgroundColor(Color.BLACK)
      box.addView(view, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f))
      val close = Button(activity)
      close.text = done
      box.addView(close, LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT))
      val dialog = Dialog(activity, android.R.style.Theme_Black_NoTitleBar)
      dialog.setContentView(box)
      dialog.window?.setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)
      dialog.window?.setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
      close.setOnClickListener { dialog.dismiss() }
      dialog.setOnDismissListener {
        box.removeView(view)
        entry = null
        // The page goes back under the customer screen, still signed in.
        lastPayload?.let { showNow(it) }
      }
      entry = dialog
      // The customer screen lets go of the page while it is on the till's screen.
      lastPayload?.let { showNow(it) }
      dialog.show()
    } catch (error: Throwable) {
      entry = null
    }
  }

  private fun showNow(payload: String) {
    lastPayload = payload
    val activity = appContext.currentActivity
    val display = secondDisplay()
    if (activity == null || activity.isFinishing || display == null) {
      close()
      return
    }
    try {
      var current = screen
      if (current == null || current.display.displayId != display.displayId || current.ownerActivity !== activity) {
        close()
        current = CustomerScreen(activity, display)
        current.setOwnerActivity(activity)
        current.show()
        screen = current
      }
      val data = JSONObject(payload)
      val page = adsFor(activity, data.optString("ads", ""))
      current.render(data, if (entry == null) page else null)
    } catch (error: Throwable) {
      close()
    }
  }

  private fun close() {
    try {
      screen?.release(ads)
      screen?.dismiss()
    } catch (error: Throwable) {
      // The screen was unplugged or its window is already gone.
    }
    screen = null
  }
}
