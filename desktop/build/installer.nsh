; Crochets de l'installeur NSIS d'electron-builder (nsis.include).
;
; Passage depuis la 0.0.7 (Tauri)
; -------------------------------
; La 0.0.7 s'installait dans %LOCALAPPDATA%\Interactive Music Player, le dossier
; que la 0.1.0 réserve aux données lourdes. Ses fichiers de programme sont
; retirés ici, un par un, sans jamais appeler son désinstalleur : celui-ci
; proposait d'effacer %LOCALAPPDATA%\com.wolfgangproxa.interactive-music-player,
; où vivent encore le .env et les playlists que la 0.1.0 reprend à son premier
; lancement (desktop/src/main/migration.ts).
;
; Rien n'est fait si l'entrée de désinstallation de la 0.0.7 n'existe pas :
; les mises à jour suivantes passent sans y toucher.

!define IMP_TAURI_UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\Interactive Music Player"
!define IMP_TAURI_DIR "$LOCALAPPDATA\Interactive Music Player"

!macro customInit
  ReadRegStr $0 HKCU "${IMP_TAURI_UNINSTKEY}" "UninstallString"
  StrCmp $0 "" impTauriDone

  ; L'application Tauri et le bot qu'elle a lancé (son Node vit dans le
  ; dossier de la 0.0.7). Seuls les processus de ces deux dossiers sont visés :
  ; une 0.1.0 déjà lancée est arrêtée par electron-builder, qui le demande.
  nsExec::Exec `powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -Command "Get-Process | Where-Object { $$_.Path -and ($$_.Path -like '${IMP_TAURI_DIR}\*' -or $$_.Path -like '$LOCALAPPDATA\com.wolfgangproxa.interactive-music-player\*') } | Stop-Process -Force"`
  Pop $1
  Sleep 1000

  ; Les seuls fichiers de programme de la 0.0.7.
  Delete "${IMP_TAURI_DIR}\Interactive Music Player.exe"
  Delete "${IMP_TAURI_DIR}\uninstall.exe"
  RMDir /r "${IMP_TAURI_DIR}\payload"
  ; Retiré seulement s'il est vide : il ne l'est plus si des données lourdes y
  ; sont déjà.
  RMDir "${IMP_TAURI_DIR}"

  DeleteRegKey HKCU "${IMP_TAURI_UNINSTKEY}"
  DeleteRegKey HKCU "Software\wolfgangproxa\Interactive Music Player"
  DeleteRegKey /ifempty HKCU "Software\wolfgangproxa"

  ; Le démarrage avec la session (valeur Run « Interactive Music Player »)
  ; reste : l'application le reprend à son premier lancement et le fait viser
  ; le nouveau programme (desktop/src/main/autostart.ts).

  impTauriDone:
!macroend

; Windows garde en cache l'icône des raccourcis sous leur chemin : ceux de la
; 0.0.7 ont le même nom que les nouveaux. L'Explorateur relit les icônes ; un
; échec n'interrompt rien.
!macro customInstall
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
  nsExec::Exec '"$SYSDIR\ie4uinit.exe" -show'
  Pop $0
!macroend
