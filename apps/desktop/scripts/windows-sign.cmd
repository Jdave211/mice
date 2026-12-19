@echo off
setlocal DisableDelayedExpansion
set "signTool=%MICE_DESKTOP_WINDOWS_SIGNTOOL%"
set "certificateFile=%MICE_DESKTOP_WINDOWS_CER_FILE%"
set "tokenPin=%MICE_DESKTOP_WINDOWS_TOKEN_PIN%"
set "keyContainer=%MICE_DESKTOP_WINDOWS_KEY_CONTAINER%"
set "targetFile=%MICE_DESKTOP_WINDOWS_SIGN_TARGET%"
set "appendSignature="
if "%MICE_DESKTOP_WINDOWS_SIGN_APPEND%"=="1" set "appendSignature=/as"
set "MICE_DESKTOP_WINDOWS_SIGNTOOL="
set "MICE_DESKTOP_WINDOWS_CER_FILE="
set "MICE_DESKTOP_WINDOWS_TOKEN_PIN="
set "MICE_DESKTOP_WINDOWS_KEY_CONTAINER="
set "MICE_DESKTOP_WINDOWS_SIGN_TARGET="
set "MICE_DESKTOP_WINDOWS_SIGN_APPEND="
set "signTool=" & set "certificateFile=" & set "tokenPin=" & set "keyContainer=" & set "targetFile=" & set "appendSignature=" & "%signTool%" sign /v /fd sha256 /f "%certificateFile%" /kc "[{{%tokenPin%}}]=%keyContainer%" /csp "eToken Base Cryptographic Provider" %appendSignature% "%targetFile%"
exit /b %errorlevel%
