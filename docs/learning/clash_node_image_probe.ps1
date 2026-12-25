# 诊断：暂时逐节点验证 CDN 是否允许该出口，结束无条件恢复 Clash 原模式与选项。
# 不读取或输出节点凭据；API 经 Clash Verge 已有的本机命名管道访问。
param(
  [string[]]$Candidate = @(
    '🇭🇰 香港鸡蛋仔 | IPv4',
    '🇯🇵 日本关东煮 | IPv4',
    '🇸🇬 狮城肉骨茶 | IPv4',
    '🇺🇸 美国汉堡包 | CM'
  ),
  [string]$Url = 'https://iconfont.cdn.bcebos.com/img11/00cec4bae535fd912aa3ce7a6ac8d3aa.webp'
)
$ErrorActionPreference = 'Stop'
$proc = Get-CimInstance Win32_Process -Filter "Name='verge-mihomo.exe'" | Sort-Object CreationDate -Descending | Select-Object -First 1
$cmd = $proc.CommandLine
$pipe = [regex]::Match($cmd, '\\\.\\pipe\\(verge-mihomo-[^\s"]+)').Groups[1].Value
if (!$pipe) { throw 'Clash pipe not found' }
function Invoke-Clash([string]$Method, [string]$Path, [string]$Body = '') {
  $client = [IO.Pipes.NamedPipeClientStream]::new('.', $pipe, [IO.Pipes.PipeDirection]::InOut)
  $client.Connect(3000)
  try {
    $writer = [IO.StreamWriter]::new($client, [Text.UTF8Encoding]::new($false))
    $writer.NewLine = "`r`n"
    $writer.WriteLine("$Method $Path HTTP/1.1")
    $writer.WriteLine('Host: localhost')
    $writer.WriteLine('Connection: close')
    if ($Body) {
      $bytes = [Text.Encoding]::UTF8.GetBytes($Body)
      $writer.WriteLine('Content-Type: application/json')
      $writer.WriteLine("Content-Length: $($bytes.Length)")
    }
    $writer.WriteLine('')
    if ($Body) {
      $writer.Flush()
      $stream = $client
      $stream.Write($bytes, 0, $bytes.Length)
      $stream.Flush()
    } else { $writer.Flush() }
    $reader = [IO.StreamReader]::new($client, [Text.Encoding]::UTF8)
    return $reader.ReadToEnd()
  } finally { $client.Dispose() }
}
function Get-Json([string]$Raw) {
  $a = $Raw.IndexOf('{'); $b = $Raw.LastIndexOf('}')
  if ($a -lt 0 -or $b -lt $a) { return $null }
  return ($Raw.Substring($a, $b - $a + 1) | ConvertFrom-Json -AsHashtable)
}
$config = Get-Json (Invoke-Clash GET '/configs')
$proxies = (Get-Json (Invoke-Clash GET '/proxies')).proxies
$originalMode = $config.mode
$originalGlobal = $proxies.GLOBAL.now
Write-Output "original mode=$originalMode GLOBAL=$originalGlobal"
$nodeProbe = Join-Path $PSScriptRoot 'mynos_image_probe.mjs'
$apiProbe = 'G:\code\cola\rea-work\mynos_client.mjs'
try {
  Invoke-Clash PATCH '/configs' '{"mode":"global"}' | Out-Null
  foreach ($name in $Candidate) {
    if (!$proxies.ContainsKey($name)) { Write-Output "MISSING $name"; continue }
    $body = @{ name = $name } | ConvertTo-Json -Compress
    $path = '/proxies/GLOBAL'
    $put = Invoke-Clash PUT $path $body
    if ($put -notmatch 'HTTP/1\.1 20[04]') { Write-Output "SELECT FAILED $name $($put.Split("`n")[0])"; continue }
    $now = (Get-Json (Invoke-Clash GET '/proxies')).proxies.GLOBAL.now
    if ($now -ne $name) { Write-Output "SELECT MISMATCH desired=$name actual=$now"; continue }
    $apiRaw = (& node $apiProbe GET '/api/rank/pages.bc' - 2>&1 | Out-String).Trim()
    try {
      $api = $apiRaw | ConvertFrom-Json -AsHashtable
      $apiStatus = "rank_s=$($api.s)"
    } catch {
      $apiStatus = "rank_error=$($apiRaw.Split("`n")[0])"
    }
    $probe = (& node $nodeProbe $Url 2>&1 | Out-String).Trim()
    try {
      $result = $probe | ConvertFrom-Json
      Write-Output "NODE $name => $apiStatus, image HTTP $($result.nodeStatus), $($result.nodeBytes) bytes, $($result.nodeError)"
    } catch {
      Write-Output "NODE $name => $apiStatus, image_error=$($probe.Split("`n")[0])"
    }
  }
} finally {
  Invoke-Clash PUT '/proxies/GLOBAL' (@{ name = $originalGlobal } | ConvertTo-Json -Compress) | Out-Null
  Invoke-Clash PATCH '/configs' (@{ mode = $originalMode } | ConvertTo-Json -Compress) | Out-Null
  $restored = Get-Json (Invoke-Clash GET '/configs')
  $now = (Get-Json (Invoke-Clash GET '/proxies')).proxies.GLOBAL.now
  Write-Output "restored mode=$($restored.mode) GLOBAL=$now"
}
