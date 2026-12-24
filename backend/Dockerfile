# ==============================================================================
# Production Dockerfile for SA.TUANG COFFEE Backend (Laravel 12 · PHP 8.3 + Apache)
# Build context: repository root (via fly.toml)
# ==============================================================================

FROM php:8.3-apache-bookworm

WORKDIR /var/www/html

RUN apt-get update && apt-get install -y --no-install-recommends \
    libpq-dev \
    libsqlite3-dev \
    libpng-dev \
    libjpeg62-turbo-dev \
    libfreetype6-dev \
    libwebp-dev \
    libzip-dev \
    libonig-dev \
    libxml2-dev \
    zip \
    unzip \
    git \
    curl \
    && docker-php-ext-configure gd --with-freetype --with-jpeg --with-webp \
    && docker-php-ext-install -j"$(nproc)" pdo pdo_pgsql pdo_sqlite pgsql gd zip bcmath mbstring xml opcache \
    && apt-get clean \
    && rm -rf /var/lib/apt/lists/*

# Enable Apache rewrite & headers (headers allow CORS on /storage/* for canvas image cropper)
RUN a2enmod rewrite headers \
    && printf "upload_max_filesize = 12M\npost_max_size = 16M\nmemory_limit = 256M\nmax_execution_time = 60\n" > /usr/local/etc/php/conf.d/uploads.ini

ENV APACHE_DOCUMENT_ROOT=/var/www/html/public
RUN sed -ri -e 's!/var/www/html!${APACHE_DOCUMENT_ROOT}!g' /etc/apache2/sites-available/*.conf \
    && sed -ri -e 's!/var/www/!${APACHE_DOCUMENT_ROOT}!g' /etc/apache2/apache2.conf /etc/apache2/conf-available/*.conf

RUN printf '<Directory /var/www/html/public>\n    Options -Indexes +FollowSymLinks\n    AllowOverride All\n    Require all granted\n</Directory>\n<LocationMatch "^/storage/">\n    Header always set Access-Control-Allow-Origin "*"\n    Header always set Access-Control-Allow-Methods "GET, HEAD, OPTIONS"\n</LocationMatch>\n' >> /etc/apache2/apache2.conf

COPY --from=composer:2 /usr/bin/composer /usr/bin/composer

COPY backend/ /var/www/html/

RUN rm -f /var/www/html/bootstrap/cache/*.php \
    && composer install --no-dev --optimize-autoloader --no-interaction --prefer-dist

RUN rm -f /var/www/html/public/storage \
    && mkdir -p /var/www/html/storage/app/public/products \
    && chown -R www-data:www-data /var/www/html/storage /var/www/html/bootstrap/cache /var/www/html/database \
    && chmod -R 775 /var/www/html/storage /var/www/html/bootstrap/cache /var/www/html/database

COPY backend/docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN chmod +x /usr/local/bin/docker-entrypoint.sh

EXPOSE 8080

ENTRYPOINT ["docker-entrypoint.sh"]
