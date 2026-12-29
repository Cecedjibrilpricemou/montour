; Compléments à l'installateur NSIS de la borne (installation pour toute la machine).
!macro customInstall
  ; Dossier de configuration commun ($APPDATA = C:\ProgramData en installation pour toute la machine) à tous les comptes Windows, modifiable par le compte de la borne.
  CreateDirectory "$APPDATA\QMS\borne"
  nsExec::Exec 'icacls "$APPDATA\QMS\borne" /grant *S-1-5-32-545:(OI)(CI)M /T'
  ; Démarrage automatique à l'ouverture de toute session Windows.
  WriteRegStr HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "QMS Borne" '"$INSTDIR\QMS Borne.exe"'
  ; Raccourci de maintenance : rouvrir la fenêtre de configuration.
  CreateShortCut "$SMPROGRAMS\QMS\Configurer la borne.lnk" "$INSTDIR\QMS Borne.exe" "--configurer"
!macroend

!macro customUnInstall
  DeleteRegValue HKLM "Software\Microsoft\Windows\CurrentVersion\Run" "QMS Borne"
  Delete "$SMPROGRAMS\QMS\Configurer la borne.lnk"
  ; La configuration (C:\ProgramData\QMS\borne) est conservée pour une réinstallation.
!macroend
