import re
import os
import json
import logging
from django.shortcuts import render, redirect, get_object_or_404
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_exempt
from django.views.decorators.http import require_POST
from django.core.files.storage import default_storage
from django.conf import settings
from django.db import models as db_models
from .models import Novel, Chapter, BookSource
from .book_source_engine import BookSourceEngine, fetch_page

logger = logging.getLogger(__name__)


# ── TXT 章节解析引擎 ──────────────────────────────────────────────

# 支持多种章节标题格式
CHAPTER_PATTERNS = {
    'chapter_cn': {
        'name': '中文章节（第X章）',
        'regex': r'(第[一二三四五六七八九十百千万零\d]+章[^\n]*)',
        'example': '第一章 大漠孤烟',
    },
    'chapter_num': {
        'name': '数字章节（第1章 / 第1节）',
        'regex': r'(第\s*\d+\s*[章节回卷集部篇][^\n]*)',
        'example': '第1章 初入江湖',
    },
    'chapter_only': {
        'name': '仅章节号（Chapter 1）',
        'regex': r'([Cc]hapter\s+\d+[^\n]*)',
        'example': 'Chapter 1 The Beginning',
    },
    'section_num': {
        'name': '序号段落（一、/ 1. / 1、）',
        'regex': r'(([一二三四五六七八九十百]+、|\d+[、.．])\s*[^\n]{2,30})',
        'example': '一、风起云涌',
    },
    'volume_chapter': {
        'name': '卷+章（第X卷 第X章）',
        'regex': r'(第[一二三四五六七八九十百千万零\d]+卷\s*第[一二三四五六七八九十百千万零\d]+章[^\n]*)',
        'example': '第一卷 第一章 缘起',
    },
}


def detect_chapter_pattern(text, sample_size=20000):
    """自动检测最匹配的章节分割模式"""
    sample = text[:sample_size]
    best_key = None
    best_count = 0

    # 优先匹配更具体的模式（卷+章 > 中文章节 > 数字章节）
    priority = ['volume_chapter', 'chapter_cn', 'chapter_num', 'chapter_only', 'section_num']

    for key in priority:
        pattern = CHAPTER_PATTERNS[key]['regex']
        matches = re.findall(pattern, sample)
        if len(matches) > best_count:
            best_count = len(matches)
            best_key = key

    return best_key, best_count


def parse_txt_to_chapters(text, pattern_key=None):
    """将 TXT 文本解析为章节列表

    返回: [(title, content), ...]
    """
    if not text.strip():
        return []

    # 自动检测模式
    if not pattern_key or pattern_key not in CHAPTER_PATTERNS:
        pattern_key, _ = detect_chapter_pattern(text)

    if not pattern_key:
        # 无法识别章节格式，按 500 行一组分割
        return _split_by_lines(text)

    pattern = CHAPTER_PATTERNS[pattern_key]['regex']
    parts = re.split(pattern, text)

    # 跳过开头非章节内容（可能是简介/序言）
    preamble = ''
    if parts and not re.match(pattern, parts[0]):
        preamble = parts[0].strip()
        parts = parts[1:]

    # 确保成对处理 [标题, 内容, 标题, 内容, ...]
    if len(parts) % 2 != 0:
        parts.append('')

    chapters = []
    for i in range(0, len(parts), 2):
        title = parts[i].strip()
        content = parts[i + 1].strip()
        if title:
            chapters.append((title, content))

    # 如果有前言且没有识别到章节，将前言作为一章
    if not chapters and preamble:
        chapters.append(('序', preamble))

    # 如果没有任何章节被识别，按行数分割
    if not chapters:
        chapters = _split_by_lines(text)

    return chapters


def _split_by_lines(text, lines_per_chapter=500):
    """按固定行数将文本分割为章节"""
    lines = text.split('\n')
    chapters = []
    total = len(lines)

    for start in range(0, total, lines_per_chapter):
        end = min(start + lines_per_chapter, total)
        chunk = '\n'.join(lines[start:end]).strip()
        if chunk:
            idx = start // lines_per_chapter + 1
            title = f'第{idx}部分'
            chapters.append((title, chunk))

    return chapters


