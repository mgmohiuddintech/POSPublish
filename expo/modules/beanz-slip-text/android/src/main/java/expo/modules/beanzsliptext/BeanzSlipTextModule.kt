package expo.modules.beanzsliptext

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.graphics.Typeface
import android.text.Layout
import android.text.StaticLayout
import android.text.TextDirectionHeuristics
import android.text.TextPaint
import android.util.Base64
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import org.json.JSONObject

/**
 * Draws one line of a printout as printer dots, so receipt printers that only know Latin letters can print
 * Arabic. The app sends the text and the paper's width; nothing here reads or stores a sale.
 */
class BeanzSlipTextModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("BeanzSlipText")

    Function("render") { payload: String ->
      val drawn: String = draw(JSONObject(payload))
      drawn
    }
  }

  /** A paragraph laid out left to right inside `width`, so a label that starts in English stays at the left. */
  private fun paragraph(text: String, paint: TextPaint, width: Int, alignment: Layout.Alignment): StaticLayout {
    return StaticLayout.Builder.obtain(text, 0, text.length, paint, width)
      .setAlignment(alignment)
      .setTextDirection(TextDirectionHeuristics.LTR)
      .setIncludePad(false)
      .build()
  }

  private fun draw(input: JSONObject): String {
    val width = input.optInt("width", 576).coerceIn(64, 1200)
    val left = input.optString("left", "")
    val right = input.optString("right", "")
    val paint = TextPaint(TextPaint.ANTI_ALIAS_FLAG)
    paint.color = Color.BLACK
    paint.textSize = input.optDouble("size", 24.0).toFloat()
    paint.typeface = Typeface.create(Typeface.DEFAULT, if (input.optBoolean("bold", false)) Typeface.BOLD else Typeface.NORMAL)

    val gap = 12
    val rightWidth = if (right.isEmpty()) 0 else Math.ceil(paint.measureText(right).toDouble()).toInt().coerceIn(1, width / 2)
    val leftWidth = (width - rightWidth - (if (rightWidth > 0) gap else 0)).coerceAtLeast(32)
    val leftAlignment = if (input.optBoolean("center", false)) Layout.Alignment.ALIGN_CENTER else Layout.Alignment.ALIGN_NORMAL
    val leftText = paragraph(left, paint, leftWidth, leftAlignment)
    val rightText = if (rightWidth > 0) paragraph(right, paint, rightWidth, Layout.Alignment.ALIGN_OPPOSITE) else null
    val height = (Math.max(leftText.height, rightText?.height ?: 0) + 6).coerceIn(8, 2000)

    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888)
    val canvas = Canvas(bitmap)
    canvas.drawColor(Color.WHITE)
    canvas.save()
    canvas.translate(0f, 3f)
    leftText.draw(canvas)
    canvas.restore()
    if (rightText != null) {
      canvas.save()
      canvas.translate((width - rightWidth).toFloat(), 3f)
      rightText.draw(canvas)
      canvas.restore()
    }

    val pixels = IntArray(width * height)
    bitmap.getPixels(pixels, 0, width, 0, 0, width, height)
    bitmap.recycle()
    val rowBytes = (width + 7) / 8
    val bits = ByteArray(rowBytes * height)
    for (y in 0 until height) {
      for (x in 0 until width) {
        val pixel = pixels[y * width + x]
        val light = (Color.red(pixel) * 299 + Color.green(pixel) * 587 + Color.blue(pixel) * 114) / 1000
        if (light < 150) {
          val at = y * rowBytes + (x shr 3)
          bits[at] = (bits[at].toInt() or (0x80 shr (x and 7))).toByte()
        }
      }
    }
    return JSONObject()
      .put("width", rowBytes * 8)
      .put("height", height)
      .put("bits", Base64.encodeToString(bits, Base64.NO_WRAP))
      .toString()
  }
}
