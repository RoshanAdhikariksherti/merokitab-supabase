@echo off
REM MeroKitab — start the local API backend (replaces Render while it is down)
REM Serves the mobile app + admin dashboard at http://<this-PC-LAN-IP>:5000
cd /d "%~dp0"
echo Starting MeroKitab API with .env.development ...
echo Health check will be at http://localhost:5000/healthz
npm run server:dev
pause
