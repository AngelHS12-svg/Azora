param([string]$Sdk = "$env:LOCALAPPDATA\Android\Sdk")
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$qaRoot = Join-Path $projectRoot 'android-local\.qa'
$avdRoot = Join-Path $qaRoot 'avd'
$deviceRoot = Join-Path $avdRoot 'AzoraQA.avd'
New-Item -ItemType Directory -Path $deviceRoot -Force | Out-Null
$env:ANDROID_AVD_HOME = $avdRoot
$env:ANDROID_USER_HOME = $qaRoot
$env:ANDROID_EMULATOR_HOME = $qaRoot
$encoding = [Text.UTF8Encoding]::new($false)
[IO.File]::WriteAllText("$avdRoot\AzoraQA.ini", "avd.ini.encoding=UTF-8`npath=$deviceRoot`ntarget=android-35`n", $encoding)
$config = @"
avd.ini.encoding=UTF-8
AvdId=AzoraQA
avd.ini.displayname=Azora QA local
image.sysdir.1=$Sdk\system-images\android-35\google_apis_playstore\x86_64\
tag.id=google_apis_playstore
tag.display=Google Play
abi.type=x86_64
hw.cpu.arch=x86_64
hw.cpu.ncore=2
hw.ramSize=1536
hw.lcd.width=1080
hw.lcd.height=1920
hw.lcd.density=420
hw.keyboard=yes
hw.gpu.enabled=yes
hw.gpu.mode=swiftshader_indirect
hw.audioInput=no
hw.camera.back=none
hw.camera.front=none
disk.dataPartition.size=2G
showDeviceFrame=no
fastboot.forceColdBoot=yes
"@
[IO.File]::WriteAllText("$deviceRoot\config.ini", $config, $encoding)
$process = Start-Process -FilePath "$Sdk\emulator\emulator.exe" -ArgumentList @('-avd', 'AzoraQA', '-port', '5580', '-no-window', '-no-audio', '-no-boot-anim', '-no-snapshot', '-no-metrics', '-gpu', 'swiftshader_indirect') -WindowStyle Hidden -PassThru -RedirectStandardOutput "$qaRoot\emulator.log" -RedirectStandardError "$qaRoot\emulator-error.log"
Write-Output "Emulador de pruebas iniciado, proceso $($process.Id). No se usa un teléfono real."
