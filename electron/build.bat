@echo off
chcp 65001 >nul
echo.
echo [打包] 开始构建 Windows 安装包...
echo.

python create_icon.py

call npm install

echo.
echo 选择打包类型:
echo   1 = 安装包 (.exe installer)
echo   2 = 便携版 (直接运行，无需安装)
echo   3 = 两种都打包
echo.
set /p choice=请输入选择 (1/2/3): 

if "%choice%"=="1" (
    call npm run build
) else if "%choice%"=="2" (
    call npm run build-portable
) else (
    call npm run build
    call npm run build-portable
)

echo.
echo [完成] 打包文件在 dist\ 目录中
explorer dist
pause
