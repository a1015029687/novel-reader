"""
书源规则引擎：解析 Legado 格式的书源规则并抓取内容

支持的规则语法：
- @css:xxx          CSS 选择器
- //xxx             XPath
- $.xxx / @json:    JSONPath (简化版)
- ##regex##replace  正则替换/净化
- @text, @href, @src, @html, @textNodes  属性提取
- {{key}}, {{page}}  URL 变量替换
"""

import re
import json
import logging
from urllib.parse import urljoin, quote
from lxml import etree
from bs4 import BeautifulSoup, Tag

import requests

logger = logging.getLogger(__name__)

# ── 请求工具 ──────────────────────────────────────────────────

DEFAULT_HEADERS = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    'Accept-Language': 'zh-CN,zh;q=0.9,en;q=0.8',
}


def fetch_page(url, charset=None, headers=None, timeout=20):
    """抓取页面内容，返回 (text, final_url)"""
    req_headers = {**DEFAULT_HEADERS}
    if headers:
        if isinstance(headers, str):
            try:
                headers = json.loads(headers)
            except (json.JSONDecodeError, TypeError):
                headers = {}
        if isinstance(headers, dict):
            req_headers.update(headers)

    resp = requests.get(url, headers=req_headers, timeout=timeout, verify=False)
    resp.raise_for_status()

    # 字符编码处理（必须在访问 resp.text 之前处理！）
    if charset and charset.lower() != 'utf-8':
        try:
            resp.encoding = charset
            content = resp.text
        except (LookupError, UnicodeDecodeError):
            content = resp.content.decode('utf-8', errors='replace')
    else:
        # 自动检测编码：先检查 HTML meta 标签，再回退到 apparent_encoding
        # 注意：必须在访问 resp.text 之前设置 resp.encoding！
        detected = _detect_encoding_from_headers(resp.headers, resp.content[:2000])
        if detected:
            resp.encoding = detected
            content = resp.text
        else:
            ae = (resp.apparent_encoding or '').lower()
            if ae in ('gb2312', 'gbk', 'gb18030', 'big5'):
                resp.encoding = 'gbk'
                content = resp.text
            else:
                # 回退：尝试 gbk，如果失败再用 utf-8
                try:
                    content = resp.content.decode('gbk')
                except UnicodeDecodeError:
                    content = resp.text

    return content, resp.url


def _detect_encoding_from_headers(headers, raw_bytes):
    """从 HTTP headers 和 HTML 内容检测编码"""
    import re
    # 1. 检查 Content-Type header
    ct = headers.get('Content-Type', '')
    m = re.search(r'charset=["\']?([^"\'\s;]+)', ct, re.I)
    if m:
        return m.group(1)

    # 2. 从 HTML <meta charset=xxx> 或 <meta http-equiv=Content-Type content=...charset=xxx> 解析
    html_start = raw_bytes.decode('ascii', errors='replace')[:2000]
    m = re.search(r'<meta[^>]+charset=["\']?([^"\'\s;>]+)', html_start, re.I)
    if m:
        return m.group(1)

    m = re.search(r'http-equiv=["\']?Content-Type["\'][^>]*content=["\'][^"\']*charset=([^"\'\s;>]+)', html_start, re.I)
    if m:
        return m.group(1)

    return ''


def build_search_url(search_url_tpl, key, page=1):
    """构建搜索 URL，替换 {{key}} 和 {{page}} 变量"""
    url_part = search_url_tpl
    options = {}

    # 解析 URL 和选项：URL,{...}
    if ',{' in url_part:
        idx = url_part.index(',{')
        url_part = url_part[:idx]
        options_str = search_url_tpl[idx + 1:]
        try:
            options = json.loads(options_str)
        except json.JSONDecodeError:
            options = {}

    # 替换 URL 中的变量
    url = url_part
    url = url.replace('{{key}}', quote(key, safe=''))
    url = url.replace('{{page}}', str(page))

    # 处理 page 为 0 的情况
    url = re.sub(r'\{\{page\s*-\s*1\s*==\s*0\s*\?\s*"([^"]*)"\s*:\s*page\}\}', lambda m: m.group(1) if page == 1 else str(page), url)

    # 替换 body 中的变量
    if 'body' in options and options['body']:
        options['body'] = options['body'].replace('{{key}}', key).replace('{{page}}', str(page))

    return url, options


