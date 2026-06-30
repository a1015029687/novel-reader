@echo off
chcp 65001 >nul
echo ====================================
echo   小说阅读器 Electron 安装向导
echo ====================================
echo.

REM 检查 Node.js
node --version >nul 2>&1
if %errorlevel% neq 0 (
    echo [错误] 未检测到 Node.js，请先安装 Node.js (https://nodejs.org)
    pause
    exit /b 1
)
echo [OK] Node.js 已检测: 
node --version

REM 检查 Python
python --version >nul 2>&1
if %errorlevel% neq 0 (
    echo [错误] 未检测到 Python
    pause
    exit /b 1
)
echo [OK] Python 已检测:
python --version

echo.
echo [1/4] 生成应用图标...
if not exist assets mkdir assets
python create_icon.py

echo.
echo [2/4] 安装 npm 依赖...
call npm install

echo.
echo [3/4] 测试启动（按 Ctrl+C 退出测试）...
echo 提示：按 Alt+` 是老板键（隐藏/显示）
echo 提示：按 Alt+D 切换伪装 Excel 模式
echo.
echo 按任意键开始测试，或直接关闭此窗口跳过...
pause

call npm start

echo.
echo [4/4] 完成！
echo 下次启动请直接运行: npm start
echo 打包成 .exe 请运行: npm run build
pause
