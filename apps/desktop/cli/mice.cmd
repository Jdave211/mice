@echo off
setlocal DisableDelayedExpansion
set "ELECTRON_RUN_AS_NODE=1"
"%~dp0..\..\..\..\Mice.exe" --expose-internals "%~dp0..\..\..\app.asar\mice\node_modules\@mice-ai\mice-desktop-host\lib\cli.js" %*
exit /b %errorlevel%
