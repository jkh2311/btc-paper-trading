Unicode true
RequestExecutionLevel user
ManifestDPIAware true
Name "한이네프로그램"
OutFile "Hanine-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Hanine"
Icon "hanine.ico"
UninstallIcon "hanine.ico"
ShowInstDetails nevershow
!include "LogicLib.nsh"
!include "MUI2.nsh"
!define APP_KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\HanineDesktop"
Var Browser
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "Korean"

!macro TryBrowser EXE DIRECTORY
  ${If} $Browser == ""
    ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE}" ""
    ${If} ${FileExists} "$0"
      StrCpy $Browser "$0"
    ${Else}
      ReadRegStr $0 HKLM "Software\Microsoft\Windows\CurrentVersion\App Paths\${EXE}" ""
      ${If} ${FileExists} "$0"
        StrCpy $Browser "$0"
      ${ElseIf} ${FileExists} "$PROGRAMFILES32\${DIRECTORY}\${EXE}"
        StrCpy $Browser "$PROGRAMFILES32\${DIRECTORY}\${EXE}"
      ${ElseIf} ${FileExists} "$PROGRAMFILES64\${DIRECTORY}\${EXE}"
        StrCpy $Browser "$PROGRAMFILES64\${DIRECTORY}\${EXE}"
      ${ElseIf} ${FileExists} "$LOCALAPPDATA\${DIRECTORY}\${EXE}"
        StrCpy $Browser "$LOCALAPPDATA\${DIRECTORY}\${EXE}"
      ${EndIf}
    ${EndIf}
  ${EndIf}
!macroend

Section
  SetShellVarContext current
  StrCpy $Browser ""
  !insertmacro TryBrowser "msedge.exe" "Microsoft\Edge\Application"
  !insertmacro TryBrowser "chrome.exe" "Google\Chrome\Application"
  ${If} $Browser == ""
    MessageBox MB_ICONSTOP "Microsoft Edge 또는 Google Chrome을 설치한 후 다시 실행해 주세요."
    SetErrorLevel 1
    Abort
  ${EndIf}
  SetOutPath "$INSTDIR"
  ClearErrors
  File "hanine.ico"
  File "Hanine.exe"
  WriteRegStr HKCU "${APP_KEY}" "BrowserPath" "$Browser"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$DESKTOP\한이네프로그램.lnk" "$INSTDIR\Hanine.exe" "" "$INSTDIR\hanine.ico"
  CreateShortcut "$SMPROGRAMS\한이네프로그램.lnk" "$INSTDIR\Hanine.exe" "" "$INSTDIR\hanine.ico"
  WriteRegStr HKCU "${APP_KEY}" "DisplayName" "한이네프로그램"
  WriteRegStr HKCU "${APP_KEY}" "DisplayIcon" "$INSTDIR\hanine.ico"
  WriteRegStr HKCU "${APP_KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  IfErrors 0 success
    MessageBox MB_ICONSTOP "설치를 완료하지 못했습니다. 설치 파일을 다시 실행해 주세요."
    SetErrorLevel 1
    Abort
  success:
SectionEnd

Section "Uninstall"
  SetShellVarContext current
  Delete "$DESKTOP\한이네프로그램.lnk"
  Delete "$SMPROGRAMS\한이네프로그램.lnk"
  Delete "$INSTDIR\Hanine.exe"
  Delete "$INSTDIR\hanine.ico"
  Delete "$INSTDIR\Uninstall.exe"
  DeleteRegKey HKCU "${APP_KEY}"
  RMDir "$INSTDIR"
SectionEnd