def get_encoding_variants():
    """返回常见编码列表，用于尝试解码 TXT 文件"""
    return ['utf-8', 'utf-8-sig', 'gbk', 'gb18030', 'gb2312', 'big5', 'latin-1']


def read_txt_file(file_path):
    """尝试多种编码读取 TXT 文件"""
    for encoding in get_encoding_variants():
        try:
            with open(file_path, 'r', encoding=encoding) as f:
                content = f.read()
            # 验证内容不是乱码（简单检查：大部分字符应该是可打印的）
            if content and len(content) > 0:
                return content, encoding
        except (UnicodeDecodeError, UnicodeError):
            continue
    return None, None


# ── 视图函数 ──────────────────────────────────────────────────────

def import_txt_page(request):
    """TXT 导入页面"""
    if request.method == 'POST':
        action = request.POST.get('action', 'preview')

        # ── 确认导入：从 session 读取之前解析好的章节 ──────────────
        if action == 'confirm':
            novel_title  = request.POST.get('title', '').strip()
            novel_author = request.POST.get('author', '').strip()
            novel_desc   = request.POST.get('description', '').strip()

            chapters_data = request.session.get('import_chapters')
            if not chapters_data:
                return render(request, 'novels/import_txt.html', {
                    'error': '会话已过期，请重新上传文件',
                    'patterns': CHAPTER_PATTERNS,
                })

            if not novel_title:
                novel_title = request.session.get('import_title', '未命名')

            novel = Novel.objects.create(
                title=novel_title,
                author=novel_author or '',
                description=novel_desc or '',
            )
            for idx, (ch_title, ch_content) in enumerate(chapters_data, 1):
                Chapter.objects.create(
                    novel=novel,
                    title=ch_title,
                    content=ch_content,
                    order=idx,
                )
            # 清理 session
            for key in ('import_chapters', 'import_title'):
                request.session.pop(key, None)

            # related_name='chapters'，所以用 novel.chapters，不是 chapter_set
            chapter_count = novel.chapters.count()
            return render(request, 'novels/import_txt.html', {
                'success': True,
                'novel': novel,
                'chapter_count': chapter_count,
                'patterns': CHAPTER_PATTERNS,
            })

        # ── 预览：接收文件、解析、存入 session ─────────────────────
        txt_file    = request.FILES.get('txt_file')
        pattern_key = request.POST.get('pattern', 'auto')
        novel_title = request.POST.get('title', '').strip()
        novel_author = request.POST.get('author', '').strip()
        novel_desc  = request.POST.get('description', '').strip()

        if not txt_file:
            return render(request, 'novels/import_txt.html', {
                'error': '请选择一个 TXT 文件',
                'patterns': CHAPTER_PATTERNS,
            })

        if not txt_file.name.lower().endswith('.txt'):
            return render(request, 'novels/import_txt.html', {
                'error': '仅支持 .txt 文件',
                'patterns': CHAPTER_PATTERNS,
            })

        if txt_file.size > 50 * 1024 * 1024:
            return render(request, 'novels/import_txt.html', {
                'error': '文件过大，最大支持 50MB',
                'patterns': CHAPTER_PATTERNS,
            })

        # 读取文件内容（不落盘，直接从内存读）
        raw_bytes = txt_file.read()
        content = None
        encoding = None
        for enc in get_encoding_variants():
            try:
                content = raw_bytes.decode(enc)
                encoding = enc
                break
            except (UnicodeDecodeError, UnicodeError):
                continue

        if content is None:
            return render(request, 'novels/import_txt.html', {
                'error': '无法解码文件，请确保文件是有效的文本格式',
                'patterns': CHAPTER_PATTERNS,
            })

        if not novel_title:
            novel_title = os.path.splitext(txt_file.name)[0]

        if pattern_key == 'auto':
            pattern_key, _ = detect_chapter_pattern(content)

        chapters = parse_txt_to_chapters(content, pattern_key)

        # 把章节列表存入 session（list of [title, content]）
        request.session['import_chapters'] = [[t, c] for t, c in chapters]
        request.session['import_title'] = novel_title
        request.session.modified = True

        preview_chapters = chapters[:10]

        return render(request, 'novels/import_txt.html', {
            'preview': True,
            'novel_title': novel_title,
            'novel_author': novel_author,
            'novel_desc': novel_desc,
            'preview_chapters': preview_chapters,
            'total_chapters': len(chapters),
            'detected_pattern': pattern_key,
            'detected_pattern_name': CHAPTER_PATTERNS.get(pattern_key, {}).get('name', pattern_key),
            'file_name': txt_file.name,
            'file_size': txt_file.size,
            'encoding': encoding,
            'patterns': CHAPTER_PATTERNS,
        })

    # GET：清空旧 session，显示上传表单
    for key in ('import_chapters', 'import_title'):
        request.session.pop(key, None)
    return render(request, 'novels/import_txt.html', {
        'patterns': CHAPTER_PATTERNS,
    })


