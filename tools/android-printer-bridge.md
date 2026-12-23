# BeanzPOS Android – printer bridge

The Android app opens the configured BeanzPOS website (default https://pos.beanzinnovations.com) in a WebView. Only on that exact origin it exposes a JSON bridge so the website (Settings → Printers) can find network receipt printers, assign one per template and print, with no print dialog.

## 1. Transport

- Detect: `window.BeanzNative` → `{ bridgeVersion: 1, platform: "android" }`. Absent in a normal browser.
- Send: `window.ReactNativeWebView.postMessage(JSON.stringify(message))`, the same API as a React Native WebView.
- Receive: a `beanz-native-response` window event; `event.detail` is the parsed response object. Match it to your request with `requestId`.
- The bridge is only available on the configured website origin (other pages get nothing). Links to other sites open in the system browser.

### Website address

The default is `https://pos.beanzinnovations.com`. To change it, open **Settings & printers** (long-press the app icon → Settings & printers, or the button on the load-error screen). Enter the address under **Website address** and tap **Set & open**. The app keeps the address on the device and loads that site in a fresh WebView, with the bridge moved to that origin only.
- `https://` is added if missing. `http://` is refused (no cleartext), and so are addresses containing a username or password.
- A path is allowed (`https://pos.example.com/shop1`); the bridge covers the whole origin (scheme + host + port).
- **Reset to default** brings back `https://pos.beanzinnovations.com`.

Request:

```json
{ "version": 1, "requestId": "req-1733812345-7", "type": "printers.discover", "payload": { "timeoutMs": 8000 } }
```

- `version`: must be `1`.
- `requestId`: 1–100 chars of `A-Z a-z 0-9 . _ : -`. **Use a new one for every print job**: a reused print `requestId` is refused with `duplicate_request`, so a resent message never prints twice.
- `payload`: object (may be omitted for types without input).
- Limits: message ≤ 2 MB (room for logos), ≤ 300 content blocks, ≤ 5 images per job, each image ≤ 1 MB.

Response:

```json
{ "version": 1, "requestId": "req-1733812345-7", "type": "printers.discover.result", "ok": true, "payload": { } }
{ "version": 1, "requestId": "req-1733812345-7", "type": "printers.discover.result", "ok": false,
  "error": { "code": "no_network", "message": "This device isn't on Wi-Fi or Ethernet…", "retryable": true } }
```

If the message can't be parsed, `requestId` is `null` and `type` is `error.result`.

## 2. JS helper for the website

```js
const beanzNative = (() => {
  const available = typeof window !== "undefined" && !!window.BeanzNative && !!window.ReactNativeWebView;
  const pending = new Map();
  let seq = 0;
  if (available) {
    window.addEventListener("beanz-native-response", (e) => {
      const res = e.detail;
      const entry = res && pending.get(res.requestId);
      if (!entry) return;
      pending.delete(res.requestId);
      clearTimeout(entry.timer);
      res.ok ? entry.resolve(res.payload) : entry.reject(Object.assign(new Error(res.error.message), res.error));
    });
  }
  function call(type, payload = {}, timeoutMs = 30000) {
    if (!available) return Promise.reject(Object.assign(new Error("Not running in the BeanzPOS app"), { code: "not_in_app" }));
    const requestId = `web-${Date.now()}-${++seq}-${Math.random().toString(36).slice(2, 8)}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(requestId);
        // For printers.print this means "unknown" – do NOT resend automatically.
        reject(Object.assign(new Error("No answer from the app"), { code: "bridge_timeout" }));
      }, timeoutMs);
      pending.set(requestId, { resolve, reject, timer });
      window.ReactNativeWebView.postMessage(JSON.stringify({ version: 1, requestId, type, payload }));
    });
  }
  return { available, call };
})();

