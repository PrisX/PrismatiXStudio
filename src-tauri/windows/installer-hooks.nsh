; PrismatiX Studio: installer hooks (tauri.windows.conf.json bundle.windows.nsis.installerHooks).
;
; "Open with PrismatiX Studio" on a folder and on a folder's background in
; File Explorer, so a project opens from the file manager like it does from a
; .pxstudio file. The Studio opens the project the folder is (or is in), and
; says so when it is not one. The installer installs for the current user
; (Tauri's default installMode), so SHCTX is HKCU and no administrator rights
; are needed; a per-machine install writes HKLM the same way. The uninstaller
; removes both entries. Saved as UTF-8 with a BOM: the menu text is Chinese.

!macro PRISMATIX_FOLDER_VERB KEY TEXT
  WriteRegStr SHCTX "Software\Classes\${KEY}\shell\PrismatiXStudio" "MUIVerb" "${TEXT}"
  WriteRegStr SHCTX "Software\Classes\${KEY}\shell\PrismatiXStudio" "Icon" '"$INSTDIR\${MAINBINARYNAME}.exe",0'
  WriteRegStr SHCTX "Software\Classes\${KEY}\shell\PrismatiXStudio\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%V"'
!macroend

!macro NSIS_HOOK_POSTINSTALL
  Push $0
  Push $1
  ; The menu follows the Windows display language: Chinese, else English.
  System::Call 'kernel32::GetUserDefaultUILanguage() i .r0'
  IntOp $0 $0 & 0x3FF
  StrCpy $1 "Open with PrismatiX Studio"
  ${If} $0 = 0x04
    StrCpy $1 "用 PrismatiX Studio 開啟"
  ${EndIf}
  !insertmacro PRISMATIX_FOLDER_VERB "Directory" "$1"
  !insertmacro PRISMATIX_FOLDER_VERB "Directory\Background" "$1"
  Pop $1
  Pop $0
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegKey SHCTX "Software\Classes\Directory\shell\PrismatiXStudio"
  DeleteRegKey SHCTX "Software\Classes\Directory\Background\shell\PrismatiXStudio"
!macroend
