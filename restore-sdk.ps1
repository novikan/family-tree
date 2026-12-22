$ErrorActionPreference = 'Stop'
$folder = Join-Path $PSScriptRoot 'sdk'
$archive = Join-Path $folder 'webview.zip'
$version = '1.0.3405.78'
$expected = 'D035807B2AABA871E8C014759626F566E96934E6CE6F0587056EE81D5228C373'
New-Item -ItemType Directory -Force -Path $folder | Out-Null
if (-not (Test-Path -LiteralPath $archive)) {
    $url = "https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/$version/microsoft.web.webview2.$version.nupkg"
    Invoke-WebRequest -UseBasicParsing -Uri $url -OutFile $archive
}
if ((Get-FileHash -LiteralPath $archive -Algorithm SHA256).Hash -ne $expected) {
    throw 'WebView2 SDK checksum mismatch. Check sdk/webview.zip.'
}
Expand-Archive -LiteralPath $archive -DestinationPath (Join-Path $folder 'wv') -Force
Write-Output "WebView2 SDK $version"
