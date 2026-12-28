#!/usr/bin/env bash
# Instala fitness.apk en el Android conectado y comprueba que abre, con internet y sin internet.
set -uo pipefail
APP=com.fitness.entrenador
mkdir -p pantallas
fallo() { echo "::error::$1"; adb logcat -d | grep -E 'FITNESS|AndroidRuntime|chromium' | tail -40; exit 1; }
abrir() { # nombre, copia esperada
  adb shell am force-stop $APP; adb logcat -c
  adb shell am start -W -n $APP/.MainActivity || fallo "$1: no abrió"
  L=""
  for _ in $(seq 40); do
    L=$(adb logcat -d -s FITNESS:I | grep 'pantalla=true' | tail -1); [ -n "$L" ] && break; sleep 1
  done
  sleep 2; adb exec-out screencap -p > "pantallas/$1.png"
  [ -n "$L" ] || fallo "$1: la pantalla quedó vacía"
  adb shell pidof $APP >/dev/null || fallo "$1: la app se cerró"
  echo "::notice::$1: ${L#*: }"
  [ -z "$2" ] || echo "$L" | grep -q "copia=$2" || fallo "$1: se esperaba copia=$2"
}
SITIO=https://fitness-app-omega-silk.vercel.app/
R=$(curl -s -o /dev/null -m 20 -w '%{http_code} %{redirect_url}' "$SITIO")
echo "::notice::sitio publicado: ${R%%\?*}"
echo "::notice::es la app FITNESS: $(curl -sL -m 20 "$SITIO" | grep -c '<title>FITNESS')"
echo "::notice::foto de comida (400 = lista, 503 = falta la clave): $(curl -s -o /dev/null -m 20 -w '%{http_code}' -X POST -H 'Content-Type: application/json' -d '{}' "${SITIO}api/calorias")"
case "$R" in 200*) COPIA=false ;; *) COPIA=true; echo "::warning::El sitio no es público: la app usará la copia incluida" ;; esac
adb install -r fitness.apk || fallo "no se instaló"
abrir con-internet $COPIA
adb shell svc wifi disable; adb shell svc data disable; sleep 6
abrir sin-internet true
adb logcat -d | grep -A3 'FATAL EXCEPTION' | grep -q $APP && fallo "la app falló"
echo "::notice::APK instalado y abierto con y sin internet"
