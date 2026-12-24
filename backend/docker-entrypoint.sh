#!/usr/bin/env bash
set -euo pipefail

cd /var/www/html

mkdir -p \
  /var/www/html/storage/app/public/products \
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

# Support Fly.io release_command (e.g. `php artisan migrate --force`) or one-off CLI commands
if [ "$#" -gt 0 ]; then
  exec "$@"
fi

PORT="${PORT:-8080}"
sed -ri -e "s/^Listen [0-9]+/Listen ${PORT}/g" /etc/apache2/ports.conf || true
sed -ri -e "s/<VirtualHost \*:[0-9]+>/<VirtualHost *:${PORT}>/g" /etc/apache2/sites-available/000-default.conf || true

php artisan config:cache || true
php artisan route:cache || true
php artisan view:cache || true

exec apache2-foreground