# ── 规则解析引擎 ──────────────────────────────────────────────

def apply_rule(element, rule, base_url=''):
    """对单个元素应用规则，提取文本/属性

    Args:
        element: BeautifulSoup Tag 或字符串
        rule: 规则字符串
        base_url: 用于拼接相对 URL

    Returns:
        提取的文本或属性值
    """
    if not rule or not rule.strip():
        return ''

    rule = rule.strip()

    # 处理正则净化 ##regex##replacement
    clean_rule = rule
    regex_patterns = []

    # 提取末尾的 ##regex##replacement 净化规则
    # 注意：净化规则在最后，格式为 main_rule##pattern##replacement
    while '##' in clean_rule:
        idx = clean_rule.rfind('##')
        # 找到上一对 ##
        prev_idx = clean_rule.rfind('##', 0, idx)
        if prev_idx >= 0 and prev_idx != idx:
            pattern = clean_rule[prev_idx + 2:idx]
            # 找 replacement: 从 idx+2 到末尾
            remaining = clean_rule[idx + 2:]
            regex_patterns.insert(0, (pattern, remaining))
            clean_rule = clean_rule[:prev_idx]
        else:
            break

    # 现在对 clean_rule 解析选择器和属性
    result = _extract_by_rule(element, clean_rule, base_url)

    # 应用正则净化
    for pattern, replacement in regex_patterns:
        if result and pattern:
            try:
                result = re.sub(pattern, replacement, result)
            except re.error:
                pass

    return result or ''


def _extract_by_rule(element, rule, base_url=''):
    """核心规则解析：支持 CSS、XPath、属性提取"""
    if not rule:
        return ''

    rule = rule.strip()

    # ── @css: 选择器 ──
    if rule.startswith('@css:'):
        return _apply_css_rule(element, rule[5:], base_url)

    # ── XPath // ──
    if rule.startswith('//') or rule.startswith('@xpath:'):
        xpath_expr = rule[7:] if rule.startswith('@xpath:') else rule
        return _apply_xpath_rule(element, xpath_expr, base_url)

    # ── JSONPath $. ──
    if rule.startswith('$.') or rule.startswith('@json:'):
        jsonpath_expr = rule[7:] if rule.startswith('@json:') else rule
        return _apply_jsonpath_rule(element, jsonpath_expr)

    # ── 纯文本属性 ──
    if rule == '@text':
        if isinstance(element, Tag):
            return element.get_text(strip=True)
        return str(element).strip()

    if rule == '@textNodes':
        if isinstance(element, Tag):
            texts = []
            for child in element.children:
                if isinstance(child, str):
                    t = child.strip()
                    if t:
                        texts.append(t)
                elif isinstance(child, Tag) and child.name not in ('script', 'style'):
                    t = child.get_text(strip=True)
                    if t:
                        texts.append(t)
            return '\n'.join(texts)
        return str(element).strip()

    if rule == '@html':
        if isinstance(element, Tag):
            return str(element)
        return str(element)

    if rule == '@href':
        if isinstance(element, Tag):
            href = element.get('href', '')
            return urljoin(base_url, href) if href else ''
        return ''

    if rule == '@src':
        if isinstance(element, Tag):
            src = element.get('src', '')
            return urljoin(base_url, src) if src else ''
        return ''

    # ── JSoup 默认格式: class.odd.0@tag.a.0@text ──
    if '@' in rule and not rule.startswith('@'):
        parts = rule.split('@')
        selector_parts = parts[:-1]
        attr = parts[-1]

        current = element
        for sp in selector_parts:
            if not sp:
                continue
            # tag.a.0 => find_all('a')[0]
            tokens = sp.split('.')
            if tokens and current:
                tag_name = tokens[0]
                if len(tokens) > 1:
                    try:
                        idx = int(tokens[1])
                        found = current.find_all(tag_name)
                        if idx < len(found):
                            current = found[idx]
                    except ValueError:
                        current = current.find(tokens[0])
                else:
                    current = current.find(tag_name)

        return _extract_attr(current, attr, base_url)

    # ── 如果规则就是 CSS 选择器（无前缀）──
    # 尝试当作 CSS 选择器
    if isinstance(element, Tag):
        try:
            found = element.select_one(rule)
            if found:
                return found.get_text(strip=True)
        except Exception:
            pass

    # ── 回退：直接返回文本 ──
    if isinstance(element, Tag):
        return element.get_text(strip=True)
    return str(element).strip() if element else ''


