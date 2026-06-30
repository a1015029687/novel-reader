# 部署到 Alwaysdata（无需信用卡，免费终身）

> 注意：Render 现在新注册需要信用卡验证身份，所以改用 Alwaysdata。
> Alwaysdata 免费版：**不要信用卡、终身免费、允许出站 HTTP**（可直接访问小说网站），适合本项目。

---

## 一、注册 Alwaysdata（1 分钟）

1. 打开 https://www.alwaysdata.com/en/register/?p=2012
2. 填写邮箱、用户名、密码注册
3. 去邮箱点击验证链接
4. 登录控制台：https://admin.alwaysdata.com/

---

## 二、一键创建 Django 环境

1. 登录后，进入控制台
2. 打开 **Web > Sites**（左侧菜单）
3. 点击 **Add a site** 或 **+**
4. 填写：
   - **Type**：`Python WSGI`
   - **Domain**：使用默认的 `你的用户名.alwaysdata.net` 或自定义子域名
   - **Application path**：`/home/你的用户名/novel_project/novel_project/wsgi.py`
   - **Working directory**：`/home/你的用户名/novel_project`
   - **Python version**：`3.13`
   - **Virtualenv directory**：`/home/你的用户名/novel_project_venv`
   - **Environment variables**：
     - `DJANGO_SECRET_KEY` = 任意 50 位随机字符串
     - `PRODUCTION` = `true`
5. 保存

---

## 三、上传并部署代码（SSH 终端）

### 1. 开启 SSH 并连接

1. 控制台左侧 **Remote access > SSH**
2. 开启 SSH 访问
3. 用终端连接（Windows 可用 PowerShell 或 Git Bash）：

```bash
ssh 你的用户名@ssh-你的用户名.alwaysdata.net
```

### 2. 在 SSH 里执行部署脚本

```bash
curl -fsSL https://raw.githubusercontent.com/a1015029687/novel-reader/main/alwaysdata_deploy.sh -o /tmp/deploy.sh
bash /tmp/deploy.sh
```

脚本会自动：克隆代码、创建虚拟环境、安装依赖、迁移数据库、收集静态文件、导入 150 个书源、创建管理员账户。

### 3. 创建管理员账户

如果脚本提示，输入用户名、邮箱、密码。

---

## 四、访问你的小说书架

打开你的 Alwaysdata 域名：

```
https://你的用户名.alwaysdata.net/
```

后台管理：

```
https://你的用户名.alwaysdata.net/admin/
```

---

## 五、如果后续要更新代码

```bash
ssh 你的用户名@ssh-你的用户名.alwaysdata.net
cd /home/你的用户名/novel_project
git pull origin main
source /home/你的用户名/novel_project_venv/bin/activate
python manage.py migrate
python manage.py collectstatic --noinput
```

然后到控制台 **Web > Sites** 里点击对应站点的 **Restart**。

---

## 六、常见问题

### 1. 网站报错 500

查看日志：控制台 **Logs**，或 SSH 里看：

```bash
tail -f /home/你的用户名/admin/logs/uwsgi/站点ID.log
```

### 2. 搜索没结果

Alwaysdata 免费版允许出站 HTTP，但小说网站可能不稳定。如果某个书源失败，换其他书源试试。

### 3. 内存不足（256MB 免费限制）

如果提示内存不足，建议：
- 删除一些不用的书源
- 或者升级 Plus 套餐（5€/月起）

### 4. 静态文件 404

确保 `Web > Sites` 里设置的工作目录是 `/home/你的用户名/novel_project`，且已经运行过 `collectstatic`。

---

## 七、本地方案（最稳定）

如果云平台折腾太麻烦，最稳定的方案仍然是：

```bash
双击桌面上的 小说书架（外网访问）.bat
```

电脑保持开机，手机访问它生成的 cpolar 公网链接即可。完全免费，无需任何注册。
