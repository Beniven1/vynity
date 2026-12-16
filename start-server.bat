@echo off
title Vynity Server
echo ===================================================
echo               Starting Vynity Server
echo ===================================================
echo.
echo Local Address:    http://localhost:5173/
echo.
echo NOTE FOR MOBILE / ANDROID:
echo 1. Connect your phone to your local Wi-Fi network.
echo 2. Open Android Chrome and enter your computer's local Network IP address.
echo 3. Tap the 3 dots in Chrome -^> "Install app" / "Add to Home screen"
echo.
npm run dev -- --host
pause
