# BeanzPOS Printer Helper
# Lists the printers installed on this Windows device and prints BeanzPOS
# documents straight to a named printer, with no print window.
# It only answers this device (localhost) and only the sites in allowed-sites.txt.
param([int]$Port = 17817, [switch]$TestMode)

$ErrorActionPreference = 'Stop'
$Version = '1.0.0'
$Here = Split-Path -Parent $MyInvocation.MyCommand.Path
$SitesFile = Join-Path $Here 'allowed-sites.txt'
$MaxBodyBytes = 3MB
$MaxLines = 600

if (-not $TestMode) { Add-Type -AssemblyName System.Drawing }

function Get-AllowedSites {
  if (-not (Test-Path $SitesFile)) { return @() }
  return @(Get-Content $SitesFile | ForEach-Object { $_.Trim().TrimEnd('/') } | Where-Object { $_ -and -not $_.StartsWith('#') })
}

function Get-PrinterList {
  $list = @()
  if ($TestMode) {
    $list += @{ name = 'Test Receipt Printer'; isDefault = $true; isNetwork = $false }
    $list += @{ name = '\\OFFICE\Kitchen Printer'; isDefault = $false; isNetwork = $true }
    return ,$list
  }
  try {
    foreach ($p in @(Get-CimInstance -ClassName Win32_Printer)) {
      $network = [bool]$p.Network -or ([string]$p.PortName -match '^(IP_|WSD|TCP|http|\\\\|\d+\.\d+\.\d+\.\d+)')
      $list += @{ name = [string]$p.Name; isDefault = [bool]$p.Default; isNetwork = [bool]$network }
    }
  } catch {
    $default = (New-Object System.Drawing.Printing.PrinterSettings).PrinterName
    foreach ($n in [System.Drawing.Printing.PrinterSettings]::InstalledPrinters) {
      $name = [string]$n
      $list += @{ name = $name; isDefault = ($name -eq $default); isNetwork = $name.StartsWith('\\') }
    }
  }
  return ,$list
}

function New-Format([string]$align) {
  $fmt = New-Object System.Drawing.StringFormat
  if ($align -eq 'center') { $fmt.Alignment = [System.Drawing.StringAlignment]::Center }
  elseif ($align -eq 'right') { $fmt.Alignment = [System.Drawing.StringAlignment]::Far }
  else { $fmt.Alignment = [System.Drawing.StringAlignment]::Near }
  return $fmt
}

function Get-TextHeight($g, [string]$text, $font, [single]$width) {
  if (-not $text) { return [single]$font.GetHeight($g) }
  $size = $g.MeasureString($text, $font, [int][Math]::Max(1, $width))
  return [single][Math]::Ceiling($size.Height)
}

# Works out one line's height, and draws it when $draw is set.
function Invoke-Line($g, $line, $s, [single]$x, [single]$y, [single]$width, [bool]$draw) {
  $type = [string]$line.type
  if ($type -eq 'image') {
    $side = [single][Math]::Min(126, $width)
    if ($draw) {
      if ([string]$line.data -notmatch '^data:image/png;base64,(.+)$') { throw 'Invalid QR image' }
      $bytes = [Convert]::FromBase64String($Matches[1])
      $stream = New-Object System.IO.MemoryStream(,$bytes)
      $image = [System.Drawing.Image]::FromStream($stream)
      try {
        $g.DrawImage($image, [single]($x + ($width - $side) / 2), $y, $side, $side)
      } finally { $image.Dispose(); $stream.Dispose() }
    }
    return [single]($side + 6)
  }
  if ($type -eq 'rule') {
    if ($draw) { $g.DrawLine($s.Pen, $x, $y + 4, $x + $width, $y + 4) }
    return [single]9
  }
  if ($type -eq 'space') { return [single]$s.Normal.GetHeight($g) }
  $font = $s.Normal
  if ($line.size -eq 'large') { $font = $s.Large } elseif ($line.bold) { $font = $s.Bold }
  if ($type -eq 'columns') {
    $cells = @($line.cells)
    $count = $cells.Count
    if ($count -eq 0) { return [single]0 }
    $side = 0
    if ($count -eq 2) { $side = $width * 0.4 } elseif ($count -gt 2) { $side = $width * 0.24 }
    $first = $width - $side * ($count - 1)
    $height = [single]0
    $left = $x
    for ($i = 0; $i -lt $count; $i++) {
      $cellWidth = $side
      $align = 'right'
      if ($i -eq 0) { $cellWidth = $first; $align = 'left' }
      $text = [string]$cells[$i]
      $h = Get-TextHeight $g $text $font $cellWidth
      if ($h -gt $height) { $height = $h }
      if ($draw -and $text) {
        $fmt = New-Format $align
        $g.DrawString($text, $font, [System.Drawing.Brushes]::Black, (New-Object System.Drawing.RectangleF($left, $y, $cellWidth, $h)), $fmt)
        $fmt.Dispose()
      }
      $left += $cellWidth
    }
    return [single]$height
  }
  $text = [string]$line.text
  $h = Get-TextHeight $g $text $font $width
  if ($draw -and $text) {
    $fmt = New-Format ([string]$line.align)
    $g.DrawString($text, $font, [System.Drawing.Brushes]::Black, (New-Object System.Drawing.RectangleF($x, $y, $width, $h)), $fmt)
    $fmt.Dispose()
  }
  return [single]$h
}