def import_txt_to_existing(request, novel_id):
    """向已有小说追加导入 TXT 章节"""
    novel = get_object_or_404(Novel, id=novel_id)
    session_key = f'import_chapters_{novel_id}'

    if request.method == 'POST':
        action = request.POST.get('action', 'preview')

        # ── 确认：从 session 读取章节并追加 ────────────────────────
        if action == 'confirm':
            chapters_data = request.session.get(session_key)
            if not chapters_data:
                return render(request, 'novels/import_txt.html', {
                    'error': '会话已过期，请重新上传文件',
                    'patterns': CHAPTER_PATTERNS,
                    'existing_novel': novel,
                })

            max_order = Chapter.objects.filter(novel=novel).aggregate(
                max_order=db_models.Max('order')
            )['max_order'] or 0

            for idx, (ch_title, ch_content) in enumerate(chapters_data, 1):
                Chapter.objects.create(
                    novel=novel,
                    title=ch_title,
                    content=ch_content,
                    order=max_order + idx,
                )

            request.session.pop(session_key, None)

            return render(request, 'novels/import_txt.html', {
                'success': True,
                'novel': novel,
                'chapter_count': len(chapters_data),
                'is_append': True,
                'patterns': CHAPTER_PATTERNS,
            })

        # ── 预览：读取文件、解析、存入 session ──────────────────────
        txt_file    = request.FILES.get('txt_file')
        pattern_key = request.POST.get('pattern', 'auto')

        if not txt_file:
            return render(request, 'novels/import_txt.html', {
                'error': '请选择一个 TXT 文件',
                'patterns': CHAPTER_PATTERNS,
                'existing_novel': novel,
            })

        if not txt_file.name.lower().endswith('.txt'):
            return render(request, 'novels/import_txt.html', {
                'error': '仅支持 .txt 文件',
                'patterns': CHAPTER_PATTERNS,
                'existing_novel': novel,
            })

        raw_bytes = txt_file.read()
        content = None
        encoding = None
        for enc in get_encoding_variants():
            try:
                content = raw_bytes.decode(enc)
                encoding = enc
                break
            except (UnicodeDecodeError, UnicodeError):
                continue

        if content is None:
            return render(request, 'novels/import_txt.html', {
                'error': '无法解码文件',
                'patterns': CHAPTER_PATTERNS,
                'existing_novel': novel,
            })

        if pattern_key == 'auto':
            pattern_key, _ = detect_chapter_pattern(content)

        chapters = parse_txt_to_chapters(content, pattern_key)

        request.session[session_key] = [[t, c] for t, c in chapters]
        request.session.modified = True

        preview_chapters = chapters[:10]
        return render(request, 'novels/import_txt.html', {
            'preview': True,
            'existing_novel': novel,
            'preview_chapters': preview_chapters,
            'total_chapters': len(chapters),
            'detected_pattern': pattern_key,
            'detected_pattern_name': CHAPTER_PATTERNS.get(pattern_key, {}).get('name', pattern_key),
            'file_name': txt_file.name,
            'file_size': txt_file.size,
            'encoding': encoding,
            'patterns': CHAPTER_PATTERNS,
        })

    request.session.pop(session_key, None)
    return render(request, 'novels/import_txt.html', {
        'existing_novel': novel,
        'patterns': CHAPTER_PATTERNS,
    })


