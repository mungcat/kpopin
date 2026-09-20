@echo off
cd /d "%~dp0"

echo 📦 Installing workspace dependencies...
call pnpm install --config.confirmModulesPurge=false

echo Starting Backend (api-server)...
pushd "%~dp0artifacts\api-server"
set "NODE_ENV=development"
set "PORT=8080"
:: dotenv is now loaded inside the api-server code, so we don't need manual loading here
start "Backend API Server" cmd /k "pnpm run build && pnpm run start"
popd

echo Starting Frontend (rhythm-game)...
pushd "%~dp0artifacts\rhythm-game"
set "PORT=5173"
set "BASE_PATH=/"
start "Frontend Game" cmd /k "pnpm run dev"
popd

echo ===================================================
echo 🚀 Both servers are starting in separate windows!
echo 💻 Frontend will be available at http://localhost:5173
echo ❌ Close those newly opened CMD windows to stop them.
echo ===================================================
pause