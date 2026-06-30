#!/bin/bash
# Render.com Build Script
set -e

echo "=== Build: Install dependencies ==="
pip install -r requirements.txt

echo "=== Build: Collect static files ==="
python manage.py collectstatic --noinput

echo "=== Build: Apply database migrations ==="
python manage.py migrate --noinput

echo "=== Build: Done ==="