# ── 原有视图 ──────────────────────────────────────────────────────

def index(request):
    """首页：显示所有小说列表"""
    novels = Novel.objects.all().order_by('-id')
    return render(request, 'novels/index.html', {'novels': novels})


def novel_detail(request, novel_id):
    """小说详情页：显示小说信息和章节列表"""
    novel = get_object_or_404(Novel, id=novel_id)
    chapters = Chapter.objects.filter(novel=novel).order_by('order')
    return render(request, 'novels/detail.html', {
        'novel': novel,
        'chapters': chapters,
    })


def chapter_read(request, novel_id, chapter_id):
    """章节阅读"""
    novel = get_object_or_404(Novel, id=novel_id)
    chapter = get_object_or_404(Chapter, id=chapter_id, novel=novel)

    prev_chapter = Chapter.objects.filter(novel=novel, order__lt=chapter.order).order_by('-order').first()
    next_chapter = Chapter.objects.filter(novel=novel, order__gt=chapter.order).order_by('order').first()

    return render(request, 'novels/chapter.html', {
        'novel': novel,
        'chapter': chapter,
        'prev_chapter': prev_chapter,
        'next_chapter': next_chapter,
    })


# ── 书源管理视图 ──────────────────────────────────────────────────

def book_source_list(request):
    """书源管理页面：列出所有书源 + 导入表单"""
    sources = BookSource.objects.all().order_by('-id')
    return render(request, 'novels/book_source_list.html', {'sources': sources})


