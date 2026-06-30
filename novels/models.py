from django.db import models


class Novel(models.Model):
    title = models.CharField(max_length=200, verbose_name='小说标题')
    author = models.CharField(max_length=100, verbose_name='作者', blank=True, null=True)
    description = models.TextField(verbose_name='简介', blank=True, null=True)
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='创建时间')

    class Meta:
        verbose_name = '小说'
        verbose_name_plural = '小说'

    def __str__(self):
        return self.title


class Chapter(models.Model):
    novel = models.ForeignKey(Novel, on_delete=models.CASCADE, related_name='chapters', verbose_name='所属小说')
    title = models.CharField(max_length=200, verbose_name='章节标题')
    content = models.TextField(verbose_name='章节内容')
    order = models.IntegerField(default=0, verbose_name='排序')

    class Meta:
        verbose_name = '章节'
        verbose_name_plural = '章节'
        ordering = ['order']

    def __str__(self):
        return f'{self.novel.title} - {self.title}'


class BookSource(models.Model):
    """书源：存储 Legado 格式的书源配置"""
    name = models.CharField(max_length=200, verbose_name='书源名称')
    url = models.URLField(max_length=500, verbose_name='书源地址')
    source_type = models.IntegerField(default=0, verbose_name='书源类型(0文本1音频)')
    group = models.CharField(max_length=200, verbose_name='书源分组', blank=True, default='')
    config = models.TextField(verbose_name='完整书源配置(JSON)')
    enabled = models.BooleanField(default=True, verbose_name='是否启用')
    created_at = models.DateTimeField(auto_now_add=True, verbose_name='创建时间')

    class Meta:
        verbose_name = '书源'
        verbose_name_plural = '书源'
        ordering = ['-id']

    def __str__(self):
        return self.name

    def get_config_dict(self):
        """解析 JSON 配置"""
        import json
        try:
            return json.loads(self.config)
        except (json.JSONDecodeError, TypeError):
            return {}