from django.apps import AppConfig
import os
import json
import logging

logger = logging.getLogger(__name__)


class NovelsConfig(AppConfig):
    name = 'novels'

    def ready(self):
        """服务器启动时，注册一个信号：在第一次请求处理前导入内置书源"""
        # ready() 执行时机太早（ORM 未就绪），改用 request_started 信号
        from django.core.signals import request_started
        request_started.connect(_import_builtin_on_first_request)


_builtin_imported = False


def _import_builtin_on_first_request(sender, **kwargs):
    """在第一次 HTTP 请求时导入内置书源（只执行一次）"""
    global _builtin_imported
    if _builtin_imported:
        return
    _builtin_imported = True  # 先置 True，防止并发重入

    try:
        from novels.models import BookSource

        builtin_path = os.path.join(
            os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
            'builtin_book_source.json'
        )
        if not os.path.exists(builtin_path):
            return

        with open(builtin_path, 'r', encoding='utf-8') as f:
            data = json.load(f)

        count = 0
        for item in data:
            if not isinstance(item, dict):
                continue
            source_url = item.get('bookSourceUrl', '')
            source_name = item.get('bookSourceName', '')
            if not source_url:
                continue
            config_json = json.dumps(item, ensure_ascii=False)
            _, created = BookSource.objects.update_or_create(
                url=source_url,
                defaults={
                    'name': source_name or source_url,
                    'source_type': item.get('bookSourceType', 0),
                    'group': item.get('bookSourceGroup', ''),
                    'config': config_json,
                    'enabled': item.get('enabled', True),
                }
            )
            if created:
                count += 1
                logger.info(f'自动导入书源: {source_name}')

        if count > 0:
            logger.info(f'内置书源导入完成，新增 {count} 个')

    except Exception as e:
        logger.warning(f'内置书源导入失败（可忽略）: {e}')
        _builtin_imported = False  # 失败则允许下次重试