def _apply_css_rule(element, css_rule, base_url=''):
    """CSS 选择器规则解析

    格式: selector@attr 或 selector
    例: .articleDiv p@textNodes
        .name>a@href
        img@src
    """
    if not isinstance(element, Tag):
        return ''

    # 分离选择器和属性
    if '@' in css_rule:
        # 从最后一个 @ 分割（处理 p@textNodes 这类）
        last_at = css_rule.rfind('@')
        selector = css_rule[:last_at]
        attr = css_rule[last_at + 1:]
        # 规范化属性名：href/src/text 等需要加 @ 前缀以匹配 _extract_attr
        if attr in ('text', 'textNodes', 'html', 'href', 'src', 'content'):
            attr = '@' + attr
    else:
        selector = css_rule
        attr = '@text'

    try:
        found = element.select_one(selector)
    except Exception:
        return ''

    if not found:
        return ''

    return _extract_attr(found, attr, base_url)


def _apply_xpath_rule(element, xpath_expr, base_url=''):
    """XPath 规则解析"""
    if isinstance(element, Tag):
        html = str(element)
    else:
        html = str(element)

    try:
        tree = etree.HTML(html)
        results = tree.xpath(xpath_expr)
    except etree.XPathError:
        return ''

    if not results:
        return ''

    result = results[0] if isinstance(results, list) else results

    if isinstance(result, str):
        # 可能是属性值
        return urljoin(base_url, result) if result.startswith('/') else result
    if isinstance(result, etree._Element):
        text = etree.tostring(result, encoding='unicode', method='text')
        return text.strip()
    return str(result)


def _apply_jsonpath_rule(element, jsonpath_expr):
    """简化版 JSONPath 解析（仅支持 $.key 和 $..key）"""
    if not isinstance(element, (dict, list)):
        try:
            element = json.loads(str(element))
        except (json.JSONDecodeError, TypeError):
            return ''

    # $.key1.key2[0].key3
    if jsonpath_expr.startswith('$.'):
        path = jsonpath_expr[2:]
    elif jsonpath_expr.startswith('$..'):
        # $..key - 递归搜索
        key = jsonpath_expr[3:]
        return _json_deep_search(element, key)
    else:
        path = jsonpath_expr

    current = element
    for part in re.split(r'\.(?![^\[]*\])', path):
        if not part:
            continue
        # 处理数组索引 [0]
        match = re.match(r'(\w+)\[(\d+)\]', part)
        if match:
            key, idx = match.group(1), int(match.group(2))
            if isinstance(current, dict) and key in current:
                current = current[key]
                if isinstance(current, list) and idx < len(current):
                    current = current[idx]
                else:
                    return ''
            else:
                return ''
        else:
            if isinstance(current, dict) and part in current:
                current = current[part]
            elif isinstance(current, list):
                try:
                    idx = int(part)
                    if idx < len(current):
                        current = current[idx]
                    else:
                        return ''
                except ValueError:
                    return ''
            else:
                return ''

    if isinstance(current, (dict, list)):
        return json.dumps(current, ensure_ascii=False)
    return str(current) if current is not None else ''


def _json_deep_search(data, key):
    """递归搜索 JSON 中的 key"""
    if isinstance(data, dict):
        if key in data:
            val = data[key]
            if isinstance(val, (dict, list)):
                return json.dumps(val, ensure_ascii=False)
            return str(val)
        for v in data.values():
            result = _json_deep_search(v, key)
            if result:
                return result
    elif isinstance(data, list):
        for item in data:
            result = _json_deep_search(item, key)
            if result:
                return result
    return ''


