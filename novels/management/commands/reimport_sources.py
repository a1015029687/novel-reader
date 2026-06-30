"""
管理命令：重新从 builtin_book_source.json 导入书源到数据库
用法: python manage.py reimport_sources
"""
import json
import os
from django.core.management.base import BaseCommand
from novels.models import BookSource


class Command(BaseCommand):
    help = '从 builtin_book_source.json 重新导入所有书源'

    def handle(self, *args, **options):
        builtin_path = os.path.join(
            os.path.dirname(os.path.dirname(os.path.dirname(
                os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))),
            'builtin_book_source.json'
        )

        if not os.path.exists(builtin_path):
            self.stdout.write(self.style.ERROR(f'文件不存在: {builtin_path}'))
            return

        with open(builtin_path, 'r', encoding='utf-8') as f:
            data = json.load(f)

        self.stdout.write(f'共 {len(data)} 个书源待导入')

        created = 0
        updated = 0
        for item in data:
            if not isinstance(item, dict):
                continue
            source_url = item.get('bookSourceUrl', '')
            source_name = item.get('bookSourceName', '')
            if not source_url:
                continue

            config_json = json.dumps(item, ensure_ascii=False)
            obj, is_new = BookSource.objects.update_or_create(
                url=source_url,
                defaults={
                    'name': source_name or source_url,
                    'source_type': item.get('bookSourceType', 0),
                    'group': item.get('bookSourceGroup', ''),
                    'config': config_json,
                    'enabled': item.get('enabled', True),
                }
            )
            if is_new:
                created += 1
            else:
                updated += 1

        self.stdout.write(self.style.SUCCESS(
            f'导入完成: 新增 {created}, 更新 {updated}'
        ))
