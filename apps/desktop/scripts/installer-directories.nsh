!include "LogicLib.nsh"

Var miceFinalDirectory
Var miceNewDirectory
Var miceOldDirectory
Var miceOldMoved
Var miceNewMoved
Var miceDirectoryError
Var miceDirectorySource
Var miceDirectoryDestination
Var miceRestoreError
Var miceDirectoryLogDirectory
Var miceRecoveryStopped

; MoveFileEx preserves the destination and exposes the Windows error before rollback changes it.
; Open files inside a directory can make its rename return access denied (5).
!macro miceDirectoryOperation SOURCE DESTINATION RESULT PHASE
  Push $0
  Push $1
  Push $2
  StrCpy $0 0
  ${Do}
    ${If} "${DESTINATION}" == ""
      System::Call 'kernel32::RemoveDirectoryW(w "${SOURCE}") i.r1 ?e'
    ${Else}
      System::Call 'kernel32::MoveFileExW(w "${SOURCE}", w "${DESTINATION}", i 0) i.r1 ?e'
    ${EndIf}
    Pop ${RESULT}
    ${If} "${DESTINATION}" == ""
      ${If} ${RESULT} == 2
      ${OrIf} ${RESULT} == 3
        StrCpy $1 1
      ${EndIf}
    ${EndIf}
    ${If} $1 != 0
      StrCpy ${RESULT} 0
      ${ExitDo}
    ${EndIf}
    ClearErrors
    FileOpen $2 "$PLUGINSDIR\directory-operations.log" a
    ${IfNot} ${Errors}
      FileSeek $2 0 END
      FileWrite $2 "${PHASE}: Windows error: ${RESULT}$\r$\n"
      FileClose $2
    ${EndIf}
    ${If} ${RESULT} != 5
    ${AndIf} ${RESULT} != 32
    ${AndIf} ${RESULT} != 33
      ${ExitDo}
    ${EndIf}
    IntOp $0 $0 + 1
    ${If} $0 >= 10
      ${ExitDo}
    ${EndIf}
    IntOp $1 $0 * 250
    Sleep $1
  ${Loop}
  Pop $2
  Pop $1
  Pop $0
!macroend

!macro miceReportDirectoryFailure
  ${If} $miceRestoreError != 0
    StrCpy $miceRecoveryStopped "1"
  ${EndIf}
  !ifmacrodef customInstallerDirectoryFailed
    !insertmacro customInstallerDirectoryFailed
  !else
    DetailPrint "Directory operation failed ($miceDirectoryError): $miceDirectorySource -> $miceDirectoryDestination; restore error: $miceRestoreError"
  !endif
!macroend

!macro miceExtractPayload FILE
  !ifmacrodef customInstallerExtract
    !insertmacro customInstallerExtract "${FILE}"
  !else
    nsExec::ExecToStack '"$PLUGINSDIR\mice-7za.exe" x -y -bd -bb0 "-o$INSTDIR" "${FILE}"'
    Pop $R0
    Pop $R1
  !endif
  ${If} $R0 != 0
    DetailPrint $R1
    Call miceRollbackDirectories
    !ifmacrodef customInstallerExtractFailed
      !insertmacro customInstallerExtractFailed "${FILE}"
    !else
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(decompressionFailed)" /SD IDOK
    !endif
    SetErrorLevel 2
    Quit
  ${EndIf}
!macroend

!macro miceStageApplication
  !ifdef MICE_INSTALLER_LOG_DIR
    ; electron-builder defines the cache name after including our function bodies, before this section expands.
    StrCpy $miceDirectoryLogDirectory "${MICE_INSTALLER_LOG_DIR}"
  !endif
  StrCpy $miceFinalDirectory $INSTDIR
  System::Call 'ole32::CoCreateGuid(g .r0) i .r1'
  ${If} $1 != 0
    SetErrorLevel 2
    Quit
  ${EndIf}
  StrCpy $miceNewDirectory "$INSTDIR.new-$0"
  StrCpy $miceOldDirectory "$INSTDIR.old-$0"
  StrCpy $miceOldMoved ""
  StrCpy $miceNewMoved ""
  StrCpy $miceDirectoryError 0
  StrCpy $miceRestoreError 0
  StrCpy $miceRecoveryStopped ""
  ClearErrors
  CreateDirectory $miceNewDirectory
  ${If} ${Errors}
    SetErrorLevel 2
    Quit
  ${EndIf}
  File /oname=$PLUGINSDIR\mice-7za.exe "${MICE_SEVENZIP_PATH}"
  StrCpy $INSTDIR $miceNewDirectory
  SetOutPath $INSTDIR
  !insertmacro installApplicationFiles
  !ifdef MICE_SEVENZIP_LICENSE_DIR
    File /oname=7zip-installer-LICENSE.txt "${MICE_SEVENZIP_LICENSE_DIR}\LICENSE.txt"
    File /oname=7zip-installer-COPYING.txt "${MICE_SEVENZIP_LICENSE_DIR}\COPYING"
  !endif
  !ifdef UNINSTALLER_ICON
    File /oname=uninstallerIcon.ico "${UNINSTALLER_ICON}"
  !endif
  StrCpy $INSTDIR $miceFinalDirectory
  SetOutPath $PLUGINSDIR
