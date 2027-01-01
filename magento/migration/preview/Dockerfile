# PHP for the preview (built once, with internet). The running preview has no internet at all.
FROM php:8.3-fpm
ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update -qq && apt-get install -y -qq mariadb-client libicu-dev libxslt1-dev libzip-dev libpng-dev libjpeg-dev libfreetype6-dev >/dev/null \
 && docker-php-ext-configure gd --with-freetype --with-jpeg >/dev/null \
 && docker-php-ext-install -j4 bcmath ftp intl pdo_mysql soap xsl zip gd sockets opcache >/dev/null \
 && printf 'memory_limit=2G\nmax_execution_time=1800\nupload_max_filesize=20M\npost_max_size=25M\n' > /usr/local/etc/php/conf.d/zz-kit.ini \
 && printf '[client]\nskip-ssl\n' > /root/.my.cnf \
 && rm -rf /var/lib/apt/lists/*
