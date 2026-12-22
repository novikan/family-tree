$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    npm.cmd run build
    if ($LASTEXITCODE) {throw 'Build failed'}
    $app = Get-Item -LiteralPath 'out/Семейное древо.exe'
    Copy-Item -LiteralPath $app.FullName -Destination 'release/FamilyTree.exe' -Force
    Copy-Item -LiteralPath 'release/guide.txt' -Destination 'out/Как пользоваться.txt' -Force
    Compress-Archive -LiteralPath $app.FullName,'out/Как пользоваться.txt','licenses' -DestinationPath 'release/FamilyTree.zip' -Force
    Get-FileHash -LiteralPath 'release/FamilyTree.exe','release/FamilyTree.zip' -Algorithm SHA256
} finally {
    Pop-Location
}
