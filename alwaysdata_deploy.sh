#!/bin/bash
# Alwaysdata 部署脚本（在 Alwaysdata SSH 终端执行）
set -e

PROJECT_DIR="/home/$USER/novel_project"
VENV_DIR="/home/$USER/novel_project_venv"
REPO_URL="https://github.com/a1015029687/novel-reader.git"

echo "=== 1. Clone/更新代码 ==="
if [ -d "$PROJECT_DIR/.git" ]; then
    cd "$PROJECT_DIR"
    git pull origin main
else
    rm -rf "$PROJECT_DIR"
    git clone "$REPO_URL" "$PROJECT_DIR"
fi

cd "$PROJECT_DIR"

echo "=== 2. 创建虚拟环境 ==="
if [ ! -d "$VENV_DIR" ]; then
    python -m venv "$VENV_DIR"
fi
source "$VENV_DIR/bin/activate"

echo "=== 3. 安装依赖 ==="
pip install --upgrade pip
pip install -r requirements.txt

echo "=== 4. 设置环境变量（如果还没设置） ==="
export DJANGO_SECRET_KEY="${DJANGO_SECRET_KEY:-django-insecure-alwaysdata-default-key}"
export PRODUCTION="true"

echo "=== 5. 数据库迁移 ==="
python manage.py migrate --noinput

echo "=== 6. 收集静态文件 ==="
python manage.py collectstatic --noinput

echo "=== 7. 导入内置书源 ==="
python -c "
import django, json
import os
os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'novel_project.settings')
django.setup()
from novels.models import BookSource
if BookSource.objects.count() < 10:
    with open('builtin_book_source.json', 'r', encoding='utf-8') as f:
        sources = json.load(f)
    for s in sources:
        BookSource.objects.get_or_create(
            url=s.get('bookSourceUrl', ''),
            defaults={
                'name': s.get('bookSourceName', 'Unknown'),
                'group': s.get('bookSourceGroup', 'default'),
                'source_type': s.get('bookSourceType', 0),
                'enabled': s.get('enabled', True),
                'search_url': s.get('searchUrl', ''),
                'rule_search': s.get('ruleSearch', {}),
                'rule_book_info': s.get('ruleBookInfo', {}),
                'rule_toc': s.get('ruleToc', {}),
                'rule_content': s.get('ruleContent', {}),
                'header': s.get('header', ''),
                'comment': s.get('bookSourceComment', ''),
            }
        )
    print(f'Imported {BookSource.objects.count()} sources')
else:
    print(f'Sources already exist: {BookSource.objects.count()}')
"

echo "=== 8. 创建管理员账户（如果需要） ==="
if ! python -c "import django; os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'novel_project.settings'); django.setup(); from django.contrib.auth import get_user_model; User=get_user_model(); exit(0 if User.objects.filter(is_superuser=True).exists() else 1)" 2>/dev/null; then
    echo "请创建管理员账户："
    python manage.py createsuperuser
else
    echo "管理员账户已存在"
fi

echo "=== 部署完成 ==="
echo "WSGI 路径: $PROJECT_DIR/novel_project/wsgi.py"