// Examples
// const info = await beanzNative.call("bridge.info");
// const { printers } = await beanzNative.call("printers.discover", { timeoutMs: 8000 });
// await beanzNative.call("printers.print", { template: "pos_receipt", content: { blocks: [...] } });
```

## 3. Message types

### `bridge.info`
Response payload:
```json
{ "bridgeVersion": 1, "platform": "android", "appVersion": "1.0",
  "types": ["bridge.info", "printers.discover", "..."], "templates": ["pos_receipt", "kitchen_order", "delivery_note"],
  "paperWidths": [58, 80], "connections": ["network"], "protocols": ["raw-tcp"],
  "blockTypes": ["text", "row", "divider", "feed", "qr", "image"], "renderModes": ["auto", "text", "raster"],
  "onLocalNetwork": true }
```

### `printers.discover`
Searches the local network: mDNS/Bonjour announcements plus a scan of the device's /24 subnet for TCP port 9100. Discovery only opens and closes connections and **never sends bytes** to a printer. Concurrent calls share one search.

Payload: `{ "timeoutMs": 8000 }` (optional, clamped to 3000–20000, default 8000).

```json
{ "printers": [
    { "id": "tcp:192.168.1.50:9100", "name": "EPSON TM-T88VI", "connection": "network",
      "address": "192.168.1.50", "port": 9100, "protocol": "raw-tcp",
      "escposVerified": false, "source": "mdns", "model": "TM-T88VI" } ],
  "unsupported": [
    { "name": "HP LaserJet", "address": "192.168.1.20", "reason": "ipp_only", "model": "HP LaserJet Pro",
      "detail": "Announces office printing (IPP/LPD) only, with no raw port 9100. Not a supported receipt printer." } ],
  "searched": { "methods": ["mdns", "port-scan-9100"], "subnet": "192.168.1.0/24", "durationMs": 8012 } }
```

- `id` is stable: `tcp:<ip>:<port>` for network printers, `bt:<bluetooth address>` for a terminal's built-in printer. Store it with the assignment.
- `source`: `mdns`, `scan`, `manual` or `builtin`.
- **Built-in printer (iMin Swan 2 / D4 / Swift 2 / Falcon 2, Sunmi):** listed first, even when the device is not on Wi-Fi:
  ```json
  { "id": "bt:00:11:22:33:44:55", "name": "Built-in printer (InnerPrinter)", "connection": "bluetooth",
    "builtIn": true, "address": "00:11:22:33:44:55", "port": null, "protocol": "bt-spp",
    "paperWidth": 80, "escposVerified": false, "source": "builtin", "model": "iMin Swan 2 Pro" }
  ```
  The response also has `"builtIn": { "state": "ok" | "permission_denied" | "bluetooth_off" | "no_bluetooth" }` and `"onLocalNetwork"`. When the state is `permission_denied`, ask staff to open Settings & printers (`app.openDiagnostics`) and allow access.
  Use `paperWidth: 80` for built-in printers.
- `escposVerified` is `true` only after the printer answered an ESC/POS status request (`printers.status` or a print). An open port 9100 alone is not proof.
- An empty `printers` list is a normal result: show "No printers found" and offer manual IP.
- Errors: `no_network` (only when there is no built-in printer either), `permission_denied`.

### `printers.manualCheck`
Payload: `{ "address": "192.168.1.100", "port": 9100 }` (port optional, default 9100).
Opens a real TCP connection (no bytes sent).
```json
{ "printer": { "id": "tcp:192.168.1.100:9100", "name": "192.168.1.100", "source": "manual", "...": "..." },
  "reachable": true, "latencyMs": 14,
  "note": "Port 9100 accepted a connection. Use printers.status to confirm it is an ESC/POS printer." }
```
Errors: `invalid_payload`, `no_network`, `connection_refused`, `printer_unreachable`.

### `printers.status`
Payload: `{ "printerId": "tcp:192.168.1.50:9100" }`. Sends ESC/POS real-time status requests (DLE EOT 1/2/4).
```json
{ "printerId": "tcp:192.168.1.50:9100", "reachable": true, "escposVerified": true,
  "status": { "responded": true, "online": true, "coverOpen": false, "paper": "ok", "error": false } }
