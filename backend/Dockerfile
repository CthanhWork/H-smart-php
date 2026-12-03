FROM php:8.4-cli-alpine AS php-base

RUN apk add --no-cache libzip oniguruma \
    && apk add --no-cache --virtual .php-build-deps $PHPIZE_DEPS libzip-dev oniguruma-dev \
    && docker-php-ext-install pdo_mysql mbstring zip \
    && apk del .php-build-deps

COPY --from=composer:2 /usr/bin/composer /usr/local/bin/composer
COPY docker-uploads.ini /usr/local/etc/php/conf.d/docker-uploads.ini

WORKDIR /var/www/html

FROM php-base AS development

COPY composer.json composer.lock ./
RUN --mount=type=cache,target=/tmp/composer-cache,sharing=locked \
    COMPOSER_CACHE_DIR=/tmp/composer-cache composer install \
    --no-interaction --prefer-dist --no-progress --no-scripts --no-autoloader

COPY . .
RUN composer dump-autoload --optimize

COPY docker-entrypoint.sh /usr/local/bin/hsmart-entrypoint
RUN chmod +x /usr/local/bin/hsmart-entrypoint

EXPOSE 8000
ENTRYPOINT ["hsmart-entrypoint"]
CMD ["php", "artisan", "serve", "--host=0.0.0.0", "--port=8000", "--no-reload"]

FROM php-base AS production

COPY composer.json composer.lock ./
RUN --mount=type=cache,target=/tmp/composer-cache,sharing=locked \
    COMPOSER_CACHE_DIR=/tmp/composer-cache composer install \
    --no-dev --no-interaction --prefer-dist --no-progress --no-scripts --no-autoloader

COPY . .
RUN composer dump-autoload --no-dev --optimize

COPY docker-entrypoint.sh /usr/local/bin/hsmart-entrypoint
RUN chmod +x /usr/local/bin/hsmart-entrypoint

EXPOSE 8000
ENTRYPOINT ["hsmart-entrypoint"]
CMD ["php", "artisan", "serve", "--host=0.0.0.0", "--port=8000", "--no-reload"]