function Send-PrintJob($job) {
  $printer = [string]$job.printer
  if (-not $printer.Trim()) { throw 'bad_request|No printer was named.' }
  $lines = @($job.lines)
  if ($lines.Count -eq 0) { throw 'bad_request|There is nothing to print.' }
  if ($lines.Count -gt $MaxLines) { throw 'bad_request|The document is too long.' }
  $paper = [string]$job.paperWidth
  if ($TestMode) {
    Write-Host ("TEST PRINT to '" + $printer + "' (" + $paper + "), " + $lines.Count + " lines")
    return
  }

  $doc = New-Object System.Drawing.Printing.PrintDocument
  $doc.PrinterSettings.PrinterName = $printer
  if (-not $doc.PrinterSettings.IsValid) {
    $doc.Dispose()
    throw ('printer_not_found|Printer "' + $printer + '" is not installed on this device.')
  }
  $doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController
  $title = [string]$job.title
  if (-not $title) { $title = 'Document' }
  $doc.DocumentName = 'BeanzPOS ' + $title
  $isA4 = ($paper -eq 'A4')
  if ($isA4) {
    foreach ($size in $doc.PrinterSettings.PaperSizes) {
      if ($size.Kind -eq [System.Drawing.Printing.PaperKind]::A4) { $doc.DefaultPageSettings.PaperSize = $size; break }
    }
    $doc.DefaultPageSettings.Margins = New-Object System.Drawing.Printing.Margins(50, 50, 50, 50)
  }

  $baseSize = 9
  if ($isA4) { $baseSize = 11 }
  $logo = $null
  $logoText = [string]$job.logo
  if ($logoText -match '^data:image/(png|jpeg|jpg|gif|bmp);base64,(.+)$') {
    try {
      $stream = New-Object System.IO.MemoryStream(,[Convert]::FromBase64String($Matches[2]))
      $logo = [System.Drawing.Image]::FromStream($stream)
    } catch { $logo = $null }
  }
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, 1)
  $pen.DashStyle = [System.Drawing.Drawing2D.DashStyle]::Dash
  $script:PrintState = @{
    Lines = $lines; Index = 0; Logo = $logo; IsA4 = $isA4; Paper = $paper; Pen = $pen; Error = $null
    Normal = New-Object System.Drawing.Font('Consolas', $baseSize)
    Bold = New-Object System.Drawing.Font('Consolas', $baseSize, [System.Drawing.FontStyle]::Bold)
    Large = New-Object System.Drawing.Font('Consolas', ($baseSize + 4), [System.Drawing.FontStyle]::Bold)
  }

  $handler = [System.Drawing.Printing.PrintPageEventHandler] {
    param($sender, $e)
    $s = $script:PrintState
    try {
      $g = $e.Graphics
      if ($s.IsA4) {
        $x = [single]$e.MarginBounds.Left; $y = [single]$e.MarginBounds.Top
        $width = [single]$e.MarginBounds.Width; $bottom = [single]$e.MarginBounds.Bottom
      } else {
        # Sizes are in hundredths of an inch: 72mm and 48mm of printable roll width.
        $limit = 283
        if ($s.Paper -eq '58mm') { $limit = 189 }
        $area = $e.PageSettings.PrintableArea
        $x = [single]4; $y = [single]4
        $width = [single]([Math]::Min([double]$area.Width, [double]$limit) - 8)
        $bottom = [single]($area.Height - 8)
      }
      $drawn = $false
      if ($s.Logo -and $s.Index -eq 0) {
        $side = [single][Math]::Min(70, $width)
        $g.DrawImage($s.Logo, [single]($x + ($width - $side) / 2), $y, $side, $side)
        $y += $side + 6
        $drawn = $true
      }
      while ($s.Index -lt $s.Lines.Count) {
        $line = $s.Lines[$s.Index]
        $h = Invoke-Line $g $line $s $x $y $width $false
        if ($drawn -and ($y + $h) -gt $bottom) { $e.HasMorePages = $true; return }
        [void](Invoke-Line $g $line $s $x $y $width $true)
        $y += $h + 2
        $s.Index++
        $drawn = $true
      }
      $e.HasMorePages = $false
    } catch {
      $s.Error = $_.Exception.Message
      $e.Cancel = $true
    }
  }
  $doc.add_PrintPage($handler)
  try {
    $doc.Print()
    if ($script:PrintState.Error) { throw ('print_failed|' + $script:PrintState.Error) }
  } finally {
    $script:PrintState.Normal.Dispose(); $script:PrintState.Bold.Dispose(); $script:PrintState.Large.Dispose()
    $pen.Dispose()
    if ($logo) { $logo.Dispose() }
    $doc.Dispose()
  }
}

