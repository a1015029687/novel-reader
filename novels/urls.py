from django.urls import path
from . import views

urlpatterns = [
    path('', views.index, name='index'),
    path('import/', views.import_txt_page, name='import_txt'),
    path('import/<int:novel_id>/', views.import_txt_to_existing, name='import_txt_existing'),
    path('novel/<int:novel_id>/', views.novel_detail, name='novel_detail'),
    path('novel/<int:novel_id>/<int:chapter_id>/', views.chapter_read, name='chapter_read'),
    # 书源功能
    path('book-source/', views.book_source_list, name='book_source_list'),
    path('book-source/import/', views.book_source_import, name='book_source_import'),
    path('book-source/<int:source_id>/delete/', views.book_source_delete, name='book_source_delete'),
    path('book-source/search/', views.book_source_search, name='book_source_search'),
    path('book-source/novel/', views.book_source_novel_detail, name='book_source_novel_detail'),
    path('book-source/novel/import/', views.book_source_novel_import, name='book_source_novel_import'),
]
