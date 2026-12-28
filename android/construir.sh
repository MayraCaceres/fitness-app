#!/usr/bin/env bash
# Genera fitness.apk en la raíz del repositorio.
# Requisitos (Ubuntu): apt-get install aapt apksigner zipalign dalvik-exchange, y Java.
# Variables: LLAVE (archivo de firma) y CLAVE (su contraseña). VERSION es opcional.
# IMPORTANTE: usar siempre la misma llave; si cambia, Android no deja actualizar la app.
set -euo pipefail
: "${LLAVE:?Falta LLAVE (archivo de firma)}" "${CLAVE:?Falta CLAVE}"
export CLAVE
RAIZ=$(cd "$(dirname "$0")/.." && pwd)
VERSION=${VERSION:-1}
MARCO=14-robolectric-10818077
SHA1=94b1490a891e9be559aa35c87cd8a0c163f32d83
JAR=${ANDROID_JAR:-$HOME/.cache/fitness-android/android-all-$MARCO.jar}
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
if [ ! -f "$JAR" ]; then
  mkdir -p "$(dirname "$JAR")"
  curl -sSfL -o "$JAR.tmp" "https://maven-central.storage-download.googleapis.com/maven2/org/robolectric/android-all/$MARCO/android-all-$MARCO.jar"
  echo "$SHA1  $JAR.tmp" | sha1sum -c - >/dev/null
  mv "$JAR.tmp" "$JAR"
fi
# Copia de la app para usarla sin internet
mkdir -p "$T/assets/www" "$T/clases"
cp -r "$RAIZ"/{index.html,config.js,nube.js,sw.js,ejercicios.js,guiado.js,avatars} "$T/assets/www/"
javac -nowarn -Xlint:-options -encoding UTF-8 --release 8 -classpath "$JAR" -d "$T/clases" \
  $(find "$RAIZ/android/src" -name '*.java')
dalvik-exchange --dex --min-sdk-version=24 --output="$T/classes.dex" "$T/clases"
aapt package -f -M "$RAIZ/android/AndroidManifest.xml" -S "$RAIZ/android/res" -A "$T/assets" -I "$JAR" \
  --min-sdk-version 24 --target-sdk-version 34 --version-code "$VERSION" --version-name "1.$VERSION" -F "$T/a.apk"
(cd "$T" && aapt add a.apk classes.dex >/dev/null)
zipalign -f 4 "$T/a.apk" "$T/b.apk"
apksigner sign --ks "$LLAVE" --ks-pass env:CLAVE --out "$T/c.apk" "$T/b.apk"
apksigner verify --min-sdk-version 24 "$T/c.apk"
mv "$T/c.apk" "$RAIZ/fitness.apk"
echo "Listo: $RAIZ/fitness.apk"
