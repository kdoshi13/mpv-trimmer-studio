@echo off
setlocal
set "MPV_EXE=%~dp0mpv.exe"
if not exist "%MPV_EXE%" (
  echo mpv.exe not found next to this script!
  echo Place register-portable-mpv.bat directly inside your mpv-portable folder beside mpv.exe.
  pause
  exit /b 1
)

echo Registering portable mpv for double-click video playback (current user)...
reg add "HKCU\Software\Classes\mpv.portable\shell\open\command" /ve /d "\"%MPV_EXE%\" -- \"%%1\"" /f >nul

for %%E in (.mp4 .mkv .webm .mov .avi .m4v .flv .wmv .asf .mpg .mpeg .vob .ts .m2ts .mts .ogv .3gp .mxf .rmvb .wtv .dv .gif .webp) do (
  reg add "HKCU\Software\Classes\%%E\OpenWithProgids" /v "mpv.portable" /t REG_NONE /d "" /f >nul
)

echo Done! Right-click any video -> Open with -> Choose another app -> mpv (Always).
pause
