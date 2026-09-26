# Start the whole SilentSignal stack for manual testing, one PowerShell window per service.
# Run from anywhere:  powershell -ExecutionPolicy Bypass -File scripts\start_all.ps1
# Stop: close the windows (data stores keep running; `docker compose stop` to stop them).

$root = Split-Path -Parent $PSScriptRoot
$py = Join-Path $root ".venv\Scripts\python.exe"

Push-Location $root
docker compose up -d --wait
Pop-Location

function Start-Service($title, $dir, $command) {
    $script = "`$host.UI.RawUI.WindowTitle = '$title'; Set-Location '$dir'; $command"
    Start-Process powershell -ArgumentList "-NoExit", "-Command", $script
}

function Npm-Command($dir, $run) {
    # First run installs dependencies.
    if (Test-Path (Join-Path $dir "node_modules")) { $run } else { "npm install; $run" }
}

Start-Service "user backend :8000"  $root "& '$py' -m uvicorn user_backend.main:app --port 8000"
Start-Service "admin backend :8001" $root "& '$py' -m uvicorn admin_backend.main:app --port 8001"
Start-Service "agents :8002"        $root "& '$py' -m uvicorn agents.server:app --port 8002"

$webUser = Join-Path $root "frontend\web-user"
$webAdmin = Join-Path $root "frontend\web-admin"
$mobile = Join-Path $root "frontend\mobile"
Start-Service "web-user :5173"  $webUser  (Npm-Command $webUser "npm run dev")
Start-Service "web-admin :5174" $webAdmin (Npm-Command $webAdmin "npm run dev")
Start-Service "mobile :8081"    $mobile   (Npm-Command $mobile "npx expo start --web")

Write-Host ""
Write-Host "Mobile app (browser): http://localhost:8081"
Write-Host "User dashboard:       http://localhost:5173"
Write-Host "Admin dashboard:      http://localhost:5174"
