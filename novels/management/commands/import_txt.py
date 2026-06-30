import re
import os
from django.core.management.base import BaseCommand
from novels.models import Novel, Chapter
from novels.views import parse_txt_to_chapters, read_txt_file, detect_chapter_pattern, CHAPTER_PATTERNS


class Command(BaseCommand):
    help = '从TXT文件批量导入小说章节（增强版，支持自动检测章节格式）'

    def add_arguments(self, parser):
        parser.add_argument('txt_file', type=str, help='TXT文件路径')
        parser.add_argument('--novel-id', type=int, help='已有小说ID（追加导入）')
        parser.add_argument('--title', type=str, help='小说标题（不填则取文件名）')
        parser.add_argument('--author', type=str, default='', help='作者')
        parser.add_argument('--pattern', type=str, default='auto',
                            help='章节识别模式: auto/' + '/'.join(CHAPTER_PATTERNS.keys()))
        parser.add_argument('--dry-run', action='store_true', help='仅预览，不写入数据库')

    def handle(self, *args, **options):
        txt_file = options['txt_file']
        novel_id = options.get('novel_id')
        novel_title = options.get('title', '').strip()
        novel_author = options.get('author', '').strip()
        pattern_key = options.get('pattern', 'auto')
        dry_run = options.get('dry_run', False)

        # 检查文件是否存在
        if not os.path.exists(txt_file):
            self.stderr.write(self.style.ERROR(f'找不到文件: {txt_file}'))
            return

        # 读取文件
        content, encoding = read_txt_file(txt_file)
        if content is None:
            self.stderr.write(self.style.ERROR('无法解码文件，请确保文件是有效的文本格式'))
            return

        self.stdout.write(f'文件编码: {encoding}')
        self.stdout.write(f'文件大小: {len(content)} 字符')

        # 自动检测章节格式
        detected_key, detected_count = detect_chapter_pattern(content)
        if pattern_key == 'auto':
            pattern_key = detected_key
            self.stdout.write(f'自动检测到章节格式: {CHAPTER_PATTERNS.get(pattern_key, {}).get("name", pattern_key)}')
        else:
            self.stdout.write(f'使用指定格式: {pattern_key}')

        # 解析章节
        chapters = parse_txt_to_chapters(content, pattern_key)

        if not chapters:
            self.stderr.write(self.style.ERROR('未识别到任何章节'))
            return

        self.stdout.write(f'识别到 {len(chapters)} 个章节')

        # 预览前5章
        for i, (title, text) in enumerate(chapters[:5], 1):
            preview = text[:50].replace('\n', ' ') + '...' if len(text) > 50 else text.replace('\n', ' ')
            self.stdout.write(f'  {i}. {title}')
            self.stdout.write(f'     {preview}')

        if len(chapters) > 5:
            self.stdout.write(f'  ... 还有 {len(chapters) - 5} 章')

        if dry_run:
            self.stdout.write(self.style.WARNING('（预览模式，未写入数据库）'))
            return

        # 获取或创建小说
        if novel_id:
            try:
                novel = Novel.objects.get(id=novel_id)
                self.stdout.write(f'追加到小说: {novel.title}')
                max_order = Chapter.objects.filter(novel=novel).aggregate(
                    max_order=__import__('django.db').db.models.Max('order')
                )['max_order'] or 0
            except Novel.DoesNotExist:
                self.stderr.write(self.style.ERROR(f'找不到ID为 {novel_id} 的小说'))
                return
        else:
            if not novel_title:
                novel_title = os.path.splitext(os.path.basename(txt_file))[0]
            novel = Novel.objects.create(
                title=novel_title,
                author=novel_author or None,
            )
            max_order = 0
            self.stdout.write(f'创建小说: {novel_title}')

        # 创建章节
        count = 0
        for i, (title, text) in enumerate(chapters, 1):
            Chapter.objects.create(
                novel=novel,
                title=title,
                content=text,
                order=max_order + i,
            )
            count += 1

        self.stdout.write(self.style.SUCCESS(f'\n导入完成！共导入 {count} 个章节到《{novel.title}》'))
