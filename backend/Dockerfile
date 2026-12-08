FROM php:8.4-apache-bookworm AS production

RUN apt-get update && apt-get install -y --no-install-recommends libzip-dev libonig-dev \
    && docker-php-ext-install pdo_mysql mbstring zip opcache \
    && a2enmod rewrite \
    && rm -rf /var/lib/apt/lists/*
COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer
COPY docker-uploads.ini /usr/local/etc/php/conf.d/docker-uploads.ini
COPY apache.conf /etc/apache2/sites-available/000-default.conf
RUN sed -i 's/Listen 80/Listen 8000/' /etc/apache2/ports.conf
WORKDIR /var/www/html
COPY composer.json composer.lock ./
RUN --mount=type=cache,target=/tmp/composer-cache,sharing=locked \
    COMPOSER_CACHE_DIR=/tmp/composer-cache composer install \
    --no-dev --no-interaction --prefer-dist --no-progress --no-scripts --no-autoloader
COPY . .
RUN composer dump-autoload --no-dev --optimize
COPY docker-entrypoint.sh /usr/local/bin/hsmart-entrypoint
RUN sed -i 's/\r$//' /usr/local/bin/hsmart-entrypoint \
    && chmod +x /usr/local/bin/hsmart-entrypoint
EXPOSE 8000
ENTRYPOINT ["hsmart-entrypoint"]
CMD ["apache2-foreground"]
