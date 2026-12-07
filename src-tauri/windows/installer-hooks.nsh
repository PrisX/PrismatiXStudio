; PrismatiX Studio: installer hooks (tauri.windows.conf.json bundle.windows.nsis.installerHooks).
;
; "Open with PrismatiX Studio" on a folder and on a folder's background in
; File Explorer, so a project opens from the file manager like it does from a
; .pxstudio file. The Studio opens the project the folder is (or is in), and
; says so when it is not one. The installer installs for the current user
; (Tauri's default installMode), so SHCTX is HKCU and no administrator rights
; are needed; a per-machine install writes HKLM the same way. The uninstaller
; removes both entries. The menu text, and the names File Explorer shows for
; .pxstudio and .pxproject files, follow the Windows display language at
; install time: Japanese, Simplified Chinese, Traditional Chinese, else
; English, like the Studio's own first-run language (src/lib/i18n/locale.ts).
; Saved as UTF-8 with a BOM: the text is Chinese and Japanese.
;
; The engine, the bridge and the Node.js runtime the Studio carries
; (tauri.engine.conf.json resources engine/, bridge/, node/) are replaced as a
; whole: installing over an earlier version would otherwise leave that
; version's files beside the new ones (an rc.1 install kept its
; prismatix-*-0.1.0-rc.1.tgz next to rc.2's, and its old @prismatix packages in
; engine/tools/node_modules). Each folder is removed before the files are
; copied, and again after uninstalling, only when it is the Studio's: the
; Studio's executable is in $INSTDIR and the folder holds the file that only
; the Studio's copy has, so a folder of the same name in a directory the
; author chose is never touched. None of them holds links (npm extracts the
; engine's tarballs into engine/tools).

!macro PRISMATIX_FOLDER_VERB KEY TEXT
  WriteRegStr SHCTX "Software\Classes\${KEY}\shell\PrismatiXStudio" "MUIVerb" "${TEXT}"
  WriteRegStr SHCTX "Software\Classes\${KEY}\shell\PrismatiXStudio" "Icon" '"$INSTDIR\${MAINBINARYNAME}.exe",0'
  WriteRegStr SHCTX "Software\Classes\${KEY}\shell\PrismatiXStudio\command" "" '"$INSTDIR\${MAINBINARYNAME}.exe" "%V"'
!macroend

!macro PRISMATIX_REMOVE_OWN_FOLDER NAME MARKER
  ${If} ${FileExists} "$INSTDIR\${MAINBINARYNAME}.exe"
  ${AndIf} ${FileExists} "$INSTDIR\${NAME}\${MARKER}"
    RMDir /r "$INSTDIR\${NAME}"
  ${EndIf}
!macroend

!macro PRISMATIX_REMOVE_CARRIED
  ${If} "$INSTDIR" != ""
    !insertmacro PRISMATIX_REMOVE_OWN_FOLDER "engine" "tools\package.json"
    !insertmacro PRISMATIX_REMOVE_OWN_FOLDER "bridge" "server.ts"
    !insertmacro PRISMATIX_REMOVE_OWN_FOLDER "node" "runtime.json"
  ${EndIf}
!macroend

; Before any file is copied. The Studio is closed first (the template asks
; again right after; by then it is), so no file in use is half removed.
!macro NSIS_HOOK_PREINSTALL
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  !insertmacro PRISMATIX_REMOVE_CARRIED
!macroend

; The file types' names, written over the English ones the template's file
; associations wrote just before (tauri.conf.json bundle.fileAssociations: the
; class key is the association's name), with the open verb's text.
!macro PRISMATIX_FILE_TYPE CLASS NAME VERB
  Push $5
  ClearErrors
  ReadRegStr $5 SHCTX "Software\Classes\${CLASS}" ""
  ${IfNot} ${Errors}
    WriteRegStr SHCTX "Software\Classes\${CLASS}" "" "${NAME}"
    WriteRegStr SHCTX "Software\Classes\${CLASS}\shell\open" "" "${VERB}"
  ${EndIf}
  Pop $5
!macroend

!macro NSIS_HOOK_POSTINSTALL
  Push $0
  Push $1
  Push $2
  Push $3
  Push $4
  ; The Windows display language (a LANGID: primary language in the low ten
  ; bits; for Chinese the sublanguage tells Simplified from Traditional).
  System::Call 'kernel32::GetUserDefaultUILanguage() i .r0'
  IntOp $1 $0 & 0x3FF
  StrCpy $2 "Open with PrismatiX Studio"
  StrCpy $3 "PrismatiX Studio project"
  StrCpy $4 "PrismatiX project"
  ${If} $1 = 0x11
    StrCpy $2 "PrismatiX Studio で開く"
    StrCpy $3 "PrismatiX Studio プロジェクト"
    StrCpy $4 "PrismatiX プロジェクト"
  ${ElseIf} $1 = 0x04
    ; zh-CN 0x0804, zh-SG 0x1004, zh-Hans 0x0004 / 0x7804: Simplified; the rest Traditional.
    ${If} $0 = 0x0804
    ${OrIf} $0 = 0x1004
    ${OrIf} $0 = 0x0004
    ${OrIf} $0 = 0x7804
      StrCpy $2 "用 PrismatiX Studio 打开"
      StrCpy $3 "PrismatiX Studio 项目"
      StrCpy $4 "PrismatiX 项目"
    ${Else}
      StrCpy $2 "用 PrismatiX Studio 開啟"
      StrCpy $3 "PrismatiX Studio 專案"
      StrCpy $4 "PrismatiX 專案"
    ${EndIf}
  ${EndIf}
  !insertmacro PRISMATIX_FOLDER_VERB "Directory" "$2"
  !insertmacro PRISMATIX_FOLDER_VERB "Directory\Background" "$2"
  !insertmacro PRISMATIX_FILE_TYPE "PrismatiX Studio project" "$3" "$2"
  !insertmacro PRISMATIX_FILE_TYPE "PrismatiX project" "$4" "$2"
  Pop $4
  Pop $3
  Pop $2
  Pop $1
  Pop $0
!macroend

!macro NSIS_HOOK_PREUNINSTALL
  DeleteRegKey SHCTX "Software\Classes\Directory\shell\PrismatiXStudio"
  DeleteRegKey SHCTX "Software\Classes\Directory\Background\shell\PrismatiXStudio"
  ; While the executable is still there (PRISMATIX_REMOVE_OWN_FOLDER checks it):
  ; what an earlier version left that this uninstaller's file list does not name.
  !insertmacro CheckIfAppIsRunning "$INSTDIR\${MAINBINARYNAME}.exe" "${PRODUCTNAME}"
  !insertmacro PRISMATIX_REMOVE_CARRIED
!macroend
