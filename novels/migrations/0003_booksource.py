import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("novels", "0002_alter_chapter_options_alter_novel_options_and_more"),
    ]

    operations = [
        migrations.CreateModel(
            name="BookSource",
            fields=[
                ("id", models.BigAutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("name", models.CharField(max_length=200, verbose_name="书源名称")),
                ("url", models.URLField(max_length=500, verbose_name="书源地址")),
                ("source_type", models.IntegerField(default=0, verbose_name="书源类型(0文本1音频)")),
                ("group", models.CharField(default="", max_length=200, verbose_name="书源分组")),
                ("config", models.TextField(verbose_name="完整书源配置(JSON)")),
                ("enabled", models.BooleanField(default=True, verbose_name="是否启用")),
                ("created_at", models.DateTimeField(auto_now_add=True, verbose_name="创建时间")),
            ],
            options={
                "verbose_name": "书源",
                "verbose_name_plural": "书源",
            },
        ),
    ]
