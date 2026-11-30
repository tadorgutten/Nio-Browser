@echo off
REM Bygger Nio Browser lokalt (til testing). Vanligvis bygger GitHub appen for deg.
set "JAVA_HOME=C:\Program Files\Android\Android Studio\jbr"
call gradlew.bat assembleDebug
copy /Y app\build\outputs\apk\debug\app-debug.apk Nettleser.apk
echo.
echo Ferdig! Nettleser.apk ligger i prosjektmappen.
pause