```
- `paper`: `ok`, `near_end`, `out` or `null`.
- `responded: false` (all fields `null`) means the port is open but the device didn't answer status. Many printers can still print, but status is unknown.
- Works for `bt:` ids too. Built-in printers often don't answer status (`responded: false`) but still print.

### `printers.assignments.get`
```json
{ "assignments": {
    "pos_receipt":   { "printerId": "tcp:192.168.1.50:9100", "printerName": "Counter", "paperWidth": 80, "updatedAt": 1733812345000 },
    "kitchen_order": null,
    "delivery_note": null } }
```

### `printers.assignments.set`
Assign:
```json
{ "template": "kitchen_order", "printer": { "id": "tcp:192.168.1.60:9100", "name": "Kitchen" }, "paperWidth": 58 }
```
Clear: `{ "template": "kitchen_order", "printer": null }`.
Returns the same shape as `printers.assignments.get`. Assignments are stored on this device only, because printer IPs are local to the shop's network.

### `printers.print`
```json
{ "template": "pos_receipt",
  "printerId": "tcp:192.168.1.50:9100",
  "paperWidth": 80,
  "options": { "cut": "partial", "render": "auto", "checkStatus": true },
  "content": { "blocks": [
    { "type": "text", "text": "Lasani Cafe", "align": "center", "size": "double", "bold": true },
    { "type": "text", "text": "فرع العليا", "align": "center" },
    { "type": "divider" },
    { "type": "row", "left": "2 x Flat White", "right": "36.00" },
    { "type": "row", "left": "1 x Croissant", "right": "12.00" },
    { "type": "divider", "char": "=" },
    { "type": "row", "left": "TOTAL SAR", "right": "48.00", "bold": true },
    { "type": "feed", "lines": 1 },
    { "type": "qr", "data": "https://pos.beanzinnovations.com/r/1234", "size": 6 },
    { "type": "feed", "lines": 2 } ] } }
```

- `printerId` and `paperWidth` are optional. If omitted, the template's assignment is used (`no_assignment` if none).
- `paperWidth`: only `58` or `80`; anything else returns `unsupported_paper_width`.
- Blocks:
  - `text`: `text` (≤1000), `align` left|center|right, `bold`, `underline`, `size` normal|wide|tall|double.
  - `row`: `left` (≤200), `right` (≤100), `bold`. Left/right columns padded to the paper width.
  - `divider`: `char` (1 character, default `-`).
  - `feed`: `lines` 0–10.
  - `qr`: `data` (≤500), `size` 1–16 (default 6), `align`.
  - `image` (alias `logo`): a picture such as the shop logo, always printed as a raster image (also in `text` render mode).
    - Source, one of:
      - `data`: a data URL (`data:image/png;base64,…`) or plain base64. `base64` is accepted as an alias, and so is `src` when it holds a data URL.
      - `url` (or `src`): an https URL on the configured POS site, absolute or relative (`/uploads/logo.png`). The app downloads it with the WebView's cookies. URLs on other sites are refused, so send those as `data`.
    - Formats: PNG (transparent areas print white), JPEG, WebP, GIF (first frame) or BMP. SVG is not supported, so rasterize it to PNG first.
    - Size: ≤ 1 MB, ≤ 8000 px on each side. The printed height is capped at 1200 dots.
    - `width`: printed width in printer dots, or `"full"`. The default is the image's own pixel width, capped to the paper: 58 mm = 384 dots, 80 mm = 576 dots. For a sharp logo, send it already at the width you want (for example 384 px wide for 80 mm), and black on white.
    - `align`: left, center (default) or right.
    - `threshold`: 1–254 (default 160). Pixels darker than this print black; raise it if a pale logo prints too faint.
    - `dither`: `true` for logos with shading or photos (Floyd–Steinberg dithering). The default `false` gives the crispest lines for flat logos.
    - Example: `{ "type": "image", "data": "data:image/png;base64,iVBORw0…", "width": 384, "align": "center" }`
    - Image errors: `invalid_payload` (not a readable image, bad base64, URL not on the POS site), `unsupported_feature` (SVG or another format), `payload_too_large` (over the limits above), and `image_unavailable` (the `url` download failed; retryable on network errors and 5xx).
    - `bridge.info.images` reports the formats, sources and limits.
- `options.cut`: `partial` (default), `full`, `none`.
- `options.render`:
  - `auto` (default): text mode for plain ASCII, raster (image) mode when any text is non-ASCII, e.g. Arabic.
  - `text`: printer fonts; ASCII only (non-ASCII → `unsupported_feature`).
  - `raster`: every line rendered as an image by Android (Arabic shaping supported).
- `options.checkStatus` (default `true`): asks the printer for paper/cover status first and refuses with `out_of_paper` or `cover_open` **without printing anything**.

Response:
```json
{ "jobId": "5f0c…", "printerId": "tcp:192.168.1.50:9100", "template": "pos_receipt",
  "delivery": "sent", "paperConfirmed": false, "bytesSent": 18234,
  "renderMode": "raster", "paperWidth": 80,
  "printerStatus": { "responded": true, "online": true, "coverOpen": false, "paper": "ok", "error": false } }
