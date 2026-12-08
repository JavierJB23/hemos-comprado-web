# Hemos Comprado · aplicación web estática (BLOCK 04D BUILD 01)

Este repositorio es independiente del programa Windows. Contiene únicamente interfaz pública, iconos autorizados, código de caché y pruebas con datos sintéticos. No subir recetas, listas, tokens, archivos privados, SQLite ni el proyecto Windows. La fuente Nunito Sans se descarga desde su proyecto oficial durante el workflow; su licencia está incluida.

En Settings → Pages, seleccionar **GitHub Actions**. Ejecutar Actions → Publicar Hemos Comprado → Run workflow (rama main). El workflow construye el sitio, ejecuta las pruebas de modelo y navegador, y solo publica los recursos estáticos permitidos. Copiar la URL HTTPS publicada, con barra final, en Hemos Comido (Configurar móvil). No usar la URL de GitHub del repositorio.

La aplicación usa IndexedDB para datos y Cache Storage + Service Worker para recursos. No realiza peticiones para enviar datos personales. Al cambiar recursos estáticos, incrementar VERSION en sw.js. La actualización debe conservar el nombre de la base de datos y el esquema compatible. Los tests del navegador de escritorio no sustituyen la prueba real en iPhone instalado en pantalla de inicio y en modo avión.

## BLOCK 04D FIX01
Menú principal y detalle independientes, eliminación por gesto con confirmación, lector QR óptico HCQ1 (ver PROTOCOL.md). Se mantiene el mismo origen, manifest, IndexedDB y estructura de registros. No borrar datos ni reinstalar. El workflow incorpora jsQR 1.4.0 y su licencia Apache-2.0 a los recursos estáticos durante el despliegue. Ninguna descarga en tiempo de escaneo. La PWA no publica ni envía listas al servidor. En iOS actualizado, cerrar todas las ventanas de la PWA y Safari, abrir de nuevo conectado a Internet; comprobar Opciones > Versión 04D FIX01. Si persiste la versión anterior, cerrar/reabrir de nuevo; nunca borrar los datos. Mantener una copia de respaldo de cada lista importante antes de actualizar.
