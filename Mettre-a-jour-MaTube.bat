@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Mettre a jour MaTube
where node >nul 2>&1
if errorlevel 1 goto pasnode
:cherche
where makensis >nul 2>&1
if not errorlevel 1 goto nsisok
if exist "%ProgramFiles(x86)%\NSIS\makensis.exe" set "PATH=%PATH%;%ProgramFiles(x86)%\NSIS"
if exist "%ProgramFiles%\NSIS\makensis.exe" set "PATH=%PATH%;%ProgramFiles%\NSIS"
where makensis >nul 2>&1
if not errorlevel 1 goto nsisok
if defined DEJAESSAYE goto nsisko
set DEJAESSAYE=1
echo.
echo L outil NSIS (il fabrique l installateur Windows) n est pas installe.
choice /m "Je l installe maintenant avec Windows (winget)"
if errorlevel 2 exit /b
winget install -e --id NSIS.NSIS --accept-package-agreements --accept-source-agreements
goto cherche
:nsisko
echo NSIS est installe mais introuvable : ferme cette fenetre et relance le fichier.
pause
exit /b
:nsisok
if not exist node_modules call npm install
if not exist bin call npx neu update
call npm run build
if errorlevel 1 goto erreur
call npm run installer
if errorlevel 1 goto erreur
node publier-matube.js
echo.
pause
exit /b
:erreur
echo.
echo Une etape a echoue : regarde le message au-dessus.
pause
exit /b
:pasnode
echo Node.js n est pas installe.
pause
exit /b
