from django.contrib import admin
from django.utils.html import format_html
from .models import Novel, Chapter


@admin.register(Novel)
class NovelAdmin(admin.ModelAdmin):
    list_display = ('title', 'author', 'chapter_count', 'created_at')
    search_fields = ('title', 'author')
    actions = ['delete_selected']

    def chapter_count(self, obj):
        return obj.chapters.count()
    chapter_count.short_description = '章节数'


@admin.register(Chapter)
class ChapterAdmin(admin.ModelAdmin):
    list_display = ('title', 'novel', 'order', 'content_preview')
    list_filter = ('novel',)
    list_editable = ('order',)
    search_fields = ('title', 'content')
    ordering = ('novel', 'order')

    def content_preview(self, obj):
        if obj.content:
            preview = obj.content[:60] + '...' if len(obj.content) > 60 else obj.content
            return format_html('<span style="color:#888;font-size:12px;">{}</span>', preview)
        return '-'
    content_preview.short_description = '内容预览'