```

`delivery: "sent"` means the printer accepted all bytes (over TCP, or over the built-in Bluetooth link). Network receipt printers don't confirm that paper came out, so `paperConfirmed` is always `false`. Show "Sent to printer", not "Printed".

### `app.openDiagnostics`
Opens the native Printer diagnostics screen. Response: `{ "opened": true }`. It is also available from the launcher icon's long-press shortcut and the app's load-error screen.

### Customer display (second screen)

A second screen (HDMI/USB customer display, or a terminal's built-in secondary panel) shows a separate
**customer display**, not a mirror of the POS screen. The app shows it automatically as soon as a second
screen is connected; the messages below let the website drive it.

`customerDisplay.info` — connected second screens and whether the customer display is showing:
```json
{ "displays": [{ "id": 2, "name": "HDMI", "width": 1280, "height": 800, "presentation": true }],
  "showing": true, "mode": "native" }
```
Also included in `bridge.info` as `customerDisplay`.

`customerDisplay.update` — push the current cart. `lines` allows up to 50 items; amounts are display
strings, exactly as the POS formatted them. Shows the customer display when hidden.
```json
{ "title": "Lasani Cafe", "message": "",
  "lines": [{ "label": "Flat White", "quantity": "2", "amount": "36.00" },
            { "label": "Croissant", "quantity": "1", "amount": "12.00" }],
  "subtotal": "48.00", "tax": "", "discount": "",
  "total": "48.00 SAR", "footer": "Thank you — please wait for your order." }
