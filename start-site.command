#!/bin/sh
# Double-clic (macOS) : construit et lance le site vitrine de Browsy avec Docker, puis ouvre le navigateur.
cd "$(dirname "$0")" || exit 1
PORT="${BROWSY_SITE_PORT:-8095}"
if ! docker info >/dev/null 2>&1; then
  echo "Docker ne répond pas : lance Docker Desktop puis recommence."
  read -r _
  exit 1
fi
echo "Démarrage du site de Browsy (le premier build prend une ou deux minutes)…"
if BROWSY_SITE_PORT="$PORT" docker compose up -d --build --wait; then
  echo "Le site tourne sur http://localhost:$PORT (arrêt : docker compose down)"
  open "http://localhost:$PORT"
else
  echo "Le démarrage a échoué. Journal : docker compose logs"
  read -r _
fi
