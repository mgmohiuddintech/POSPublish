package expo.modules.beanzcustomerdisplay

import android.app.Presentation
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Color
import android.graphics.Typeface
import android.util.TypedValue
import android.view.Display
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import org.json.JSONArray
import org.json.JSONObject

/** The window on the customer-facing screen. It is redrawn from each message the app sends. */
class CustomerScreen(outer: Context, display: Display) : Presentation(outer, display) {
  // The ads page sits at the bottom and stays loaded; an order is drawn over it and taken away again.
  private val frame: FrameLayout by lazy { FrameLayout(context) }
  private var framed = false

  private fun whole(): FrameLayout.LayoutParams =
    FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT)

  /** Half of the screen: side by side on a wide screen, one above the other on a tall one. */
  private fun half(last: Boolean): FrameLayout.LayoutParams {
    val size = context.resources.displayMetrics
    val wide = size.widthPixels >= size.heightPixels
    val params =
      if (wide) FrameLayout.LayoutParams(size.widthPixels / 2, ViewGroup.LayoutParams.MATCH_PARENT)
      else FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, size.heightPixels / 2)
    params.gravity = if (wide) (if (last) Gravity.RIGHT else Gravity.LEFT) else (if (last) Gravity.BOTTOM else Gravity.TOP)
    return params
  }

  /**
   * Puts `order` on the screen, over the ads page when there is one; with no order the ads page shows.
   * With `split` the two share the screen instead, the ads on the right (or bottom) when `adsLast`.
   * The ads page is never taken out, so it stays loaded. Sharing the screen, it keeps the whole screen's
   * size and is drawn at half scale against its edge, so the whole ad shows, smaller, instead of being cut.
   */
  private fun place(order: View?, ads: WebView?, split: Boolean = false, adsLast: Boolean = false) {
    if (!framed) {
      frame.setBackgroundColor(Color.BLACK)
      setContentView(frame)
      framed = true
    }
    val shared = split && order != null && ads != null
    if (ads != null) {
      if (ads.parent !== frame) {
        (ads.parent as? ViewGroup)?.removeView(ads)
        frame.addView(ads, 0, whole())
      } else {
        ads.layoutParams = whole()
      }
      val size = context.resources.displayMetrics
      val wide = size.widthPixels >= size.heightPixels
      val width = size.widthPixels.toFloat()
      val height = size.heightPixels.toFloat()
      // Shrinking towards a point on the ads' own edge leaves them centred in their half.
      ads.pivotX = if (!shared || !wide) width / 2 else if (adsLast) width else 0f
      ads.pivotY = if (!shared || wide) height / 2 else if (adsLast) height else 0f
      ads.scaleX = if (shared) 0.5f else 1f
      ads.scaleY = if (shared) 0.5f else 1f
    }
    for (index in frame.childCount - 1 downTo 0) {
      val child = frame.getChildAt(index)
      if (child !== ads) frame.removeViewAt(index)
    }
    if (order != null) frame.addView(order, if (shared) half(!adsLast) else whole())
  }

  /** Lets go of the ads page before this window closes, so the page itself stays loaded. */
  fun release(ads: WebView?) {
    if (ads != null && ads.parent === frame) frame.removeView(ads)
  }

  // The item list now on the screen and how many items it holds; null while ads or the welcome text show.
  private var itemScroll: ScrollView? = null
  private var shown = 0

  /** Follows the cashier's own list, which the customer cannot scroll: 0 is the top, 1 the newest items. */
  fun scrollTo(share: Double) {
    val view = itemScroll ?: return
    val content = view.getChildAt(0) ?: return
    val range = (content.height - view.height).coerceAtLeast(0)
    view.scrollTo(0, (range * share.coerceIn(0.0, 1.0)).toInt())
  }

  private var logoPath: String = ""
  private var logo: Bitmap? = null

  private fun dp(value: Float): Int =
    TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, value, context.resources.displayMetrics).toInt()

  private fun colour(data: JSONObject, key: String, fallback: Int): Int =
    try {
      Color.parseColor(data.optString(key, ""))
    } catch (error: Throwable) {
      fallback
    }

  private fun label(value: String, sp: Float, colour: Int, bold: Boolean, gravity: Int): TextView {
    val view = TextView(context)
    view.text = value
    view.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp)
    view.setTextColor(colour)
    view.gravity = gravity
    if (bold) view.setTypeface(Typeface.DEFAULT, Typeface.BOLD)
    return view
  }

  private fun weighted(view: View): View {
    view.layoutParams = LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1f)
    return view
  }

  private fun sized(view: View, widthDp: Float): View {
    view.layoutParams = LinearLayout.LayoutParams(dp(widthDp), ViewGroup.LayoutParams.WRAP_CONTENT)
    return view
  }

  private fun row(): LinearLayout {
    val view = LinearLayout(context)
    view.orientation = LinearLayout.HORIZONTAL
    view.gravity = Gravity.CENTER_VERTICAL
    view.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT)
    return view
  }

  private fun line(colour: Int): View {
    val view = View(context)
    view.setBackgroundColor(colour)
    view.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(1f))
    return view
  }

  /** The saved logo file, read once per file; null when there is none or it cannot be read. */
  private fun logoOf(path: String): Bitmap? {
    if (path == logoPath) return logo
    logoPath = path
    logo = try {
      if (path.startsWith("file://")) BitmapFactory.decodeFile(path.removePrefix("file://")) else null
    } catch (error: Throwable) {
      null
    }
    return logo
  }

  /** `ads` is the loaded ads page, or null when the branch has none or it is open on the till's own screen. */
  fun render(data: JSONObject, ads: WebView?) {
    val empty = (data.optJSONArray("lines")?.length() ?: 0) == 0
    // Where the ads go: "full" alone, "half" beside the order, "hidden" under it. An app that sends no
    // place shows the ads alone while no order is open and the order alone after that.
    val adsPlace = data.optString("adsPlace", if (empty) "full" else "hidden")
    val split = adsPlace == "half"
    val adsLast = data.optString("adsSide", "left") == "right"
    if (ads != null && adsPlace == "full") {
      itemScroll = null
      shown = 0
      place(null, ads)
      return
    }
    val brand = colour(data, "brand", Color.rgb(200, 23, 31))
    val onBrand = colour(data, "onBrand", Color.WHITE)
    val ink = colour(data, "text", Color.rgb(15, 23, 42))
    val muted = colour(data, "muted", Color.rgb(100, 116, 139))
    val ground = colour(data, "background", Color.WHITE)
    val rule = colour(data, "rule", Color.rgb(226, 232, 240))
    val edge = dp(24f)

    val root = LinearLayout(context)
    root.orientation = LinearLayout.VERTICAL
    root.setBackgroundColor(ground)

    val header = row()
    header.setBackgroundColor(brand)
    header.setPadding(edge, dp(16f), edge, dp(16f))
    val picture = logoOf(data.optString("logo", ""))
    if (picture != null) {
      val image = ImageView(context)
      image.setImageBitmap(picture)
      image.scaleType = ImageView.ScaleType.FIT_CENTER
      val params = LinearLayout.LayoutParams(dp(56f), dp(56f))
      params.rightMargin = dp(16f)
      image.layoutParams = params
      header.addView(image)
    }
    val names = LinearLayout(context)
    names.orientation = LinearLayout.VERTICAL
    names.addView(label(data.optString("title", ""), 26f, onBrand, true, Gravity.START))
    val subtitle = data.optString("subtitle", "")
    if (subtitle.isNotEmpty()) names.addView(label(subtitle, 16f, onBrand, false, Gravity.START))
    header.addView(weighted(names))
    root.addView(header)

    val lines: JSONArray = data.optJSONArray("lines") ?: JSONArray()
    if (lines.length() == 0) {
      val welcome = LinearLayout(context)
      welcome.orientation = LinearLayout.VERTICAL
      welcome.gravity = Gravity.CENTER
      welcome.setPadding(edge, edge, edge, edge)
      welcome.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
      welcome.addView(label(data.optString("welcome", ""), 40f, ink, true, Gravity.CENTER))
      val note = data.optString("welcomeNote", "")
      if (note.isNotEmpty()) welcome.addView(label(note, 20f, muted, false, Gravity.CENTER))
      root.addView(welcome)
      itemScroll = null
      shown = 0
      place(root, ads, split, adsLast)
      return
    }

    val columns = data.optJSONArray("columns") ?: JSONArray()
    val heads = row()
    heads.setPadding(edge, dp(12f), edge, dp(12f))
    // A unit price column sits between the item and its quantity when the branch chose that layout.
    val unitColumn = data.optString("unitColumn", "")
    heads.addView(weighted(label(columns.optString(0, ""), 15f, muted, true, Gravity.START)))
    if (unitColumn.isNotEmpty()) heads.addView(sized(label(unitColumn, 15f, muted, true, Gravity.END), 130f))
    heads.addView(sized(label(columns.optString(1, ""), 15f, muted, true, Gravity.CENTER), 90f))
    heads.addView(sized(label(columns.optString(2, ""), 15f, muted, true, Gravity.END), 150f))
    root.addView(heads)
    root.addView(line(rule))

    val scroll = ScrollView(context)
    scroll.layoutParams = LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1f)
    val list = LinearLayout(context)
    list.orientation = LinearLayout.VERTICAL
    list.setPadding(edge, 0, edge, 0)
    for (index in 0 until lines.length()) {
      val item = lines.optJSONObject(index) ?: continue
      val entry = row()
      entry.setPadding(0, dp(12f), 0, dp(12f))
      val name = LinearLayout(context)
      name.orientation = LinearLayout.VERTICAL
      name.addView(label(item.optString("name", ""), 22f, ink, true, Gravity.START))
      val detail = item.optString("detail", "")
      if (detail.isNotEmpty() && unitColumn.isEmpty()) name.addView(label(detail, 16f, muted, false, Gravity.START))
      val offer = item.optString("offer", "")
      if (offer.isNotEmpty()) name.addView(label(offer, 16f, brand, false, Gravity.START))
      entry.addView(weighted(name))
      if (unitColumn.isNotEmpty()) entry.addView(sized(label(item.optString("unit", ""), 22f, ink, false, Gravity.END), 130f))
      entry.addView(sized(label(item.optString("quantity", ""), 22f, ink, true, Gravity.CENTER), 90f))
      entry.addView(sized(label(item.optString("amount", ""), 22f, ink, true, Gravity.END), 150f))
      list.addView(entry)
      if (index < lines.length() - 1) list.addView(line(rule))
    }
    scroll.addView(list)
    root.addView(scroll)
    root.addView(line(rule))

    val totals = data.optJSONArray("totals") ?: JSONArray()
    val foot = LinearLayout(context)
    foot.orientation = LinearLayout.VERTICAL
    foot.setPadding(edge, dp(12f), edge, dp(16f))
    for (index in 0 until totals.length()) {
      val total = totals.optJSONObject(index) ?: continue
      val strong = total.optBoolean("strong", false)
      val entry = row()
      entry.setPadding(0, dp(4f), 0, dp(4f))
      entry.addView(weighted(label(total.optString("label", ""), if (strong) 32f else 20f, if (strong) ink else muted, strong, Gravity.START)))
      entry.addView(label(total.optString("value", ""), if (strong) 32f else 20f, ink, strong, Gravity.END))
      foot.addView(entry)
    }
    root.addView(foot)

    // A new item is the last one: bring it into view. Any other change keeps the place the cashier scrolled to.
    val grew = lines.length() > shown
    val before = itemScroll?.scrollY ?: 0
    itemScroll = scroll
    shown = lines.length()
    place(root, ads, split, adsLast)
    scroll.post { if (grew) scroll.fullScroll(View.FOCUS_DOWN) else scroll.scrollTo(0, before) }
  }
}