@csrf_exempt
def book_source_import(request):
    """导入书源（支持 URL 或 JSON 粘贴）"""
    if request.method != 'POST':
        return redirect('book_source_list')

    import_type = request.POST.get('import_type', 'url')
    source_json = ''
    error = ''

    if import_type == 'url':
        url = request.POST.get('source_url', '').strip()
        if not url:
            return render(request, 'novels/book_source_list.html', {
                'sources': BookSource.objects.all().order_by('-id'),
                'error': '请输入书源 URL',
            })
        try:
            content, _ = fetch_page(url)
            source_json = content
        except Exception as e:
            error = f'下载书源失败: {str(e)}'

    elif import_type == 'json':
        source_json = request.POST.get('source_json', '').strip()
        if not source_json:
            return render(request, 'novels/book_source_list.html', {
                'sources': BookSource.objects.all().order_by('-id'),
                'error': '请粘贴书源 JSON',
            })

    if error:
        return render(request, 'novels/book_source_list.html', {
            'sources': BookSource.objects.all().order_by('-id'),
            'error': error,
        })

    # 解析 JSON
    try:
        data = json.loads(source_json)
    except json.JSONDecodeError as e:
        return render(request, 'novels/book_source_list.html', {
            'sources': BookSource.objects.all().order_by('-id'),
            'error': f'JSON 解析失败: {str(e)}',
        })

    # 可能是单个书源或书源数组
    if isinstance(data, dict):
        data = [data]

    if not isinstance(data, list) or len(data) == 0:
        return render(request, 'novels/book_source_list.html', {
            'sources': BookSource.objects.all().order_by('-id'),
            'error': '未找到有效的书源数据',
        })

    # 逐个导入（带数据库错误恢复）
    imported_count = 0
    skipped_count = 0
    db_error = None

    for item in data:
        if not isinstance(item, dict):
            continue

        source_url = item.get('bookSourceUrl', '')
        source_name = item.get('bookSourceName', '')

        if not source_url:
            skipped_count += 1
            continue

        config_json = json.dumps(item, ensure_ascii=False)

        # 尝试写入，捕获数据库错误
        try:
            obj, created = BookSource.objects.update_or_create(
                url=source_url,
                defaults={
                    'name': source_name or source_url,
                    'source_type': item.get('bookSourceType', 0),
                    'group': item.get('bookSourceGroup', ''),
                    'config': config_json,
                    'enabled': item.get('enabled', True),
                }
            )
            imported_count += 1
        except Exception as db_err:
            db_error = db_err
            # 尝试关闭旧连接后重试一次
            from django.db import connections
            try:
                conn = connections['default']
                conn.close_if_unusable_or_obsolete()
                obj, created = BookSource.objects.update_or_create(
                    url=source_url,
                    defaults={
                        'name': source_name or source_url,
                        'source_type': item.get('bookSourceType', 0),
                        'group': item.get('bookSourceGroup', ''),
                        'config': config_json,
                        'enabled': item.get('enabled', True),
                    }
                )
                imported_count += 1
                db_error = None  # 重试成功，清除错误
            except Exception as retry_err:
                db_error = retry_err

    # 如果有数据库错误且没有成功导入任何记录
    if db_error and imported_count == 0:
        sources = BookSource.objects.all().order_by('-id')
        return render(request, 'novels/book_source_list.html', {
            'sources': sources,
            'error': f'数据库写入失败（{type(db_error).__name__}），请尝试重启服务器。详情: {str(db_error)[:200]}',
        })

    sources = BookSource.objects.all().order_by('-id')
    msg = f'成功导入 {imported_count} 个书源'
    if skipped_count:
        msg += f'，跳过 {skipped_count} 个无效源'
    if db_error and imported_count > 0:
        msg += f'（部分书源因数据库问题未能导入）'

    return render(request, 'novels/book_source_list.html', {
        'sources': sources,
        'success': msg,
    })


@csrf_exempt
def book_source_delete(request, source_id):
    """删除书源"""
    source = get_object_or_404(BookSource, id=source_id)
    source.delete()
    return redirect('book_source_list')


@csrf_exempt
def book_source_search(request):
    """使用书源搜索小说（支持直接输入URL跳过搜索）"""
    keyword = request.GET.get('keyword', '').strip()
    source_id = request.GET.get('source_id', '')
    # 支持直接粘贴小说详情页 URL
    direct_url = request.GET.get('direct_url', '').strip()

    sources = BookSource.objects.filter(enabled=True).order_by('-id')

    # ── 直接输入了小说 URL：跳过搜索，直接进入详情预览 ──
    if direct_url and source_id:
        try:
            source = get_object_or_404(BookSource, id=source_id)
            return redirect(f'{reverse("book_source_novel_detail")}?book_url={direct_url}&source_id={source_id}')
        except Exception as e:
            pass

    if not keyword and not direct_url:
        return render(request, 'novels/book_source_search.html', {
            'sources': sources,
            'keyword': keyword,
        })

    # 选择书源
    results = []
    searched_sources = []
    if source_id:
        source_list = [get_object_or_404(BookSource, id=source_id)]
    else:
        # 优先使用有搜索 URL 的书源，最多搜前5个
        searchable = [s for s in sources if s.config and json.loads(s.config).get('searchUrl', '').strip()]
        if not searchable:
            searchable = list(sources)
        source_list = searchable[:5]

    for source in source_list:
        try:
            engine = BookSourceEngine(source.config)
            search_results = engine.search(keyword)
            for r in search_results:
                r['source_id'] = source.id
                r['source_name'] = source.name
            results.extend(search_results)
            searched_sources.append(source.name)
        except Exception as e:
            logger.error(f'搜索书源 {source.name} 失败: {e}')
            searched_sources.append(f'{source.name}(失败: {str(e)[:30]})')

    return render(request, 'novels/book_source_search.html', {
        'sources': sources,
        'keyword': keyword,
        'results': results,
        'searched_sources': searched_sources,
        'selected_source_id': int(source_id) if source_id else '',
    })