def _extract_attr(tag, attr, base_url=''):
    """从 BeautifulSoup Tag 提取属性"""
    if not isinstance(tag, Tag):
        return str(tag).strip() if tag else ''

    if attr == '@text':
        return tag.get_text(strip=True)
    elif attr == '@textNodes':
        texts = []
        for child in tag.children:
            if isinstance(child, str):
                t = child.strip()
                if t:
                    texts.append(t)
            elif isinstance(child, Tag) and child.name not in ('script', 'style'):
                t = child.get_text(strip=True)
                if t:
                    texts.append(t)
        return '\n'.join(texts)
    elif attr == '@html':
        return str(tag)
    elif attr == '@href':
        href = tag.get('href', '')
        return urljoin(base_url, href) if href else ''
    elif attr == '@src':
        src = tag.get('src', '')
        return urljoin(base_url, src) if src else ''
    elif attr == '@content':
        return tag.get('content', '')
    elif attr.startswith('@'):
        # 自定义属性 @data-xxx
        attr_name = attr[1:]
        return tag.get(attr_name, '')
    else:
        # 无属性后缀 = 取文本
        return tag.get_text(strip=True)


# ── 列表规则解析 ──────────────────────────────────────────────

def select_elements(html_or_element, rule, base_url=''):
    """根据规则选择多个元素

    Args:
        html_or_element: HTML 字符串 或 BeautifulSoup 对象
        rule: 列表选择规则
        base_url: 基础 URL

    Returns:
        list of BeautifulSoup Tag
    """
    if not rule or not rule.strip():
        return []

    rule = rule.strip()

    # 解析 BeautifulSoup
    if isinstance(html_or_element, str):
        soup = BeautifulSoup(html_or_element, 'lxml')
    elif isinstance(html_or_element, Tag):
        soup = html_or_element
    else:
        return []

    # 处理前缀 - 表示反序
    reverse = False
    if rule.startswith('-:'):
        reverse = True
        rule = rule[2:]
    elif rule.startswith('-'):
        # 可能是 -@css:xxx 或 -//xxx
        if not rule.startswith('-:') and (rule.startswith('-@css:') or rule.startswith('-//')):
            reverse = True
            rule = rule[1:]

    # ── @css: 选择器 ──
    if rule.startswith('@css:'):
        css_sel = rule[5:]
        try:
            elements = soup.select(css_sel)
        except Exception:
            elements = []

    # ── XPath ──
    elif rule.startswith('//') or rule.startswith('@xpath:'):
        xpath_expr = rule[7:] if rule.startswith('@xpath:') else rule
        try:
            tree = etree.HTML(str(soup))
            results = tree.xpath(xpath_expr)
            elements = []
            for r in results:
                if isinstance(r, etree._Element):
                    # 转回 BeautifulSoup Tag
                    found = soup.find(attrs={'data-xpath-id': id(r)})
                    if not found:
                        # 用 HTML 片段重新解析
                        frag = etree.tostring(r, encoding='unicode')
                        frag_soup = BeautifulSoup(frag, 'lxml')
                        body = frag_soup.find('body')
                        if body:
                            elements.append(body.find(recursive=False) or body)
                    else:
                        elements.append(found)
                elif isinstance(r, str):
                    elements.append(r)
        except etree.XPathError:
            elements = []

    # ── 正则 AllInOne :regex ──
    elif rule.startswith(':'):
        # 正则方式直接从 HTML 文本提取
        pattern = rule[1:]
        html_text = str(soup)
        try:
            matches = re.findall(pattern, html_text)
            if matches and isinstance(matches[0], tuple):
                # 多个捕获组，返回组合结果
                elements = [{'text': m[0] if len(m) == 1 else m[1],
                             'url': m[0] if len(m) == 1 else m[0]} for m in matches]
            else:
                elements = matches
        except re.error:
            elements = []

    # ── JSONPath ──
    elif rule.startswith('$.') or rule.startswith('@json:'):
        jsonpath_expr = rule[7:] if rule.startswith('@json:') else rule
        # 尝试解析 JSON
        try:
            data = json.loads(str(soup))
            if isinstance(data, list):
                elements = data
            elif isinstance(data, dict):
                # 用 JSONPath 提取列表
                result = _apply_jsonpath_rule(data, jsonpath_expr)
                try:
                    parsed = json.loads(result)
                    elements = parsed if isinstance(parsed, list) else [parsed]
                except json.JSONDecodeError:
                    elements = [result] if result else []
        except json.JSONDecodeError:
            elements = []

    # ── 默认当作 CSS 选择器 ──
    else:
        try:
            elements = soup.select(rule)
        except Exception:
            elements = []

    if reverse and isinstance(elements, list):
        elements = list(reversed(elements))

    return elements


