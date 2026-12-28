# FITNESS — prototipo de app para personal trainer

Prototipo funcional hecho con Claude. Una sola página web (HTML + JavaScript), sin servidor ni base de datos. Publicada con GitHub + Vercel.

## Cuentas de demostración

| Usuario | Contraseña | Vista |
|---|---|---|
| `camila` | `fitness2026` | Cliente |
| `entrenador` | `fitness2026` | Entrenador |

Son cuentas de ejemplo escritas en el código: sirven para una demo, no para uso real.

## Qué incluye

**Cliente**
- Hoy: rutina asignada, series, racha, "Terminar entrenamiento" con celebración y nuevo récord.
- Entrenamiento guiado con cámara: cuenta repeticiones (flexiones, sentadillas) o tiempo (plancha fija), revisa la técnica y avisa con sonido (check = válida, golpe grave = repetir) y voz.
- Ejercicios: biblioteca de 13 ejercicios con ficha animada, pasos y consejos.
- Agenda: reserva de sesiones, presenciales o virtuales (enlace de videollamada).
- Progreso: racha, sesiones, récords, volumen, historial, series guiadas, evaluación (medidas y fotos) y 10 logros.
- Alimentación: comidas del día, agua y **foto de comida**: tomas una foto y la app estima las calorías (y proteína, carbohidratos y grasa) con inteligencia artificial. Se puede corregir el total antes de agregarlo, y el entrenador ve lo registrado.
- Pago de membresía manual: Yape, Plin, transferencia (cuenta y CCI) o efectivo, con comprobante.
- Chat con el entrenador, notificaciones (campana), avatar o foto de perfil, color de fondo y color de botones personalizables.

**Entrenador**
- Clientes: detalle, última sesión, esfuerzo y molestias reportadas, evaluación, alimentación, asignar rutina.
- Rutinas, Agenda (enlace de videollamada), Pagos (cobrado, por cobrar, confirmar o rechazar comprobantes, recordatorios) y Chat.

## Archivos

- `index.html`: la app completa (estado, vistas, estilos).
- `ejercicios.js`: biblioteca de ejercicios y figuras animadas.
- `guiado.js`: lógica del entrenamiento guiado (conteo, técnica y simulación).
- `avatars/`: 16 avatares.
- `api/calorias.js`: función de Vercel que envía la foto de comida a Claude (Anthropic) y devuelve la estimación. Necesita la variable `ANTHROPIC_API_KEY` en Vercel; sin ella la app muestra un aviso y un ejemplo.

## Cómo se publica

1. Cambiar los archivos en la rama `main` de este repositorio.
2. Vercel detecta el cambio y publica la nueva versión en uno o dos minutos.

## Cuentas reales (Supabase)

- `config.js` tiene la dirección y la clave pública de Supabase. Con los campos vacíos la app es una demostración con las cuentas de ejemplo. `api/calorias.js` lleva los mismos dos valores.
- `supabase/esquema.sql` crea las tablas y los permisos: cada cliente ve solo lo suyo y el entrenador ve a todos.
- `nube.js` maneja el ingreso, la sincronización y los envíos pendientes cuando no hay internet.
- Nadie se registra sin código. El entrenador usa uno de `invitacion_entrenador`; al agregar un cliente se genera el suyo, de un solo uso.
- `sw.js` guarda la última versión de la app para abrirla sin internet.

## App para Android

- `fitness.apk`: la app para Android, lista para descargar e instalar.
- `android/`: código de la app para Android, `construir.sh` (genera el APK) y `probar.sh` (lo prueba en un Android virtual).
- Descarga: `/fitness.apk` en la dirección publicada. Al abrirla, Android pide permitir la instalación desde el navegador.
- Con internet muestra siempre la última versión publicada en Vercel, así que los cambios de la web no requieren un APK nuevo. Sin internet, o si el sitio publicado pide iniciar sesión en Vercel, usa la copia incluida.
- Solo hay que generar otro APK si cambia la carpeta `android/`. Se debe firmar con la misma llave, que no está en este repositorio, y con un número `VERSION` mayor.
- No funciona en iPhone. Ahí se abre la web en Safari y se usa Compartir → Agregar a inicio.

## Límites actuales

- Los datos (clientes, pagos, logros, mediciones) son de ejemplo y se guardan solo en el navegador de cada dispositivo (`localStorage`, clave `pt-proto3`). Lo que hace la cliente no lo ve el entrenador desde otro celular.
- Las notificaciones son avisos dentro de la app, no llegan al celular con la app cerrada.
- No se cobra dentro de la app: el pago es manual y lo confirma el entrenador.
- El entrenamiento guiado usa MediaPipe, que se descarga de internet la primera vez. El video se procesa en el dispositivo y no se envía ni se graba. Los umbrales de técnica son aproximados y no se probaron con una persona real. Hay un botón de simulación para probar sin cámara.
- La foto de comida se envía al servicio de Anthropic para analizarla (no se guarda allí para entrenar). En la app solo queda una miniatura en el dispositivo. La estimación es aproximada. Cualquiera con el enlace podría usar la función, así que conviene poner un límite de gasto en la consola de Anthropic.
- Números de Yape y Plin, banco, cuenta, CCI y enlace de videollamada son de ejemplo.

## Siguientes pasos sugeridos

1. Poner los datos reales del entrenador y su marca.
2. Probar el entrenamiento guiado con una persona real y ajustar la sensibilidad.
3. Servidor con base de datos y cuentas reales (datos compartidos, notificaciones al celular, contraseñas seguras).
4. Nuevas ideas: encuesta de satisfacción semanal, más ejercicios en el conteo guiado, planes y precios editables.

## Diseño

Existe un lienzo de diseño en Claude (artefacto "Prototipo app Personal Trainer") con las pantallas ilustradas.
