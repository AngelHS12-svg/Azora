param(
    [string]$Sdk = "$env:LOCALAPPDATA\Android\Sdk",
    [string]$Jdk = "C:\Program Files\Microsoft\jdk-11.0.16.101-hotspot"
)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$nativeRoot = Join-Path $projectRoot 'android-local'
$buildRoot = Join-Path $nativeRoot 'build'
$privateRoot = Join-Path $projectRoot 'secrets\android-local'
$outputRoot = Join-Path $projectRoot 'artifacts\android'
$buildTools = Join-Path $Sdk 'build-tools\34.0.0'
$platformJar = Join-Path $Sdk 'platforms\android-34\android.jar'
$env:JAVA_HOME = $Jdk
function Invoke-Checked([string]$Executable, [string[]]$Arguments) {
    & $Executable @Arguments
    if ($LASTEXITCODE -ne 0) { throw "Falló la herramienta: $Executable (código $LASTEXITCODE)" }
}
foreach ($required in @($platformJar, "$buildTools\aapt2.exe", "$Jdk\bin\javac.exe")) {
    if (-not (Test-Path -LiteralPath $required)) { throw "No se encontró $required. Indica -Sdk y -Jdk." }
}
# Only this known build directory is replaced. No application data is read.
if (Test-Path -LiteralPath $buildRoot) {
    $resolvedBuild = (Resolve-Path -LiteralPath $buildRoot).Path
    if ($resolvedBuild -ne "$projectRoot\android-local\build") { throw 'Ruta de compilación fuera del proyecto.' }
    Remove-Item -LiteralPath $resolvedBuild -Recurse -Force
}
foreach ($folder in @($buildRoot, "$buildRoot\res\drawable", "$buildRoot\res\xml", "$buildRoot\assets\web\icons", "$buildRoot\classes", "$buildRoot\dex", "$buildRoot\gen", $privateRoot, $outputRoot)) {
    New-Item -ItemType Directory -Path $folder -Force | Out-Null
}
Copy-Item -LiteralPath "$projectRoot\icons\icon-192.png" -Destination "$buildRoot\res\drawable\azora.png"
Copy-Item -LiteralPath "$nativeRoot\res\xml\network_security.xml" -Destination "$buildRoot\res\xml\network_security.xml"
$assets = @('index.html', 'ronda.css', 'auth.css', 'security.css', 'client.css', 'app.js', 'db.js', 'domain.js', 'workspace.js', 'vault.js', 'auth-client.js', 'access-view.js', 'client-ui.js', 'security-ui.js', 'privacy-ui.js', 'online-ui.js', 'time.js', 'device.js', 'biometric-flow.js', 'manifest.webmanifest')
foreach ($asset in $assets) { Copy-Item -LiteralPath (Join-Path $projectRoot $asset) -Destination "$buildRoot\assets\web\$asset" }
foreach ($asset in @('state-transport.js','sync-queue.js')) { Copy-Item -LiteralPath (Join-Path $projectRoot $asset) -Destination "$buildRoot\assets\web\$asset" }
foreach ($icon in @('icon.svg', 'icon-maskable.svg', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png')) {
    Copy-Item -LiteralPath "$projectRoot\icons\$icon" -Destination "$buildRoot\assets\web\icons\$icon"
}
$htmlPath = "$buildRoot\assets\web\index.html"
$html = [IO.File]::ReadAllText($htmlPath).Replace('<head>', '<head><meta name="azora-edition" content="android-local">')
[IO.File]::WriteAllText($htmlPath, $html, [Text.UTF8Encoding]::new($false))
$cryptoTestOutput = Join-Path $buildRoot 'crypto-check'
New-Item -ItemType Directory -Path $cryptoTestOutput -Force | Out-Null
Invoke-Checked "$Jdk\bin\javac.exe" @('-encoding', 'UTF-8', '-d', $cryptoTestOutput, "$nativeRoot\src\mx\azora\local\BiometricCipher.java", "$nativeRoot\tests\mx\azora\local\BiometricCipherTest.java")
Invoke-Checked "$Jdk\bin\java.exe" @('-cp', $cryptoTestOutput, 'mx.azora.local.BiometricCipherTest')
Invoke-Checked "$buildTools\aapt2.exe" @('compile', '--dir', "$buildRoot\res", '-o', "$buildRoot\resources.zip")
Invoke-Checked "$buildTools\aapt2.exe" @('link', '-o', "$buildRoot\unsigned.apk", '-I', $platformJar, '--manifest', "$nativeRoot\AndroidManifest.xml", '--java', "$buildRoot\gen", "$buildRoot\resources.zip")
$sourceFiles = @(Get-ChildItem -LiteralPath "$nativeRoot\src" -Recurse -Filter '*.java' | ForEach-Object { $_.FullName })
Invoke-Checked "$Jdk\bin\javac.exe" (@('-encoding', 'UTF-8', '-source', '8', '-target', '8', '-bootclasspath', "$platformJar;$buildTools\core-lambda-stubs.jar", '-d', "$buildRoot\classes") + $sourceFiles)
$classFiles = @(Get-ChildItem -LiteralPath "$buildRoot\classes" -Recurse -Filter '*.class' | ForEach-Object { $_.FullName })
Invoke-Checked "$buildTools\d8.bat" (@('--lib', $platformJar, '--min-api', '26', '--output', "$buildRoot\dex") + $classFiles)
Add-Type -AssemblyName System.IO.Compression.FileSystem
Add-Type -AssemblyName System.IO.Compression
$archive = [IO.Compression.ZipFile]::Open("$buildRoot\unsigned.apk", [IO.Compression.ZipArchiveMode]::Update)
try {
    [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, "$buildRoot\dex\classes.dex", 'classes.dex', [IO.Compression.CompressionLevel]::Optimal) | Out-Null
    # AAPT2 on Windows can preserve backslashes below assets/. Android's
    # AssetManager requires ZIP names with forward slashes, regardless of host OS.
    $assetDirectory = "$buildRoot\assets\"
    foreach ($assetFile in Get-ChildItem -LiteralPath $assetDirectory -Recurse -File) {
        $entryName = 'assets/' + $assetFile.FullName.Substring($assetDirectory.Length).Replace('\', '/')
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, $assetFile.FullName, $entryName, [IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
    foreach ($entry in $archive.Entries) {
        if ($entry.FullName.Contains('\')) { throw "Ruta incompatible con Android dentro del APK: $($entry.FullName)" }
    }
    foreach ($asset in $assets) {
        if ($null -eq $archive.GetEntry("assets/web/$asset")) { throw "Falta un recurso obligatorio en el APK: $asset" }
    }
    $indexEntry = $archive.GetEntry('assets/web/index.html')
    $reader = [IO.StreamReader]::new($indexEntry.Open())
    try { $packagedHtml = $reader.ReadToEnd() } finally { $reader.Dispose() }
    if (-not $packagedHtml.Contains('name="azora-edition" content="android-local"')) { throw 'Falta la identidad Android en la pantalla empaquetada.' }
} finally { $archive.Dispose() }
Invoke-Checked "$buildTools\zipalign.exe" @('-f', '4', "$buildRoot\unsigned.apk", "$buildRoot\aligned.apk")
$keyPath = Join-Path $privateRoot 'azora-local-test.jks'
$passwordPath = Join-Path $privateRoot 'signing-password.txt'
if (-not (Test-Path -LiteralPath $keyPath)) {
    if (Test-Path -LiteralPath $passwordPath) { throw 'Existe una contraseña de firma sin almacén. Revisa secrets/android-local.' }
    $passwordBytes = New-Object byte[] 32
    $randomSource = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $randomSource.GetBytes($passwordBytes) } finally { $randomSource.Dispose() }
    [IO.File]::WriteAllText($passwordPath, [Convert]::ToBase64String($passwordBytes), [Text.Encoding]::ASCII)
    Invoke-Checked "$Jdk\bin\keytool.exe" @('-genkeypair', '-keystore', $keyPath, '-storetype', 'JKS', '-storepass:file', $passwordPath, '-keypass:file', $passwordPath, '-alias', 'azora-local-test', '-keyalg', 'RSA', '-keysize', '3072', '-validity', '3650', '-dname', 'CN=Azora Local Test, O=Azora, C=MX', '-noprompt')
}
if (-not (Test-Path -LiteralPath $passwordPath)) { throw 'Falta la contraseña privada de firma. No reemplaces la clave de una APK ya instalada.' }
$manifestDocument = [xml][IO.File]::ReadAllText("$nativeRoot\AndroidManifest.xml")
$versionName = $manifestDocument.manifest.GetAttribute('versionName', 'http://schemas.android.com/apk/res/android')
if ($versionName -notmatch '^[0-9]+\.[0-9]+\.[0-9]+-local$') { throw 'Version de Android no valida para el nombre de la APK.' }
$apkFileName = "Azora-$versionName.apk"
$apkPath = Join-Path $outputRoot $apkFileName
Invoke-Checked "$buildTools\apksigner.bat" @('sign', '--ks', $keyPath, '--ks-key-alias', 'azora-local-test', '--ks-pass', "file:$passwordPath", '--out', $apkPath, "$buildRoot\aligned.apk")
Invoke-Checked "$buildTools\apksigner.bat" @('verify', '--verbose', $apkPath)
$checksum = (Get-FileHash -LiteralPath $apkPath -Algorithm SHA256).Hash.ToLowerInvariant()
[IO.File]::WriteAllText("$apkPath.sha256", "$checksum  $apkFileName`n", [Text.Encoding]::ASCII)
Write-Output "APK creada: $apkPath"
Write-Output "SHA-256: $checksum"
