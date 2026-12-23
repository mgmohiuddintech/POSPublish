BeanzPOS Printer Helper
=======================
A small program for the Windows tablet or PC that runs BeanzPOS. It lets
BeanzPOS show this device's printers in Settings and print each template
straight to its own printer, with no print window. No licence fee, nothing
else to install (it uses Windows PowerShell, which is part of Windows).

Set up (once per device)
1. Unzip this folder somewhere permanent, for example C:\BeanzPOS-Printer-Helper.
2. Make sure your printers (local and network) are added in
   Windows Settings > Bluetooth & devices > Printers & scanners.
3. Double-click "Start Printer Helper.bat". A window opens and says the helper
   is running. Keep it open (you can minimise it).
   If Windows shows "Windows protected your PC", choose More info > Run anyway.
4. Optional: double-click "Start with Windows.bat" once, so the helper starts
   by itself every time you sign in.

In BeanzPOS
1. Open BeanzPOS in Chrome or Edge at its real address (not inside the Lovable editor).
2. Go to Settings > Printers and press "Find printers".
   If the browser asks to let the site reach devices on your local network, press Allow.
3. Choose a printer for POS, Kitchen and Delivery, then Save Settings.
4. Open a template and press "Test print" - it prints directly to that printer.

Using a different address
Only the addresses listed in allowed-sites.txt may use the helper. If you open
BeanzPOS from another address, add it on a new line (for example
https://pos.example.com) and save; no restart is needed.

Notes
- The helper only answers this device itself (localhost, port 17817). Other
  computers on the network cannot reach it.
- VAT QR printing needs this updated helper. Replace an older helper folder,
  then close and restart the helper before printing again.
- To stop it, close its window.
