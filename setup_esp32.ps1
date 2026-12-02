$ErrorActionPreference = "Stop"

$projectDir = "D:\School\DATN\Giam_sat_tu_dien\ESP32-main\ESP32\firmware\powergrid_esp32"

function Test-ToolAvailable {
    param([string]$Name)

    if (-not (Get-Command -Name $Name -ErrorAction SilentlyContinue)) {
        throw "Thiếu lệnh '$Name'. Hãy cài Python/PlatformIO trước."
    }
}

Write-Host "== Kiểm tra Python =="
$pythonCommand = if (Get-Command py -ErrorAction SilentlyContinue) {
    "py"
} elseif (Get-Command python -ErrorAction SilentlyContinue) {
    "python"
} else {
    throw "Không tìm thấy Python. Cài Python trước rồi chạy lại script."
}
Test-ToolAvailable $pythonCommand

Write-Host "== Cài PlatformIO =="
& $pythonCommand -m pip install --upgrade pip
& $pythonCommand -m pip install platformio

Write-Host "PlatformIO version:"
& $pythonCommand -m platformio --version

Set-Location $projectDir

if (-not (Test-Path "$projectDir\secrets.h")) {
    Copy-Item "$projectDir\secrets.example.h" "$projectDir\secrets.h"
    Write-Host "Đã tạo file secrets.h từ mẫu."
}

Write-Host "== Mở secrets.h để bạn chỉnh biến môi trường =="
notepad "$projectDir\secrets.h"

Write-Host "== Build firmware ESP32 =="
& $pythonCommand -m platformio run -e esp32dev

Write-Host ""
Write-Host "Build xong. Nếu muốn upload lên board, chạy:"
Write-Host "  $pythonCommand -m platformio run -e esp32dev -t upload"
Write-Host "Nếu muốn xem serial monitor, chạy:"
Write-Host "  $pythonCommand -m platformio device monitor --baud 115200"
