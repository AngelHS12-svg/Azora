param([string]$Sdk = "$env:LOCALAPPDATA\Android\Sdk", [string]$Jdk = 'C:\Program Files\Microsoft\jdk-11.0.16.101-hotspot')
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$qaBuild = Join-Path $projectRoot 'android-local\.qa\instrumentation'
$toolsRoot = Join-Path $Sdk 'build-tools\34.0.0'
$androidJar = Join-Path $Sdk 'platforms\android-34\android.jar'
$env:JAVA_HOME = $Jdk
foreach($directory in @($qaBuild, "$qaBuild\classes", "$qaBuild\dex", "$qaBuild\assets")) { New-Item -ItemType Directory -Path $directory -Force | Out-Null }
function Invoke-Checked([string]$Executable,[string[]]$Arguments) { & $Executable @Arguments; if($LASTEXITCODE -ne 0) { throw "Fallo de herramienta QA: $Executable" } }
Push-Location $projectRoot
try {
    Invoke-Checked 'node' @('scripts/create-android-qa-fixture.mjs', "$qaBuild\assets\qa-account.json")
    Invoke-Checked "$toolsRoot\aapt2.exe" @('link', '-o', "$qaBuild\unsigned.apk", '-I', $androidJar, '--manifest', "$projectRoot\android-local\tests\AndroidManifest.xml")
    Invoke-Checked "$Jdk\bin\javac.exe" @('-encoding', 'UTF-8', '-source', '8', '-target', '8', '-bootclasspath', "$androidJar;$toolsRoot\core-lambda-stubs.jar", '-d', "$qaBuild\classes", "$projectRoot\android-local\tests\mx\azora\qa\BiometricFlowInstrumentation.java")
    $classFiles = @(Get-ChildItem -LiteralPath "$qaBuild\classes" -Recurse -Filter '*.class' | ForEach-Object { $_.FullName })
    Invoke-Checked "$toolsRoot\d8.bat" (@('--lib', $androidJar, '--min-api', '26', '--output', "$qaBuild\dex") + $classFiles)
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    Add-Type -AssemblyName System.IO.Compression
    $archive = [IO.Compression.ZipFile]::Open("$qaBuild\unsigned.apk", [IO.Compression.ZipArchiveMode]::Update)
    try {
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, "$qaBuild\dex\classes.dex", 'classes.dex') | Out-Null
        [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive, "$qaBuild\assets\qa-account.json", 'assets/qa-account.json') | Out-Null
    } finally { $archive.Dispose() }
    Invoke-Checked "$toolsRoot\zipalign.exe" @('-f', '4', "$qaBuild\unsigned.apk", "$qaBuild\aligned.apk")
    Invoke-Checked "$toolsRoot\apksigner.bat" @('sign', '--ks', "$projectRoot\secrets\android-local\azora-local-test.jks", '--ks-key-alias', 'azora-local-test', '--ks-pass', "file:$projectRoot\secrets\android-local\signing-password.txt", '--out', "$qaBuild\azora-biometric-qa.apk", "$qaBuild\aligned.apk")
    Write-Output 'APK de instrumentacion creada solo para el emulador AzoraQA.'
} finally { Pop-Location }