function Send-Json($res, [int]$status, $body) {
  $bytes = [System.Text.Encoding]::UTF8.GetBytes(($body | ConvertTo-Json -Depth 6 -Compress))
  $res.StatusCode = $status
  $res.ContentType = 'application/json; charset=utf-8'
  $res.ContentLength64 = $bytes.Length
  $res.OutputStream.Write($bytes, 0, $bytes.Length)
  $res.Close()
}

function Send-Error($res, [int]$status, [string]$code, [string]$message) {
  Send-Json $res $status @{ error = @{ code = $code; message = $message } }
}

function Invoke-Request($ctx) {
  $req = $ctx.Request
  $res = $ctx.Response
  $origin = [string]$req.Headers['Origin']
  $allowed = $false
  if ($origin) {
    $allowed = (Get-AllowedSites) -contains $origin.TrimEnd('/')
    # The answer is always readable by the asking site so it can explain a refusal;
    # the refusal itself is enforced below, before anything is listed or printed.
    $res.Headers.Add('Access-Control-Allow-Origin', $origin)
    $res.Headers.Add('Vary', 'Origin')
    $res.Headers.Add('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
    $res.Headers.Add('Access-Control-Allow-Headers', 'Content-Type')
    $res.Headers.Add('Access-Control-Allow-Private-Network', 'true')
    $res.Headers.Add('Access-Control-Max-Age', '600')
  }
  $res.Headers.Add('Cache-Control', 'no-store')
  $method = $req.HttpMethod
  $path = $req.Url.AbsolutePath.TrimEnd('/')

  if ($method -eq 'OPTIONS') { $res.StatusCode = 204; $res.Close(); return }
  if ($method -eq 'GET' -and $path -eq '/status') {
    Send-Json $res 200 @{ name = 'BeanzPOS Printer Helper'; version = $Version; allowed = $allowed }
    return
  }
  if (-not $allowed) {
    if ($origin) { Write-Host ("Refused " + $origin + " - add it to allowed-sites.txt to let it print.") }
    Send-Error $res 403 'site_not_allowed' 'This site is not allowed to use the printer helper.'
    return
  }
  if ($method -eq 'GET' -and $path -eq '/printers') {
    $printers = Get-PrinterList
    Send-Json $res 200 @{ printers = @($printers) }
    return
  }
  if ($method -eq 'POST' -and $path -eq '/print') {
    if ([string]$req.ContentType -notmatch '^application/json') { Send-Error $res 415 'bad_request' 'Send the document as JSON.'; return }
    if ($req.ContentLength64 -gt $MaxBodyBytes) { Send-Error $res 413 'bad_request' 'The document is too large.'; return }
    $reader = New-Object System.IO.StreamReader($req.InputStream, [System.Text.Encoding]::UTF8)
    $text = $reader.ReadToEnd()
    $reader.Dispose()
    if ($text.Length -gt $MaxBodyBytes) { Send-Error $res 413 'bad_request' 'The document is too large.'; return }
    try { $job = $text | ConvertFrom-Json } catch { Send-Error $res 400 'bad_request' 'The document could not be read.'; return }
    try {
      Send-PrintJob $job
      Write-Host ((Get-Date -Format 'HH:mm:ss') + " Printed '" + [string]$job.title + "' on " + [string]$job.printer)
      Send-Json $res 200 @{ ok = $true }
    } catch {
      $parts = ([string]$_.Exception.Message).Split('|', 2)
      $code = 'print_failed'; $message = $parts[0]
      if ($parts.Count -eq 2 -and $parts[0] -match '^[a-z_]+$') { $code = $parts[0]; $message = $parts[1] }
      $status = 500
      if ($code -eq 'bad_request') { $status = 400 } elseif ($code -eq 'printer_not_found') { $status = 404 }
      Write-Host ("Print failed: " + $message)
      Send-Error $res $status $code $message
    }
    return
  }
  Send-Error $res 404 'not_found' 'Unknown address.'
}

$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
try { $listener.Start() } catch {
  Write-Host "BeanzPOS Printer Helper could not start. It may already be running in another window."
  Write-Host $_.Exception.Message
  exit 1
}
Write-Host "BeanzPOS Printer Helper $Version is running."
Write-Host "Keep this window open while you use BeanzPOS. Close it to stop."
Write-Host ("Allowed sites: " + ((Get-AllowedSites) -join ', '))
try {
  while ($listener.IsListening) {
    $task = $listener.GetContextAsync()
    while (-not $task.Wait(300)) { }
    $ctx = $task.Result
    try { Invoke-Request $ctx } catch {
      Write-Host ("Request failed: " + $_.Exception.Message)
      try { Send-Error $ctx.Response 500 'failed' 'The printer helper had a problem.' } catch { }
    }
  }
} finally {
  $listener.Stop()
}
