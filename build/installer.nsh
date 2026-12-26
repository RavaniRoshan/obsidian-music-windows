; Custom NSIS uninstall prompts for Obsidian Music for Windows (electron-builder `nsis.include`).
;
; Keeps all user data by default and lets the user choose to remove:
;   - app data: settings, library database, sign-in sessions, artwork/covers caches, temp files, logs
;     (%APPDATA%\Obsidian Music)
;   - downloaded music (%USERPROFILE%\Music\Obsidian)
;
; Skipped during auto-update (the updater runs the old uninstaller with "--updated") and in silent mode.

!macro customUnInstall
  Var /GLOBAL obsidianUninstallParams
  Var /GLOBAL obsidianUninstallOption
  ${GetParameters} $obsidianUninstallParams
  ${GetOptions} $obsidianUninstallParams "--updated" $obsidianUninstallOption
  ${If} ${Errors}
    ${IfNot} ${Silent}
      MessageBox MB_YESNO|MB_ICONQUESTION "Remove Obsidian Music app data?$\r$\n$\r$\nThis deletes your settings, library database, sign-in sessions, artwork and covers caches, temporary files and logs in:$\r$\n$APPDATA\Obsidian Music$\r$\n$\r$\nChoose No to keep your library and settings for next time." /SD IDNO IDNO obsidianSkipAppData
      RMDir /r "$APPDATA\Obsidian Music"
      RMDir /r "$LOCALAPPDATA\obsidian-music-updater"
      obsidianSkipAppData:

      MessageBox MB_YESNO|MB_ICONQUESTION "Also delete downloaded music?$\r$\n$\r$\nThis deletes all files in:$\r$\n$PROFILE\Music\Obsidian" /SD IDNO IDNO obsidianSkipDownloads
      RMDir /r "$PROFILE\Music\Obsidian"
      obsidianSkipDownloads:
    ${EndIf}
  ${EndIf}
!macroend
