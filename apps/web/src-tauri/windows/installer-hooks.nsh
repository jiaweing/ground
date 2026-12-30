; NSIS hooks for the Ground installer (tauri.conf.json
; bundle.windows.nsis.installerHooks). Tauri includes this file before its
; MUI page macros, so the defines below take effect for those pages.
; ${__FILEDIR__} is this file's folder (src-tauri\windows), so no path here
; depends on where makensis runs.

; The uninstaller's icon. Tauri's template sets only the installer's icon
; (MUI_ICON), so uninstall.exe would keep the stock NSIS icon.
!ifndef MUI_UNICON
  !define MUI_UNICON "${__FILEDIR__}\..\icons\icon.ico"
!endif

; The publisher in the setup's and uninstaller's file details (Properties >
; Details, "Company"). Tauri's template fills in ProductName, FileDescription,
; copyright and the versions but leaves CompanyName out. MANUFACTURER is not
; defined yet when this file is included, so the name is written out here;
; apps/cli/test/release-details.test.ts keeps it equal to bundle.publisher.
!define GROUND_PUBLISHER "A Major Pte. Ltd."
VIAddVersionKey "CompanyName" "${GROUND_PUBLISHER}"

; The welcome page says what Ground is. $_CLICK is NSIS's own "Click Next to
; continue." in the installer's language.
!ifndef MUI_WELCOMEPAGE_TEXT
  !define MUI_WELCOMEPAGE_TEXT "Ground is a notes app. Every page is a plain Markdown file in a folder on this computer.$\r$\n$\r$\n$_CLICK"
!endif

; Up to 0.2.0 Ground had no publisher set, so those setups remembered the install
; folder under Software\amajor\Ground, from the bundle identifier. The template
; looks only under the publisher's key. With that key empty it misses a folder the
; user had picked, and on its "Already Installed" page it starts the old
; uninstaller with no folder, which NSIS answers with "Error launching installer"
; (tauri-apps/tauri#16716). Windows' list of installed apps has the folder whatever
; the publisher was, so it is copied from there before the template needs it.
!define GROUND_FOLDER_KEY "Software\${GROUND_PUBLISHER}\Ground"
!define GROUND_APPS_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Ground"

; Puts the folder it carried over on the stack, or an empty string when the
; template has the folder already or no Ground is installed.
Function GroundCarryOverFolder
  Push $0
  Push $1
  ReadRegStr $0 HKCU "${GROUND_FOLDER_KEY}" ""
  ${If} $0 != ""
    StrCpy $0 ""
  ${Else}
    ReadRegStr $0 HKCU "${GROUND_APPS_KEY}" "InstallLocation"
    ; The value is stored in quotes.
    StrCpy $1 $0 1
    ${If} $1 == '"'
      StrCpy $0 $0 -1 1
    ${EndIf}
    ${If} $0 != ""
      WriteRegStr HKCU "${GROUND_FOLDER_KEY}" "" $0
    ${EndIf}
  ${EndIf}
  Pop $1
  Exch $0
FunctionEnd

; Runs before the first page, in the wizard and with /P.
!ifndef MUI_CUSTOMFUNCTION_GUIINIT
  !define MUI_CUSTOMFUNCTION_GUIINIT GroundGuiInit
!endif

Function GroundGuiInit
  Call GroundSidebarForScale
  Push $0
  Call GroundCarryOverFolder
  Pop $0
  ; Moves to the old folder unless /D= asked for another one.
  ${If} $0 != ""
  ${AndIf} $INSTDIR == "$LOCALAPPDATA\Ground"
    StrCpy $INSTDIR $0
  ${EndIf}
  Pop $0
FunctionEnd

; /S opens no window, so there the folder is carried over before the files are copied.
!macro NSIS_HOOK_PREINSTALL
  ${If} ${Silent}
  ${AndIf} $CmdLineInstallDir == ""
    Push $0
    Call GroundCarryOverFolder
    Pop $0
    ${If} $0 != ""
    ${AndIf} $0 != $INSTDIR
      SetOutPath $0
      ; The template has just made the default folder. This removes it only when empty.
      RMDir $INSTDIR
      StrCpy $INSTDIR $0
    ${EndIf}
    Pop $0
  ${EndIf}
!macroend

; Drops the key of those older setups. Then refreshes Explorer's icons: Windows
; caches them by file path, so after an upgrade it can go on drawing the old
; ones. SHChangeNotify (SHCNE_ASSOCCHANGED) is the call installers make for that.
!macro NSIS_HOOK_POSTINSTALL
  DeleteRegKey HKCU "Software\amajor\Ground"
  DeleteRegKey /ifempty HKCU "Software\amajor"
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0x0000, p 0, p 0)'
!macroend

; Finish starts the app and then makes the desktop shortcut, and the setup window
; stays over the app until both are done, seconds on a slow PC (jiaweing/ground#17).
; MUI calls this before either, so the window goes as soon as Finish is pressed.
!macro NSIS_HOOK_PREFINISHPAGE
  !define MUI_PAGE_CUSTOMFUNCTION_LEAVE GroundFinishLeave
!macroend

Function GroundFinishLeave
  ; Only the window in front may pass that on (ASFW_ANY), so before it hides.
  System::Call 'user32::AllowSetForegroundWindow(i -1)'
  HideWindow
FunctionEnd

; The welcome and finish pages' sidebar art (bundle.windows.nsis.sidebarImage,
; installer-sidebar.bmp, 164x314). MUI stretches that one bitmap to the page's
; size, so at 125%, 150% or 200% display scale it would come out blocky. MUI's
; .onGUIInit unpacks it to $PLUGINSDIR\modern-wizard.bmp and then calls
; GroundGuiInit, so this swaps in the copy drawn at the window's scale. Only the UI
; runs .onGUIInit, so /S installs skip it. On Windows without GetDpiForWindow
; (before 10 1607) the call yields no number and the 1x art stays.
Function GroundSidebarForScale
  Push $0
  System::Call "user32::GetDpiForWindow(p $HWNDPARENT) i .r0"
  ; 96 dpi is 100%. Halfway points pick the nearest drawn scale.
  IntCmp $0 168 sidebar200 0 sidebar200
  IntCmp $0 132 sidebar150 0 sidebar150
  IntCmp $0 108 sidebar125 0 sidebar125
  Goto done
  sidebar200:
    File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${__FILEDIR__}\installer-sidebar-200.bmp"
    Goto done
  sidebar150:
    File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${__FILEDIR__}\installer-sidebar-150.bmp"
    Goto done
  sidebar125:
    File "/oname=$PLUGINSDIR\modern-wizard.bmp" "${__FILEDIR__}\installer-sidebar-125.bmp"
  done:
  Pop $0
FunctionEnd
