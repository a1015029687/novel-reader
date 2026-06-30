# 小说书架 - PythonAnywhere 部署指南

## 第一步：上传项目文件

### 方法 1：通过 PythonAnywhere 网页上传（推荐）

1. 在 PythonAnywhere 仪表盘，点击 **"Files"** 标签
2. 在 `/home/你的用户名/` 目录下创建文件夹：`novel_project`
3. 逐个上传以下文件/文件夹：
   - `novel_project/` (Django 项目文件夹)
   - `novels/` (应用文件夹)
   - `templates/` (模板文件夹)
   - `media/` (如果有上传的小说)
   - `db.sqlite3` (数据库文件)
   - `manage.py`
   - `requirements.txt`

### 方法 2：通过 Git（如果你会用 Git）

```bash
# 在本地项目目录初始化 Git
git init
git add .
git commit -m "Initial commit"

# 推送到 GitHub，然后在 PythonAnywhere 上 clone
```

---

## 第二步：安装依赖

1. 在 PythonAnywhere 仪表盘，点击 **"Consoles"** 标签
2. 启动一个 **Bash console**
3. 运行以下命令：

```bash
cd ~
pip install --user -r novel_project/requirements.txt
```

---

## 第三步：配置 Web 应用

1. 在 PythonAnywhere 仪表盘，点击 **"Web"** 标签
2. 点击 **"Add a new web app"**
3. 选择 **"Manual configuration"**
4. 选择 **Python 3.10** 或更高版本
5. 在 **"Code"** 部分：
   - **Source code**: `/home/你的用户名/novel_project`
   - **Working directory**: `/home/你的用户名/novel_project`

6. 在 **"WSGI configuration file"** 部分，点击链接编辑文件，替换为：

```python
import os
import sys

# 添加项目路径
path = '/home/你的用户名/novel_project'
if path not in sys.path:
    sys.path.append(path)

os.environ['PRODUCTION'] = '1'
os.environ['PYTHONANYWHERE_USER'] = '你的用户名'

# 导入 WSGI 应用
from novel_project.wsgi import application
```

**注意：把上面的 `你的用户名` 替换成你实际的 PythonAnywhere 用户名！**

7. 在 **"Virtualenv"** 部分：
   - 留空（我们用 `--user` 安装了依赖）

8. 在 **"Environment variables"** 部分，添加：
   - `PRODUCTION` = `1`
   - `PYTHONANYWHERE_USER` = `你的用户名`

9. 点击 **"Save"**

---

## 第四步：收集静态文件

在 Bash console 中运行：

```bash
cd ~/novel_project
python manage.py collectstatic
```

---

## 第五步：数据库迁移

在 Bash console 中运行：

```bash
cd ~/novel_project
python manage.py migrate
```

---

## 第六步：访问你的应用

1. 在 **"Web"** 标签，点击 **"Reload"** 按钮
2. 等待几秒，然后访问：

   **https://你的用户名.pythonanywhere.com**

3. 如果看到小说书架页面，恭喜你部署成功！🎉

---

## 第七步：上传你的小说数据

### 方法 1：通过 PythonAnywhere 网页上传
1. 在 **"Files"** 标签，进入 `media/` 目录
2. 点击 **"Upload a file"** 上传小说文件

### 方法 2：通过 SCP/SFTP（推荐）
使用 FileZilla 或 WinSCP 连接 PythonAnywhere：
- **主机**: `ssh.pythonanywhere.com`
- **用户名**: 你的用户名
- **密码**: 你的密码
- **端口**: 22

---

## 常见问题

### 1. 出现 500 错误
- 检查 **"Web"** 标签的 **"Error log"**
- 通常是 `ALLOWED_HOSTS` 或 `SECRET_KEY` 配置问题

### 2. 静态文件不显示
- 运行 `python manage.py collectstatic`
- 在 **"Web"** 标签配置 **"Static files"** 映射：
  - **URL**: `/static/`
  - **Directory**: `/home/你的用户名/novel_project/staticfiles`

### 3. 数据库锁定
- SQLite 在并发访问时可能锁定
- 可以考虑升级到 MySQL（PythonAnywhere 免费版提供）

---

## 手机访问

部署成功后，在手机浏览器访问：

**https://你的用户名.pythonanywhere.com**

可以将这个网址加到手机桌面，像 App 一样使用！

---

## 下次更新代码

1. 在本地修改代码
2. 重新上传到 PythonAnywhere（覆盖旧文件）
3. 在 **"Web"** 标签点击 **"Reload"**

---

祝部署顺利！📚
