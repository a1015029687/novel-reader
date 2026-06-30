@echo off
chcp 65001 > nul
echo ===================================================
echo 小说书架 - 打包部署文件
echo ===================================================
echo.

set OUTPUT_FILE=novel_project_deploy.zip
set PROJECT_DIR=%~dp0

echo 正在打包项目文件...
echo.

:: 创建临时目录
if exist deploy_temp rmdir /s /q deploy_temp
mkdir deploy_temp\novel_project

:: 复制必要文件
xcopy /E /I /Y "%PROJECT_DIR%novel_project" "deploy_temp\novel_project\novel_project"
xcopy /E /I /Y "%PROJECT_DIR%novels" "deploy_temp\novel_project\novels"
xcopy /E /I /Y "%PROJECT_DIR%templates" "deploy_temp\novel_project\templates"
xcopy /E /I /Y "%PROJECT_DIR%media" "deploy_temp\novel_project\media"
copy /Y "%PROJECT_DIR%manage.py" "deploy_temp\novel_project\"
copy /Y "%PROJECT_DIR%requirements.txt" "deploy_temp\novel_project\"
copy /Y "%PROJECT_DIR%db.sqlite3" "deploy_temp\novel_project\"
copy /Y "%PROJECT_DIR%PYTHONANYWHERE_DEPLOY.md" "deploy_temp\novel_project\"
copy /Y "%PROJECT_DIR%deploy_to_pythonanywhere.py" "deploy_temp\novel_project\"

:: 打包成 ZIP
cd deploy_temp
powershell -Command "Compress-Archive -Path 'novel_project' -DestinationPath '..\%OUTPUT_FILE%' -Force"
cd ..

:: 清理临时目录
rmdir /s /q deploy_temp

echo.
echo ===================================================
echo 打包完成！
echo 文件: %OUTPUT_FILE%
echo.
echo 下一步:
echo 1. 登录 PythonAnywhere.com
echo 2. 进入 "Files" 标签页
echo 3. 上传 %OUTPUT_FILE%
echo 4. 解压文件
echo 5. 按照 PYTHONANYWHERE_DEPLOY.md 的说明配置
echo ===================================================
echo.

pause
