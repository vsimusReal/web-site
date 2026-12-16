# NODUS на Debian

Сборка для нового сервера с Docker Engine, Docker Compose v2 с поддержкой --wait и Python 3. Go и Node.js устанавливаются при сборке в Docker. Используй учётную запись с доступом к Docker. Все команды ниже запускаются из папки распакованного проекта.

## До запуска

1. Создай DNS-запись A для своего домена или поддомена на IPv4 VPS. Если есть AAAA, она должна вести на работающий IPv6 этого VPS.
2. Разреши входящие TCP 80 и 443 в панели хостинга и сетевом экране. Для Gmail нужен исходящий TCP 465. Проверь, что 80 и 443 свободны. Если на них уже работают nginx, Apache или другой прокси, не останавливай чужие сайты. Для такого случая см. ниже.
3. Проверь окружение.

    docker info
    docker compose version
    python3 --version
    sudo ss -ltnp | grep -E ":(80|443) "

## Настройка

    sh deploy/start.sh init
    nano .env.server

Скрипт один раз создаёт ключи и пароли. Заполни последние три строки без кавычек, пробелов и угловых скобок.

    DOMAIN=nodus.example.org
    GMAIL_ADDRESS=sender@gmail.com
    GMAIL_APP_PASSWORD=пароль_приложения_без_пробелов

Укажи реальный домен без https:// и пути. Используй пароль приложения Google. Сохрани в nano через Ctrl+O, Enter и Ctrl+X. Храни .env.server отдельно от Git. Сохрани его резервную копию для доступа к существующим томам.

## Запуск

    sh deploy/start.sh

Первый запуск собирает образы, включая PyTorch, и применяет шесть миграций на новом томе PostgreSQL. Следующие запуски сохраняют данные. Для новых миграций после обновлений понадобится отдельное применение. Открой сайт по HTTPS и проверь /api/db-health. Если сертификат ещё выпускается, проверь логи web. Протестируй регистрацию на своей почте.

## Управление

    docker compose --env-file .env.server -f compose.server.yml ps
    docker compose --env-file .env.server -f compose.server.yml logs --tail=80 web api mail
    docker compose --env-file .env.server -f compose.server.yml stop
    docker compose --env-file .env.server -f compose.server.yml start

При изменении настроек снова выполни sh deploy/start.sh. Данные живут в томах database, files и certificates проекта nodus-server. Удаление томов через down -v уничтожает данные. Для резервной копии нужны база, объекты из files и защищённая копия .env.server.

## Если порты уже заняты действующим reverse proxy

До запуска замени у web в compose.server.yml значение SITE_ADDRESS на ":80", а обе строки списка ports на одну строку с отступом шесть пробелов и значением - "127.0.0.1:8181:80". Проверь, что 8181 свободен. Настрой существующий прокси на http://127.0.0.1:8181 для всего домена, включая /api/. Сертификат в этом варианте обслуживает внешний прокси. До настройки доверия к IP этого прокси лимиты входа будут общими для его клиентов.
