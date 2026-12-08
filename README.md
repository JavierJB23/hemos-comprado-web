# Hemos Comprado · aplicación web estática (BLOCK 04D BUILD 01)

Este repositorio es independiente del programa Windows. Contiene únicamente interfaz pública, iconos autorizados, código de caché y pruebas con datos sintéticos. No subir recetas, listas, tokens, archivos privados, SQLite ni el proyecto Windows. La fuente Nunito Sans se descarga desde su proyecto oficial durante el workflow; su licencia está incluida.

En Settings → Pages, seleccionar **GitHub Actions**. Ejecutar Actions → Publicar Hemos Comprado → Run workflow (rama main). El workflow construye el sitio, ejecuta las pruebas de modelo y navegador, y solo publica los recursos estáticos permitidos. Copiar la URL HTTPS publicada, con barra final, en Hemos Comido (Configurar móvil). No usar la URL de GitHub del repositorio.

La aplicación usa IndexedDB para datos y Cache Storage + Service Worker para recursos. No realiza peticiones para enviar datos personales. Al cambiar recursos estáticos, incrementar VERSION en sw.js. La actualización debe conservar el nombre de la base de datos y el esquema compatible. Los tests del navegador de escritorio no sustituyen la prueba real en iPhone instalado en pantalla de inicio y en modo avión.