```
Response: `{ "showing": true, "mode": "native", "lines": 2 }`.

`customerDisplay.show` — show the customer display. Two forms:
- `{}` shows the native cart view (last update, or a welcome screen).
- `{ "url": "/customer-display" }` loads a **same-origin** page from the configured site in a WebView on
  the second screen (`"mode": "web"`). Absolute urls must match the configured origin.
  Optional `"displayId"` picks a screen from `customerDisplay.info`.

`customerDisplay.hide` — hides the customer display (response `{ "showing": false }`). It reappears when
a second screen is connected or a new `update`/`show` arrives.

Errors: `no_secondary_display` (retryable) when no second screen is connected.

Alternatively the website can `window.open("/customer-display", ...)` as before: the app now routes a
popup whose path contains `customer` to the second screen instead of loading it over the POS screen.

## 4. Error codes

| code | meaning | retryable |
|---|---|---|
| `invalid_message` | Not JSON / missing or bad `requestId` or `type` | no |
| `unsupported_version` | `version` isn't 1 | no |
| `unknown_type` | Unknown `type` | no |
| `invalid_payload` | A field is missing, wrong type or out of range (message names the field) | no |
| `payload_too_large` | Over 2 MB, 300 blocks, 5 images, or an image over 1 MB / 8000 px | no |
| `image_unavailable` | An image `url` couldn't be downloaded from the POS site | network/5xx: yes |
| `unsupported_paper_width` | Paper width other than 58/80 | no |
| `unsupported_feature` | Unknown block type, non-ASCII in `text` render mode, or an unsupported image type (e.g. SVG) | no |
| `no_assignment` | Print without `printerId` and the template has no printer | no |
| `duplicate_request` | Print `requestId` already used | no |
| `no_network` | Device isn't on Wi-Fi/Ethernet | yes |
| `permission_denied` | Android blocked local network access, or the Nearby devices permission (built-in printer) is off | no |
| `bluetooth_off` | Built-in printer: Bluetooth is turned off | yes |
| `bluetooth_unavailable` | Built-in printer id used on a device without Bluetooth | no |
| `connection_refused` | Device reachable, but nothing listens on that port | yes |
| `printer_unreachable` | No answer from that IP (off, wrong IP, other network) | yes |
| `out_of_paper` | Pre-check: paper out. Nothing printed | yes |
| `cover_open` | Pre-check: cover open. Nothing printed | yes |
| `job_uncertain` | Connection dropped while sending. **Part of the receipt may have printed. Never auto-retry**; ask the staff to check the printer | no |
| `no_secondary_display` | Customer display: no second screen is connected | yes |
| `internal_error` | Unexpected app error | no |

`retryable: true` means it is safe to try again after the user fixes the cause; the app itself never retries a print.

## 5. Security

- The bridge is registered with `WebViewCompat.addWebMessageListener` for the single configured https origin; frames and pages from any other origin can't reach it.
- Every field is validated with size limits before any network access.
- The app stores only the website address, template → printer id, display name and paper width (SharedPreferences), plus the last printer chosen in diagnostics. It stores no passwords, tokens, customer data or receipt content.
- `usesCleartextTraffic="false"`; no TLS errors are bypassed. Printer traffic is raw TCP on the local network (ESC/POS has no encryption).
- Requires a WebView that supports `WEB_MESSAGE_LISTENER` (Android System WebView from 2021 onward). Otherwise `window.BeanzNative` is absent and diagnostics shows the bridge as unsupported.

## 6. Known limits

- Auto-discovery scans only the device's own /24 subnet. For printers on another VLAN or subnet, enter the IP manually.
- Pages outside `pos.beanzinnovations.com`, including third-party login or payment redirects, open in the system browser.
- Printer IPs can change under DHCP, which breaks assignments. Use a fixed IP.

### WebView rendering notes (for the website team)

- The WebView fills the full screen width. Only top and bottom system-bar insets are padded, so the site's breakpoints match Chrome.
- The app sends Chrome's user agent without the `; wv` marker.
- Viewport-height units (`vh`, `dvh`, `svh`, `lvh`) can resolve far too small inside Android WebView. That made the `h-dvh` POS column collapse and left the product grid blank. On the configured site, the app rewrites those units in the site's own stylesheets to `calc(N * var(--beanz-vh))`. `--beanz-vh` is set on `<html>` from `window.innerHeight / 100` and updated on resize.
  - The site can use `var(--beanz-vh, 1dvh)` itself if it wants the same behaviour without the rewrite.
- On engines older than Chrome 104/111, range media queries (`width>=48rem`) and `oklch()` colours are also rewritten to `min-width` and `rgba()`.
  - When the Android System WebView is older than 111, a banner at the top offers to update it.

## 7. Permissions

- `INTERNET`: load the website and connect to printers.
- `ACCESS_NETWORK_STATE`, `ACCESS_WIFI_STATE`: detect Wi-Fi/Ethernet and the local subnet.
- `CHANGE_WIFI_MULTICAST_STATE`: receive mDNS printer announcements.
- `BLUETOOTH_CONNECT` (Android 12+, "Nearby devices"), `BLUETOOTH`/`BLUETOOTH_ADMIN` (Android 11 and older): reach the terminal's built-in printer, which iMin and Sunmi expose as a paired virtual Bluetooth device named "InnerPrinter". On iMin/Sunmi terminals the app asks once at launch; elsewhere only from Settings & printers. The app never scans for or connects to other Bluetooth devices.

No location or storage permissions. Note: if `targetSdk` is raised to a version with Android's local-network permission, a runtime prompt must be added; the bridge already reports `permission_denied`.

## 8. Supported printers

Supported: network (Wi-Fi/Ethernet) receipt printers that accept ESC/POS on raw TCP (port 9100 by default):
- Epson TM series with Ethernet/Wi-Fi (TM-T20, TM-T82, TM-T88, TM-m30…)
- Xprinter, Rongta, HPRT, Bixolon, Gprinter, Munbyn network models
- Sunmi network/cloud printers in ESC/POS mode
- Star printers **only in ESC/POS emulation mode**

Also supported: the **built-in printer of iMin and Sunmi POS terminals** (e.g. iMin Swan 2 Pro), through their virtual "InnerPrinter" Bluetooth device with raw ESC/POS. No vendor SDK.

Not supported: IPP/AirPrint-only office printers (listed as `unsupported`), Star printers in StarPRNT mode, external Bluetooth and USB printers, Epson ePOS-Print XML-only mode.

## 9. Build & install

- Build: Rork builds the app on its build runner (`rork checks --app android-pos-printer --json`). There is no local Gradle step.
- APK: `rork play download --app android-pos-printer --json` → `debug.apkUrl` (link valid 1 hour). Open it on the Android device and allow the install.
- Google Play: App Bundle through Rork's Play publishing.

## 10. Physical test checklist (needs a real printer on the same Wi-Fi)

1. Printer on Wi-Fi/Ethernet with a **fixed IP** (DHCP reservation recommended).
2. Diagnostics → Search: printer appears with name or IP. If not, enter IP manually → "Check & use".
3. Check status → "ESC/POS printer confirmed". Open the cover → shows cover open; remove paper → out of paper.
4. Print test, Text mode, 80 mm then 58 mm: columns align and the cut happens.
5. Print test, Raster + Arabic: Arabic is shaped correctly and readable.
6. From the website: discover, assign each template, print a real receipt, and check that the QR code scans.
7. Turn the printer off mid-session → website shows `printer_unreachable`; nothing prints twice.
8. Unplug the network cable while a long receipt prints → `job_uncertain` and no automatic reprint.

### Built-in printer (iMin Swan 2 Pro, Sunmi)

1. Android Settings → Bluetooth is on and "InnerPrinter" is under paired devices.
2. Open BeanzPOS and allow "Nearby devices" when asked.
3. Settings & printers → dropdown → "Built-in printer (InnerPrinter)" is first. Select it (paper switches to 80 mm).
4. Print test (Text, then Raster + Arabic): receipt prints and cuts.
5. Assign POS Receipt to it, then print a receipt from the website, with Wi-Fi on and with Wi-Fi off.

### Customer display (second screen)

1. Connect the customer display (HDMI/USB) to the terminal. The POS screen must **not** mirror onto it.
2. Open BeanzPOS: the second screen shows the customer display (welcome screen) on its own.
3. Settings & printers → **Customer display** card shows the screen name/size → "Test customer display": sample items and total appear on the second screen only.
4. From the website: send `customerDisplay.update` as the cart changes; the second screen follows while the cashier screen stays independent.
5. Unplug the second screen: the customer display hides with no error on the POS screen; reconnect and it returns.

## 11. BeanzPOS website integration

When **Show company logo** is enabled, BeanzPOS sends this exact block first in
`printers.print.payload.content.blocks`:

```json
{ "type": "image", "data": "data:image/png;base64,iVBORw0KGgo...", "align": "center", "width": 192 }
```

The website uses `type` and `data`, so no rename to `base64` is needed. It embeds
the image rather than sending a URL. Width is 128 dots for 58mm and 192 for 80mm.
SVG logos are rasterized to PNG in the browser first. The website checks the
2 MB whole-message limit, 300 blocks, five images and 1 MB per image before
sending; the app remains responsible for decoding and dimension validation.

Image support is detected from `window.BeanzNative.capabilities.imageBlocks === true`
or a `bridge.info` response whose `blockTypes` includes `image` or `logo`. Older
apps without either advertisement receive no image print job.

The iPhone/iPad app still needs the WebView transport and complete printer bridge
before the website can discover printers or print images there.

Print preview is a per-template website setting: enabled explicitly requests the
system print popup; disabled uses the assigned native printer only, with no
browser fallback. iOS may still require permission for its system print popup.
