@echo off
rem Makes the printer helper start by itself whenever you sign in to Windows.
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$s=(New-Object -ComObject WScript.Shell).CreateShortcut([IO.Path]::Combine([Environment]::GetFolderPath('Startup'),'BeanzPOS Printer Helper.lnk')); $s.TargetPath='%~dp0Start Printer Helper.bat'; $s.WorkingDirectory='%~dp0'; $s.WindowStyle=7; $s.Save()"
echo Done. The printer helper will now start each time you sign in to Windows.
pause