!macroend

Function .onGUIEnd
  Call miceCleanupDirectories
FunctionEnd

Function miceCleanupDirectories
  ${If} $miceRecoveryStopped == "1"
    Return
  ${EndIf}
  ${If} $miceFinalDirectory != ""
    Call miceRollbackDirectories
  ${EndIf}
FunctionEnd

; Only directories created or renamed by this installer are removed during rollback.
Function miceRollbackDirectories
  SetOutPath $PLUGINSDIR
  ${If} $miceNewMoved == "1"
    RMDir /r "\\?\$miceFinalDirectory"
    StrCpy $miceNewMoved ""
  ${EndIf}
  ${If} $miceOldMoved == "1"
    !insertmacro miceDirectoryOperation "$miceOldDirectory" "$miceFinalDirectory" $miceRestoreError "restore"
    ${If} $miceRestoreError != 0
      ; Leave the complete backup in place if another process prevents restoration.
      DetailPrint $miceOldDirectory
      RMDir /r "\\?\$miceNewDirectory"
      Return
    ${EndIf}
    StrCpy $miceOldMoved ""
  ${EndIf}
  ${If} $miceNewDirectory != ""
    RMDir /r "\\?\$miceNewDirectory"
  ${EndIf}
  StrCpy $INSTDIR $miceFinalDirectory
FunctionEnd

Function micePromoteDirectories
  !ifmacrodef InstallerPublishStage
    !insertmacro InstallerPublishStage 2
  !endif
  ; SetOutPath opens a directory handle; release it before either rename.
  SetOutPath $PLUGINSDIR
  ClearErrors
  ${If} ${FileExists} "$miceFinalDirectory\*.*"
    StrCpy $miceDirectorySource $miceFinalDirectory
    StrCpy $miceDirectoryDestination $miceOldDirectory
    !insertmacro miceDirectoryOperation "$miceDirectorySource" "$miceDirectoryDestination" $miceDirectoryError "backup"
    ${If} $miceDirectoryError != 0
      Call miceRollbackDirectories
      !insertmacro miceReportDirectoryFailure
      SetErrors
      Return
    ${EndIf}
    StrCpy $miceOldMoved "1"
  ${Else}
    ; NSIS can create the destination before the install section starts.
    StrCpy $miceDirectorySource $miceFinalDirectory
    StrCpy $miceDirectoryDestination ""
    !insertmacro miceDirectoryOperation "$miceDirectorySource" "" $miceDirectoryError "remove-empty"
    ${If} $miceDirectoryError != 0
      Call miceRollbackDirectories
      !insertmacro miceReportDirectoryFailure
      SetErrors
      Return
    ${EndIf}
  ${EndIf}
  ClearErrors
  StrCpy $miceDirectorySource $miceNewDirectory
  StrCpy $miceDirectoryDestination $miceFinalDirectory
  !insertmacro miceDirectoryOperation "$miceDirectorySource" "$miceDirectoryDestination" $miceDirectoryError "promote"
  ${If} $miceDirectoryError != 0
    Call miceRollbackDirectories
    !insertmacro miceReportDirectoryFailure
    SetErrors
    Return
  ${EndIf}
  StrCpy $miceNewMoved "1"
  SetOutPath $miceFinalDirectory
  !ifmacrodef InstallerPublishStage
    !insertmacro InstallerPublishStage 3
  !endif
  ClearErrors
FunctionEnd

!macro miceFinishDirectories
  StrCpy $miceNewMoved ""
  ${If} $miceOldMoved == "1"
    RMDir /r "\\?\$miceOldDirectory"
    StrCpy $miceOldMoved ""
  ${EndIf}
!macroend
