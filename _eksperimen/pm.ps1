param(
  [Parameter(Mandatory=$true)][string]$Aksi,   # daftar | cadangan | stats | tampil | patch | komentar
  [string]$Id = "",
  [string]$Berkas = ""                          # json (patch) atau teks (komentar)
)
# Memuat nilai dari .env.pm di dalam skrip; tidak pernah mencetak token/URL.
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$kv = @{}
foreach ($baris in Get-Content (Join-Path $root ".env.pm") -Encoding UTF8) {
  if ($baris -match '^\s*([A-Za-z_]+)\s*=\s*(.*)\s*$') { $kv[$Matches[1]] = $Matches[2].Trim('"').Trim("'") }
}
$dasar = ($kv["PM_URL"] -replace '/api/agent/guide.*$', '').TrimEnd('/')
$hdr = @{ Authorization = "Bearer " + $kv["PM_TOKEN"] }

function Panggil($metode, $jalur, $badan) {
  $p = @{ Method = $metode; Uri = ($dasar + $jalur); Headers = $hdr; UseBasicParsing = $true }
  if ($badan) { $p.Body = [System.Text.Encoding]::UTF8.GetBytes($badan); $p.ContentType = "application/json; charset=utf-8" }
  try { $r = Invoke-WebRequest @p } catch { Write-Output ("GAGAL " + $metode + " " + $jalur + " status=" + [int]$_.Exception.Response.StatusCode); throw "gagal" }
  return [System.Text.Encoding]::UTF8.GetString($r.RawContentStream.ToArray())
}
function Daftar() {
  $semua = @(); $hal = 1
  while ($true) {
    $t = Panggil "GET" ("/api/agent/tasks?page=" + $hal + "&pageSize=100") $null
    $o = $t | ConvertFrom-Json
    $isi = if ($o.tasks) { $o.tasks } elseif ($o.items) { $o.items } elseif ($o.data) { $o.data } else { $o }
    $semua += @($isi)
    $total = $o.totalPages; if (-not $total) { $total = $o.pages }
    if ($total -and $hal -lt $total) { $hal++ } else { break }
    if ($hal -gt 20) { break }
  }
  return $semua
}
function Ringkas($t) {
  $d = [string]$t.description; if ($d.Length -gt 200) { $d = $d.Substring(0,200) }
  $d = $d -replace '\s+', ' '
  Write-Output ("{0} | {1} | {2} | {3} | {4} | {5} | {6}" -f $t.id, $t.title, $t.status, $t.priority, $t.kind, $t.assigneeEmail, $d)
}

switch ($Aksi) {
  "daftar" { foreach ($t in (Daftar)) { Ringkas $t } }
  "cadangan" {
    $semua = Daftar
    $lengkap = @()
    foreach ($t in $semua) { $lengkap += (Panggil "GET" ("/api/agent/tasks/" + $t.id) $null | ConvertFrom-Json) }
    $st = Panggil "GET" "/api/agent/tasks/stats" $null | ConvertFrom-Json
    $keluar = if ($Berkas) { $Berkas } else { Join-Path $PSScriptRoot "pm-cadangan-2026-11-19.json" }
    @{ tanggal = (Get-Date -Format "yyyy-MM-dd"); stats = $st; tasks = $lengkap } | ConvertTo-Json -Depth 20 | Set-Content -Encoding UTF8 $keluar
    Write-Output ("tersimpan: " + $lengkap.Count + " task")
  }
  "stats" { Panggil "GET" "/api/agent/tasks/stats" $null }
  "panduan" { (Panggil "GET" "/api/agent/guide" $null) -split "`n" | Where-Object { $_ -match '(?i)status|progress' -and $_ -notmatch 'https?://' } | Select-Object -First 30 }
  "tampil" { $o = Panggil "GET" ("/api/agent/tasks/" + $Id) $null | ConvertFrom-Json; $x = if ($o.task) { $o.task } else { $o }; Ringkas $x; Write-Output ("est=" + $x.estimateHours + " prog=" + $x.progressPercent + " due=" + $x.dueAt) }
  "patch" { $b = Get-Content $Berkas -Raw -Encoding UTF8; Panggil "PATCH" ("/api/agent/tasks/" + $Id) $b | Out-Null; Write-Output "patch ok" }
  "buat" {
    $b = Get-Content $Berkas -Raw -Encoding UTF8
    $o = Panggil "POST" "/api/agent/tasks" $b | ConvertFrom-Json
    $x = if ($o.task) { $o.task } else { $o }
    Write-Output ("dibuat: " + $x.id + " | " + $x.title)
  }
  "komentar" {
    $teks = (Get-Content $Berkas -Raw -Encoding UTF8).Trim()
    $b = @{ body = $teks; content = $teks; text = $teks } | ConvertTo-Json
    Panggil "POST" ("/api/agent/tasks/" + $Id + "/comments") $b | Out-Null; Write-Output "komentar ok"
  }
}