@csrf_exempt
def book_source_novel_detail(request):
    """从书源获取小说详情+目录，预览后确认导入"""
    book_url = request.GET.get('book_url', '').strip()
    source_id = request.GET.get('source_id', '')

    if not book_url or not source_id:
        return redirect('book_source_search')

    source = get_object_or_404(BookSource, id=source_id)
    engine = BookSourceEngine(source.config)

    # 获取详情
    info = engine.get_book_info(book_url)
    if not info:
        return render(request, 'novels/book_source_search.html', {
            'sources': BookSource.objects.filter(enabled=True).order_by('-id'),
            'error': f'无法获取小说详情: {book_url}',
        })

    # 获取目录
    toc_url = info.get('toc_url', book_url)
    chapters = engine.get_chapter_list(toc_url)

    return render(request, 'novels/book_source_import.html', {
        'source': source,
        'book_url': book_url,
        'info': info,
        'chapters': chapters,
        'total_chapters': len(chapters),
    })


@csrf_exempt
def book_source_novel_import(request):
    """确认从书源导入小说（抓取所有章节正文）"""
    if request.method != 'POST':
        return redirect('book_source_search')

    book_url = request.POST.get('book_url', '').strip()
    source_id = request.POST.get('source_id', '').strip()
    novel_title = request.POST.get('title', '').strip()
    novel_author = request.POST.get('author', '').strip()
    novel_desc = request.POST.get('description', '').strip()
    max_chapters = request.POST.get('max_chapters', '')

    source = get_object_or_404(BookSource, id=source_id)
    engine = BookSourceEngine(source.config)

    # 获取目录
    info = engine.get_book_info(book_url)
    toc_url = (info or {}).get('toc_url', book_url)
    chapters = engine.get_chapter_list(toc_url)

    if not chapters:
        return render(request, 'novels/book_source_search.html', {
            'sources': BookSource.objects.filter(enabled=True).order_by('-id'),
            'error': '获取章节目录失败',
        })

    # 限制章节数
    if max_chapters:
        try:
            limit = int(max_chapters)
            if limit > 0:
                chapters = chapters[:limit]
        except ValueError:
            pass

    # 创建小说
    if not novel_title:
        novel_title = (info or {}).get('name', '未命名')
    if not novel_author:
        novel_author = (info or {}).get('author', '')
    if not novel_desc:
        novel_desc = (info or {}).get('description', '')

    novel = Novel.objects.create(
        title=novel_title,
        author=novel_author or '',
        description=novel_desc or '',
    )

    # 逐章抓取并入库
    imported_count = 0
    failed_count = 0
    total = len(chapters)

    for i, ch in enumerate(chapters, 1):
        try:
            content = engine.get_chapter_content(ch['url'])
            if content:
                Chapter.objects.create(
                    novel=novel,
                    title=ch['name'],
                    content=content,
                    order=i,
                )
                imported_count += 1
            else:
                Chapter.objects.create(
                    novel=novel,
                    title=ch['name'],
                    content='（内容获取失败）',
                    order=i,
                )
                failed_count += 1
        except Exception as e:
            logger.error(f'抓取章节 {ch["name"]} 失败: {e}')
            Chapter.objects.create(
                novel=novel,
                title=ch['name'],
                content=f'（内容获取失败: {str(e)}）',
                order=i,
            )
            failed_count += 1

    return render(request, 'novels/book_source_import.html', {
        'source': source,
        'success': True,
        'novel': novel,
        'imported_count': imported_count,
        'failed_count': failed_count,
        'total_chapters': total,
    })
