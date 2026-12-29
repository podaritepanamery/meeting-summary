#!/usr/bin/env bash
# Выкладка на Vercel одной командой: npm run deploy
#
# Что делает:
#   1. Берёт ANTHROPIC_API_KEY из .env.local и передаёт его в Vercel напрямую. На экран ключ не выводится.
#   2. Входит в Vercel, если вход ещё не выполнен (откроется браузер, подтвердите вход сами).
#   3. Создаёт или подключает проект Vercel и выкладывает приложение в production.
#
# В .env.local должен лежать настоящий ключ, а не значение для заглушки.
set -euo pipefail

cd "$(dirname "$0")/.."

PROJECT_NAME="${VERCEL_PROJECT_NAME:-meeting-summary}"
ENV_FILE=".env.local"

if [ ! -f "$ENV_FILE" ]; then
  echo "Нет файла $ENV_FILE. Скопируйте .env.example в .env.local и впишите ANTHROPIC_API_KEY." >&2
  exit 1
fi

# Читаем значение, снимая кавычки и пробелы по краям
KEY="$(grep -E '^ANTHROPIC_API_KEY=' "$ENV_FILE" | head -n 1 | cut -d= -f2- | sed -E "s/^[[:space:]\"']+//; s/[[:space:]\"']+$//")"

if [ -z "$KEY" ] || [ "$KEY" = "test" ] || [ "$KEY" = "test-key-for-mock" ]; then
  echo "В $ENV_FILE нет настоящего ключа ANTHROPIC_API_KEY (пусто или значение для заглушки)." >&2
  exit 1
fi

if grep -qE '^ANTHROPIC_BASE_URL=' "$ENV_FILE"; then
  echo "Внимание: в $ENV_FILE задан ANTHROPIC_BASE_URL (адрес заглушки). В Vercel он не передаётся, но локально приложение ходит в заглушку." >&2
fi

# Установленный Vercel CLI, а если его нет, то разовый запуск через npx
if command -v vercel >/dev/null 2>&1; then
  VC=(vercel)
else
  VC=(npx --yes vercel)
fi

echo "1/4 Проверяю вход в Vercel"
if ! WHOAMI="$("${VC[@]}" whoami 2>&1)"; then
  echo "Вход не найден. Ответ Vercel CLI:" >&2
  printf '%s\n' "$WHOAMI" | tail -n 3 >&2
  "${VC[@]}" login
fi

if [ -f .vercel/project.json ]; then
  echo "2/4 Проект уже подключён"
else
  echo "2/4 Подключаю проект «${PROJECT_NAME}»"
  # Создаём проект, если его ещё нет. Ошибка «уже существует» не мешает
  "${VC[@]}" project create "${PROJECT_NAME}" >/dev/null 2>&1 || true
  "${VC[@]}" link --yes --project "${PROJECT_NAME}"
fi

echo "3/4 Передаю ключ в Vercel (значение не показывается)"
printf '%s' "${KEY}" | "${VC[@]}" env add ANTHROPIC_API_KEY --environment production --force --sensitive --yes >/dev/null

echo "4/4 Выкладываю в production"
"${VC[@]}" deploy --prod --yes

echo
echo "Готово. Откройте адрес выше в приватном окне и пройдите три примера."
