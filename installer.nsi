; MaTube — installateur Windows (NSIS, en français)
Unicode true
!include "MUI2.nsh"
!define APPNAME "MaTube"
!define APPEXE "MaTube.exe"
!define VERSION "1.0.1"
!define UNKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\MaTube"
Name "${APPNAME}"
OutFile "${__FILEDIR__}\dist\MaTube-Setup-${VERSION}.exe"
InstallDir "$LOCALAPPDATA\Programs\MaTube"
InstallDirRegKey HKCU "${UNKEY}" "InstallLocation"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "${APPNAME} ${VERSION}"
VIProductVersion "1.0.1.0"
VIAddVersionKey /LANG=1036 "ProductName" "${APPNAME}"
VIAddVersionKey /LANG=1036 "FileDescription" "Installation de ${APPNAME}"
VIAddVersionKey /LANG=1036 "FileVersion" "${VERSION}"
VIAddVersionKey /LANG=1036 "ProductVersion" "${VERSION}"
VIAddVersionKey /LANG=1036 "LegalCopyright" "© 2026 Marius"
!define MUI_ICON "${__FILEDIR__}\build\icon.ico"
!define MUI_UNICON "${__FILEDIR__}\build\icon.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "Installation de ${APPNAME}"
!define MUI_WELCOMEPAGE_TEXT "Cet assistant va installer ${APPNAME} ${VERSION} sur votre ordinateur.$\r$\n$\r$\nMaTube convertit les vidéos (YouTube, Vimeo, SoundCloud…) en MP3, MP4 et autres formats. 100 % gratuit, sans pub et sans limite.$\r$\n$\r$\nAu premier lancement, MaTube télécharge son moteur de conversion (environ 150 Mo) : une connexion Internet est nécessaire.$\r$\n$\r$\nCliquez sur Suivant pour continuer."
!define MUI_FINISHPAGE_RUN "$INSTDIR\${APPEXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Lancer ${APPNAME}"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "French"

Function CheckWebView2
  ; la fenêtre utilise Microsoft Edge WebView2 (intégré à Windows 11 et Windows 10 à jour)
  ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
  StrCmp $0 "" 0 found
  ReadRegStr $0 HKCU "Software\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
  StrCmp $0 "" 0 found
  ReadRegStr $0 HKLM "SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}" "pv"
  StrCmp $0 "" 0 found
  MessageBox MB_YESNO|MB_ICONINFORMATION "MaTube a besoin de Microsoft Edge WebView2 (gratuit, déjà présent sur Windows 11).$\r$\n$\r$\nIl ne semble pas installé sur cet ordinateur. Ouvrir la page de téléchargement de Microsoft ?" IDNO found
  ExecShell "open" "https://go.microsoft.com/fwlink/p/?LinkId=2124703"
  found:
FunctionEnd

Section "MaTube" SecMain
  Call CheckWebView2
  nsExec::Exec 'taskkill /F /IM "MaTube.exe"'
  Sleep 800
  SetOverwrite on
  SetOutPath "$INSTDIR"
  File "${__FILEDIR__}\dist\app\MaTube.exe"
  File "${__FILEDIR__}\dist\app\resources.neu"
  File "/oname=icon.ico" "${__FILEDIR__}\build\icon.ico"
  WriteUninstaller "$INSTDIR\Désinstaller.exe"
  CreateDirectory "$SMPROGRAMS\${APPNAME}"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "$INSTDIR\${APPEXE}" "" "$INSTDIR\icon.ico"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\Désinstaller ${APPNAME}.lnk" "$INSTDIR\Désinstaller.exe"
  CreateShortcut "$DESKTOP\${APPNAME}.lnk" "$INSTDIR\${APPEXE}" "" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UNKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNKEY}" "Publisher" "Marius"
  WriteRegStr HKCU "${UNKEY}" "DisplayIcon" "$INSTDIR\icon.ico"
  WriteRegStr HKCU "${UNKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNKEY}" "UninstallString" '"$INSTDIR\Désinstaller.exe"'
  WriteRegDWORD HKCU "${UNKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNKEY}" "NoRepair" 1
  WriteRegDWORD HKCU "${UNKEY}" "EstimatedSize" 4000
SectionEnd

Section "Uninstall"
  nsExec::Exec 'taskkill /F /IM "MaTube.exe"'
  Delete "$DESKTOP\${APPNAME}.lnk"
  RMDir /r "$SMPROGRAMS\${APPNAME}"
  RMDir /r "$INSTDIR"
  ; moteur téléchargé (yt-dlp, ffmpeg) — les fichiers convertis restent dans Téléchargements\MaTube
  RMDir /r "$APPDATA\MaTube"
  DeleteRegKey HKCU "${UNKEY}"
SectionEnd
