#!/usr/bin/env bash
set -euo pipefail

cd /var/www/html

PORT="${PORT:-8080}"
sed -ri -e "s/Listen 80/Listen ${PORT}/g" /etc/apache2/ports.conf || true
sed -ri -e "s/<VirtualHost \*:80>/<VirtualHost *:${PORT}>/g" /etc/apache2/sites-available/000-default.conf || true

mkdir -p \
  /var/www/html/storage/app/public/products \
  /var/www/html/storage/app/public/banners \
  /var/www/html/storage/framework/cache \
  /var/www/html/storage/framework/sessions \
  /var/www/html/storage/framework/views \
  /var/www/html/storage/logs \
  /var/www/html/bootstrap/cache

# Ensure seeded menu images are present even when a fresh persistent volume is mounted
if [ -d /var/www/html/database/seeders/data/images ]; then
  for img in /var/www/html/database/seeders/data/images/*; do
    [ -f "$img" ] || continue
    base="$(basename "$img")"
    if [ ! -f "/var/www/html/storage/app/public/products/$base" ]; then
      cp -f "$img" "/var/www/html/storage/app/public/products/$base"
    fi
  done
fi

ln -sfn /var/www/html/storage/app/public /var/www/html/public/storage

chown -R www-data:www-data /var/www/html/storage /var/www/html/bootstrap/cache
chmod -R 775 /var/www/html/storage /var/www/html/bootstrap/cache

php artisan config:clear || true
php artisan route:clear || true
php artisan view:clear || true

exec apache2-foreground
