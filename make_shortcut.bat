@echo off
set PYTHONW=%USERPROFILE%\.workbuddy\binaries\python\envs\default\Scripts\pythonw.exe
set TRAY=C:\Users\admin\novel_project\novel_tray.pyw
set DESKTOP=%USERPROFILE%\Desktop

powershell -NoProfile -Command "$ws=New-Object -ComObject WScript.Shell; $s=$ws.CreateShortcut('%DESKTOP%\小说书架.lnk'); $s.TargetPath='%PYTHONW%'; $s.Arguments='\""%TRAY%\"\"'; $s.WorkingDirectory='C:\Users\admin\novel_project'; $s.Description='小说书架'; $s.WindowStyle=7; $s.Save(); Write-Host 'OK'"

echo.
echo 桌面快捷方式已创建！
pause
