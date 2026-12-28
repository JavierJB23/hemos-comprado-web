# BLOCK 13 FIX01 — móvil
Aplicar REPLACEMENT_FILES sobre BLOCK13 BUILD01, incluidas rutas .github. Mantener el origen Pages, IndexedDB y app instalada. Actions > Publicar Hemos Comprado > Run workflow, main, publish desactivado; verificar todos los tests y solo tras autorización expresa publicar. Cerrar y reabrir conectados; nueva caché 13-fix01. HCM1 v4 y JSON nuevos representan 0–10. V1/v2/v3 y JSON históricos siguen funcionando. No reinstalar ni borrar el almacenamiento. Los tres menús y consulta offline permanecen. Probar ambos teléfonos antes de STABLE.
Documentación histórica:

# Hemos Comprado · aplicación web estática (BLOCK 04D FIX01 · QR único)

Este repositorio es independiente del programa Windows. Contiene únicamente interfaz pública, iconos autorizados, código de caché y pruebas con datos sintéticos. No subir recetas, listas, tokens, archivos privados, SQLite ni el proyecto Windows. La fuente Nunito Sans se descarga desde su proyecto oficial durante el workflow; su licencia está incluida.

En Settings → Pages, seleccionar **GitHub Actions**. Ejecutar Actions → Publicar Hemos Comprado → Run workflow (rama main). El workflow construye el sitio, ejecuta las pruebas de modelo y navegador, y solo publica los recursos estáticos permitidos. Instalar desde la URL HTTPS publicada. El programa Windows no necesita configurar una dirección web para enviar la compra.

La aplicación usa IndexedDB para datos y Cache Storage + Service Worker para recursos. No realiza peticiones para enviar datos personales. Al cambiar recursos estáticos, incrementar VERSION en sw.js. La actualización debe conservar el nombre de la base de datos y el esquema compatible. Los tests del navegador de escritorio no sustituyen la prueba real en iPhone instalado en pantalla de inicio y en modo avión.

## BLOCK 04D FIX01
Menú principal y detalle independientes, eliminación por gesto con confirmación, lector QR óptico HCQ2 estático (HCQ1 solo para compatibilidad) (ver PROTOCOL.md). Se mantiene el mismo origen, manifest, IndexedDB y estructura de registros. No borrar datos ni reinstalar. El workflow incorpora jsQR 1.4.0 y su licencia Apache-2.0 a los recursos estáticos durante el despliegue. Ninguna descarga en tiempo de escaneo. La PWA no publica ni envía listas al servidor. En iOS actualizado, cerrar todas las ventanas de la PWA y Safari, abrir de nuevo conectado a Internet; comprobar Opciones > Versión 04D FIX01 · QR único. Si persiste la versión anterior, cerrar/reabrir de nuevo; nunca borrar los datos. Mantener una copia de respaldo de cada lista importante antes de actualizar.

## BLOCK 11 FIX01 — HEMOS COMIDO MÓVIL
Sobre BUILD01 publicado (e8456fad0bcbd0123ab4e62dfc306205ce62f960). Misma identidad de instalación e IndexedDB v2. Menú, Almacenado y Compra conservados. Compra recupera IMPORTAR LISTA y las listas guardadas. HEMOS ACTUALIZADO permite ESCANEAR QR (HCS1 directo o HCD1 óptico), e importar archivo de respaldo. Ver PROTOCOL_MOBILE_SNAPSHOT.md. No se publican datos ni tokens. La compatibilidad real iOS está pendiente: primero Actions → Publicar Hemos Comprado → Run workflow, main, publish desactivado; tras superar pruebas y autorización expresa, ejecutar con publish activado. Respaldar listas antes, no borrar datos ni reinstalar.

## BLOCK 11 FIX02 — candidato HCM1
Un único QR de consulta con títulos, stock y compra; sin fichas ni red en HCM1. El Service Worker y la interfaz usan 11-fix02. IndexedDB v2 y manifest permanecen iguales. Las muestras que superan capacidad M no se convierten en varios QR: no hay ruta de red definitiva, solo diagnóstico/recuperación. Workflow publish=false por defecto. Las pruebas nuevas de navegador usan jsQR real y el checkpoint histórico exacto FIX01; requieren ejecución en GitHub. Ver PROTOCOL_MOBILE_COMPACT.md.

## BLOCK 11 FIX03 — pulido visual final (candidato)
Cabecera de menú con un único rango completo; sin etiqueta técnica visible. Caché 11-fix03, mismo HCM1 e IndexedDB v2. Validar primero con publish=false.

## BLOCK 12 BUILD01 — candidato
Tres pestañas; en HEMOS ALMACENADO, raciones de solo consulta y bloque de ingredientes consecutivo. HCM1 v2 compacto y lectura de HCM1 v1, mismo transporte y límite. Conserva IndexedDB v2, el manifiesto y marcas de compra. Actualizar primero la PWA: workflow publish=false para validar, publish=true solo cuando se autorice. Cerrar y reabrir conectada, sin borrar datos ni reinstalar. El identificador de caché es 12-build01 (interno, no se muestra en interfaz). Probar con ambos PC actualizados y QR en iPhone físico.


## BLOCK 13 BUILD01 — HEMOS COMIDO MÓVIL
Mantener el mismo repositorio/origen y app instalada. Copiar REPLACEMENT_FILES sobre la raíz, también .github/workflows/pages.yml, sin borrar datos ni archivos. Actions > Publicar Hemos Comprado > Run workflow, main, publish desactivado; comprobar todos los tests. Solo con autorización expresa repetir con publish activado. Cerrar y reabrir ambas PWA conectadas hasta que Opciones muestre 13-build01. Mantener respaldos de las listas importantes, no reinstalar ni limpiar Safari/IndexedDB. Escanear los HCM1 v3 emitidos por PC: Menú, Almacenado (raciones 0/1/2 e ingredientes) y Compra. Solo lectura; no se transfiere el inventario privado ni se modifica el freezer. QR v1/v2 y JSON antiguos conservan significado; los v3 requieren PWA nueva. Probar escaneo real, consulta offline y persistencia en cada iPhone. No publicar desde Diseño ni declarar STABLE.
