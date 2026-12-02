# Local preview server for the Panui site, sending the same security headers as production
# (minus HSTS / upgrade-insecure-requests, which would break plain http://localhost).
# Usage:  powershell -ExecutionPolicy Bypass -File .\serve.ps1  [-Port 8080]
param([int]$Port = 8080)

$root = (Resolve-Path $PSScriptRoot).Path
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add("http://localhost:$Port/")
$listener.Start()
Write-Host "Panui preview: http://localhost:$Port/  (Ctrl+C to stop)"

$mime = @{
  '.html' = 'text/html; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'
  '.jpg' = 'image/jpeg'; '.jpeg' = 'image/jpeg'; '.png' = 'image/png'; '.svg' = 'image/svg+xml'; '.webp' = 'image/webp'
  '.txt' = 'text/plain; charset=utf-8'; '.mp4' = 'video/mp4'; '.ico' = 'image/x-icon'
  '.webmanifest' = 'application/manifest+json'; '.json' = 'application/json; charset=utf-8'
}
$headers = [ordered]@{
  'Content-Security-Policy'           = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://tile.openstreetmap.org; font-src 'self'; connect-src 'self'; media-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; frame-src 'none'; manifest-src 'self'; worker-src 'self'"
  'X-Content-Type-Options'            = 'nosniff'
  'X-Frame-Options'                   = 'DENY'
  'Referrer-Policy'                   = 'strict-origin-when-cross-origin'
  'Permissions-Policy'                = 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()'
  'Cross-Origin-Opener-Policy'        = 'same-origin'
  'Cross-Origin-Resource-Policy'      = 'same-origin'
  'X-Permitted-Cross-Domain-Policies' = 'none'
  'Cache-Control'                     = 'no-cache'
}

try {
  while ($listener.IsListening) {
    $ctx = $listener.GetContext()
    $req = $ctx.Request; $res = $ctx.Response
    foreach ($k in $headers.Keys) { $res.Headers[$k] = $headers[$k] }
    try {
      if ($req.HttpMethod -ne 'GET' -and $req.HttpMethod -ne 'HEAD') { $res.StatusCode = 405; continue }
      $rel = [Uri]::UnescapeDataString($req.Url.AbsolutePath).TrimStart('/')
      if ($rel -eq '' -or $rel.EndsWith('/')) { $rel = $rel + 'index.html' }
      $full = [IO.Path]::GetFullPath((Join-Path $root $rel))
      $ext = [IO.Path]::GetExtension($full).ToLower()
      # Path-traversal guard + allow-list of served types + no dotfiles except .well-known
      $hidden = $rel -match '(^|/)\.(?!well-known/)'
      if (-not $full.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -or $hidden -or -not $mime.ContainsKey($ext) -or -not (Test-Path $full -PathType Leaf)) {
        $res.StatusCode = 404; $b = [Text.Encoding]::UTF8.GetBytes('404 Not Found')
        $res.ContentType = 'text/plain; charset=utf-8'; $res.OutputStream.Write($b, 0, $b.Length); continue
      }
      $bytes = [IO.File]::ReadAllBytes($full)
      $res.ContentType = $mime[$ext]; $res.ContentLength64 = $bytes.Length
      if ($req.HttpMethod -eq 'GET') { $res.OutputStream.Write($bytes, 0, $bytes.Length) }
      Write-Host "$($req.HttpMethod) /$rel 200"
    } catch { $res.StatusCode = 500 } finally { $res.OutputStream.Close() }
  }
} finally { $listener.Stop() }
