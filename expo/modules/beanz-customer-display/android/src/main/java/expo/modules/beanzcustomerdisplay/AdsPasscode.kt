package expo.modules.beanzcustomerdisplay

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import org.json.JSONObject

/**
 * The ads page's passcode, kept on this till after the page has accepted it once, so it is not asked for again.
 * It is stored per ads link, encrypted with a key that never leaves the device's key store.
 */
internal object AdsPasscode {
  private const val ALIAS = "beanz_ads_passcode"
  private const val PREFS = "beanz_ads_passcode"
  private const val IV_BYTES = 12
  private val VALID = Regex("^\\d{6,12}$")

  private fun key(): SecretKey {
    val store = KeyStore.getInstance("AndroidKeyStore")
    store.load(null)
    val found = store.getKey(ALIAS, null) as? SecretKey
    if (found != null) return found
    val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
    generator.init(
      KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
        .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
        .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
        .build()
    )
    return generator.generateKey()
  }

  private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun save(context: Context, link: String, code: String) {
    if (link.isEmpty() || !VALID.matches(code)) return
    try {
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.ENCRYPT_MODE, key())
      val sealed = cipher.iv + cipher.doFinal(code.toByteArray(Charsets.UTF_8))
      prefs(context).edit().putString(link, Base64.encodeToString(sealed, Base64.NO_WRAP)).apply()
    } catch (error: Throwable) {
      // Without a key store the passcode is simply asked for again.
    }
  }

  fun read(context: Context, link: String): String? {
    if (link.isEmpty()) return null
    return try {
      val stored = prefs(context).getString(link, null) ?: return null
      val sealed = Base64.decode(stored, Base64.NO_WRAP)
      if (sealed.size <= IV_BYTES) return null
      val cipher = Cipher.getInstance("AES/GCM/NoPadding")
      cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed, 0, IV_BYTES))
      val code = String(cipher.doFinal(sealed, IV_BYTES, sealed.size - IV_BYTES), Charsets.UTF_8)
      if (VALID.matches(code)) code else null
    } catch (error: Throwable) {
      null
    }
  }

  fun forget(context: Context, link: String) {
    try {
      prefs(context).edit().remove(link).apply()
    } catch (error: Throwable) {
      // Nothing was kept.
    }
  }

  /**
   * Runs inside the ads page. It remembers the passcode the page has just accepted, types the kept one in by
   * itself whenever the page asks again, and gives it up as soon as the page says it is wrong. It also puts the
   * ads full screen without anyone pressing the page's button.
   */
  fun script(token: String, saved: String?): String {
    val kept = if (saved == null) "null" else JSONObject.quote(saved)
    return """
(function () {
  if (window.__beanzAds) return;
  window.__beanzAds = true;
  var token = ${JSONObject.quote(token)};
  var saved = $kept;
  var sent = '';
  var waiting = false;
  var auto = false;
  var last = 0;
  function field() { return document.getElementById('screen-passcode'); }
  document.addEventListener('submit', function () {
    var f = field();
    if (f && f.value) { sent = f.value; waiting = true; }
  }, true);
  function fill(f) {
    auto = true;
    last = Date.now();
    var set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    set.call(f, saved);
    f.dispatchEvent(new Event('input', { bubbles: true }));
    setTimeout(function () {
      var form = f.form;
      if (!form) return;
      if (form.requestSubmit) form.requestSubmit();
      else { var b = form.querySelector('button'); if (b) b.click(); }
    }, 400);
  }
  // The ads fill the whole screen by themselves: nobody can press the page's Enter Full Screen button on a
  // customer screen. The show is stretched over the page, and the page's own button is pressed once for it.
  var look = document.createElement('style');
  look.textContent = '.slideshow{position:fixed!important;inset:0!important;width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;margin:0!important;border-radius:0!important;z-index:2147483000!important}';
  (document.head || document.documentElement).appendChild(look);
  function fullScreen() {
    var show = document.querySelector('.slideshow');
    if (!show || show.__beanzFull) return;
    var buttons = show.querySelectorAll('button');
    for (var i = 0; i < buttons.length; i++) {
      if (/enter full screen/i.test(buttons[i].textContent || '')) {
        show.__beanzFull = true;
        buttons[i].click();
        return;
      }
    }
  }
  setInterval(function () {
    fullScreen();
    var f = field();
    if (waiting) {
      if (!f) {
        waiting = false; auto = false; saved = sent;
        window.BeanzAds.saved(token, sent);
        return;
      }
      if (f.disabled) return;
      waiting = false;
      var note = document.querySelector('[role=status]');
      if (auto && note && /incorrect/i.test(note.textContent || '')) {
        saved = null;
        window.BeanzAds.rejected(token);
      }
      auto = false;
      return;
    }
    if (f && !f.disabled && saved && !f.value && Date.now() - last > 60000) fill(f);
  }, 1000);
})();
"""
  }
}