# ── 书源搜索引擎 ──────────────────────────────────────────────

class BookSourceEngine:
    """书源搜索引擎：根据书源配置执行搜索、详情、目录、正文抓取"""

    def __init__(self, source_config):
        """
        Args:
            source_config: Legado 书源配置 dict 或 JSON 字符串
        """
        if isinstance(source_config, str):
            try:
                self.config = json.loads(source_config)
            except json.JSONDecodeError:
                self.config = {}
        else:
            self.config = source_config

        self.base_url = self.config.get('bookSourceUrl', '')
        self.name = self.config.get('bookSourceName', '')
        self.source_type = self.config.get('bookSourceType', 0)
        self.header = self.config.get('header', '')
        self.search_url_tpl = self.config.get('searchUrl', '')
        self.rule_search = self.config.get('ruleSearch', {})
        self.rule_book_info = self.config.get('ruleBookInfo', {})
        self.rule_toc = self.config.get('ruleToc', {})
        self.rule_content = self.config.get('ruleContent', {})

    def search(self, keyword, page=1):
        """搜索小说

        Returns:
            list of dict: [{'name': ..., 'author': ..., 'book_url': ..., 'cover_url': ..., 'intro': ...}]
        """
        if not self.search_url_tpl or not self.rule_search:
            return []

        # 构建搜索 URL
        search_url, options = build_search_url(self.search_url_tpl, keyword, page)
        # 如果搜索 URL 是相对路径，拼接 bookSourceUrl
        if search_url and not search_url.startswith('http'):
            search_url = urljoin(self.base_url, search_url)
        charset = options.get('charset', '')
        method = options.get('method', 'GET').upper()
        body = options.get('body', '')
        headers = options.get('headers', {})
        if self.header:
            try:
                h = json.loads(self.header) if isinstance(self.header, str) else self.header
                headers.update(h)
            except (json.JSONDecodeError, TypeError):
                pass

        # 解析 POST body：字符串 → dict（form-encoded 需要 dict 才能正确编码中文）
        body_data = body
        if method == 'POST' and isinstance(body, str) and body:
            body_dict = {}
            for pair in body.split('&'):
                if '=' in pair:
                    k, v = pair.split('=', 1)
                    body_dict[k] = v
            body_data = body_dict if body_dict else body

        # 发起请求
        try:
            if method == 'POST':
                req_headers = {**DEFAULT_HEADERS, **headers}
                resp = requests.post(search_url, data=body_data, headers=req_headers, timeout=20, verify=False, allow_redirects=True)
                resp.raise_for_status()
                # 编码处理
                if charset and charset.lower() != 'utf-8':
                    try:
                        resp.encoding = charset
                        html = resp.text
                    except (LookupError, UnicodeDecodeError):
                        html = resp.content.decode('utf-8', errors='replace')
                else:
                    detected = _detect_encoding_from_headers(resp.headers, resp.content[:2000])
                    if detected:
                        resp.encoding = detected
                        html = resp.text
                    else:
                        html = resp.content.decode('utf-8', errors='replace')
                final_url = resp.url
            else:
                html, final_url = fetch_page(search_url, charset=charset, headers=headers if headers else None)
        except Exception as e:
            logger.error(f'搜索请求失败: {e}')
            return []

        # 解析搜索结果
        book_list_rule = self.rule_search.get('bookList', '')
        if not book_list_rule:
            return []

        elements = select_elements(html, book_list_rule, self.base_url)
        results = []

        for elem in elements:
            if not isinstance(elem, Tag):
                # 可能是字符串或字典（JSON 模式）
                if isinstance(elem, dict):
                    results.append({
                        'name': str(elem.get('name', '')),
                        'author': str(elem.get('author', '')),
                        'book_url': str(elem.get('bookUrl', '')),
                        'cover_url': str(elem.get('coverUrl', '')),
                        'intro': str(elem.get('intro', '')),
                        'kind': str(elem.get('kind', '')),
                        'last_chapter': str(elem.get('lastChapter', '')),
                    })
                continue

            book_url = apply_rule(elem, self.rule_search.get('bookUrl', ''), self.base_url)
            if book_url and not book_url.startswith('http'):
                book_url = urljoin(self.base_url, book_url)

            cover_url = apply_rule(elem, self.rule_search.get('coverUrl', ''), self.base_url)
            if cover_url and not cover_url.startswith('http'):
                cover_url = urljoin(self.base_url, cover_url)

            name = apply_rule(elem, self.rule_search.get('name', ''), self.base_url)

            # 跳过表头行或空结果
            if not name or not book_url:
                continue

            results.append({
                'name': name,
                'author': apply_rule(elem, self.rule_search.get('author', ''), self.base_url),
                'book_url': book_url,
                'cover_url': cover_url,
                'intro': apply_rule(elem, self.rule_search.get('intro', ''), self.base_url),
                'kind': apply_rule(elem, self.rule_search.get('kind', ''), self.base_url),
                'last_chapter': apply_rule(elem, self.rule_search.get('lastChapter', ''), self.base_url),
            })

        return results

    def get_book_info(self, book_url):
        """获取小说详情

        Returns:
            dict: {'name', 'author', 'description', 'cover_url', 'toc_url', ...}
        """
        if not book_url:
            return {}

        try:
            html, final_url = fetch_page(book_url, headers=json.loads(self.header) if self.header else None)
        except Exception as e:
            logger.error(f'获取详情失败: {e}')
            return {}

        base_url = final_url or book_url
        soup = BeautifulSoup(html, 'lxml')

        info = {}
        info['name'] = apply_rule(soup, self.rule_book_info.get('name', ''), base_url)
        info['author'] = apply_rule(soup, self.rule_book_info.get('author', ''), base_url)
        info['description'] = apply_rule(soup, self.rule_book_info.get('intro', ''), base_url)

        cover_url = apply_rule(soup, self.rule_book_info.get('coverUrl', ''), base_url)
        if cover_url and not cover_url.startswith('http'):
            cover_url = urljoin(base_url, cover_url)
        info['cover_url'] = cover_url

        toc_url = apply_rule(soup, self.rule_book_info.get('tocUrl', ''), base_url)
        if toc_url and not toc_url.startswith('http'):
            toc_url = urljoin(base_url, toc_url)
        info['toc_url'] = toc_url or book_url

        info['kind'] = apply_rule(soup, self.rule_book_info.get('kind', ''), base_url)
        info['last_chapter'] = apply_rule(soup, self.rule_book_info.get('lastChapter', ''), base_url)

        return info

    def get_chapter_list(self, toc_url):
        """获取章节列表

        Returns:
            list of dict: [{'name': '第一章 xxx', 'url': 'https://...'}, ...]
        """
        if not toc_url:
            return []

        try:
            html, final_url = fetch_page(toc_url)
        except Exception as e:
            logger.error(f'获取目录失败: {e}')
            return []

        base_url = final_url or toc_url
        chapter_list_rule = self.rule_toc.get('chapterList', '')
        if not chapter_list_rule:
            return []

        elements = select_elements(html, chapter_list_rule, base_url)
        chapters = []

        for elem in elements:
            if not isinstance(elem, Tag):
                if isinstance(elem, dict):
                    url = str(elem.get('url', elem.get('chapterUrl', '')))
                    if url and not url.startswith('http'):
                        url = urljoin(base_url, url)
                    chapters.append({
                        'name': str(elem.get('name', elem.get('chapterName', ''))),
                        'url': url,
                    })
                continue

            chapter_url = apply_rule(elem, self.rule_toc.get('chapterUrl', ''), base_url)
            if chapter_url and not chapter_url.startswith('http'):
                chapter_url = urljoin(base_url, chapter_url)

            chapters.append({
                'name': apply_rule(elem, self.rule_toc.get('chapterName', ''), base_url),
                'url': chapter_url,
            })

        # 处理目录分页（nextTocUrl）
        next_toc_rule = self.rule_toc.get('nextTocUrl', '')
        if next_toc_rule:
            soup = BeautifulSoup(html, 'lxml')
            next_url = apply_rule(soup, next_toc_rule, base_url)
            if next_url and next_url.startswith('http') and next_url != toc_url:
                # 递归获取下一页（最多5页防止死循环）
                extra_chapters = self._get_next_toc_pages(next_url, base_url, depth=0, max_depth=4)
                chapters.extend(extra_chapters)

        return chapters

    def _get_next_toc_pages(self, next_url, base_url, depth=0, max_depth=4):
        """递归获取目录下一页"""
        if depth >= max_depth:
            return []

        try:
            html, _ = fetch_page(next_url)
        except Exception:
            return []

        chapter_list_rule = self.rule_toc.get('chapterList', '')
        elements = select_elements(html, chapter_list_rule, base_url)
        chapters = []

        for elem in elements:
            if not isinstance(elem, Tag):
                continue
            chapter_url = apply_rule(elem, self.rule_toc.get('chapterUrl', ''), base_url)
            if chapter_url and not chapter_url.startswith('http'):
                chapter_url = urljoin(base_url, chapter_url)
            chapters.append({
                'name': apply_rule(elem, self.rule_toc.get('chapterName', ''), base_url),
                'url': chapter_url,
            })

        # 检查是否还有下一页
        next_toc_rule = self.rule_toc.get('nextTocUrl', '')
        if next_toc_rule:
            soup = BeautifulSoup(html, 'lxml')
            next_next_url = apply_rule(soup, next_toc_rule, base_url)
            if next_next_url and next_next_url.startswith('http') and next_next_url != next_url:
                chapters.extend(self._get_next_toc_pages(next_next_url, base_url, depth + 1, max_depth))

        return chapters

    def get_chapter_content(self, chapter_url):
        """获取章节正文内容

        Returns:
            str: 章节正文文本
        """
        if not chapter_url:
            return ''

        try:
            html, final_url = fetch_page(chapter_url)
        except Exception as e:
            logger.error(f'获取正文失败: {e}')
            return ''

        base_url = final_url or chapter_url
        content_rule = self.rule_content.get('content', '')
        if not content_rule:
            return ''

        soup = BeautifulSoup(html, 'lxml')

        # 选择内容元素
        if '@css:' in content_rule or content_rule.startswith('//') or content_rule.startswith('@'):
            # 单个规则
            content = apply_rule(soup, content_rule, base_url)
        else:
            # 可能是 CSS 选择器
            content = apply_rule(soup, content_rule, base_url)

        # 清理正文：移除多余空行
        if content:
            content = re.sub(r'\n{3,}', '\n\n', content)
            content = content.strip()

        return content

    def import_novel(self, book_url, max_chapters=None):
        """一键导入小说：抓取详情+目录+所有章节正文

        Args:
            book_url: 小说详情页 URL
            max_chapters: 最多导入章节数（None=全部）

        Returns:
            dict: {'name', 'author', 'description', 'chapters': [(title, content), ...]}
        """
        # 1. 获取详情
        info = self.get_book_info(book_url)
        if not info:
            return None

        # 2. 获取目录
        toc_url = info.get('toc_url', book_url)
        chapters = self.get_chapter_list(toc_url)
        if not chapters:
            return None

        # 限制章节数
        if max_chapters:
            chapters = chapters[:max_chapters]

        # 3. 逐章抓取正文
        chapter_data = []
        total = len(chapters)
        for i, ch in enumerate(chapters):
            content = self.get_chapter_content(ch['url'])
            if content:
                chapter_data.append((ch['name'], content))
            else:
                chapter_data.append((ch['name'], '（内容获取失败）'))

        return {
            'name': info.get('name', ''),
            'author': info.get('author', ''),
            'description': info.get('description', ''),
            'cover_url': info.get('cover_url', ''),
            'chapters': chapter_data,
        }
