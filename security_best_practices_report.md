# OpenCreativity · Privacidad de las imágenes

## Resumen

La descarga normal de archivos y el catálogo requieren una sesión de administrador. Los proveedores y los clientes MCP pueden recibir copias o enlaces temporales según la configuración. Las carpetas organizan las imágenes dentro de la misma cuenta. No aíslan administradores entre empresas.

## Controles y riesgos

### 01 · Alta · Borrado y dependencias

Eliminar un resultado quita el archivo del almacenamiento de la aplicación, su URL y sus datos en el historial. Se conservan los índices de los demás resultados del lote. Al eliminar el último resultado, se elimina la tarea. Ambas rutas de borrado utilizan la misma operación. Los archivos compartidos por ruta siguen disponibles para sus otros propietarios.

Las ediciones y los documentos guardados que aún necesitan la imagen se enlazan a una referencia privada independiente. Esta no conserva el permiso MCP del resultado original. Las referencias internas que se quedan sin consumidores al eliminar la última generación dependiente también se eliminan. Las fotos subidas, recursos de marca y copias de workflows tienen vida independiente. Quitar un chat no elimina sus imágenes.

El cambio se aplica a operaciones nuevas. No purga restos históricos ni garantiza la retirada de archivos ya descargados, respaldos o copias en proveedores. Si se interrumpe una operación o falla la persistencia, revisar el estado del almacenamiento antes de limpiar manualmente. La cola de escritura y las comprobaciones de uso coordinan las rutas de un mismo proceso de la aplicación.

Implementación en `src/lib/image-deletion.ts`, `src/lib/image-activity.ts` y `src/lib/task-store.ts`. Pruebas en `tests/image-deletion.test.ts`.

### 02 · Media · Distribución de referencias

Los enlaces firmados permiten a sus destinatarios acceder sin sesión mientras sigan vigentes. No se deben compartir con terceros ni registrar completos. La expiración de los enlaces es independiente de la retención de archivos. Revisar por separado las políticas de cada proveedor y las copias de seguridad.

Implementación en `src/lib/provider-input.ts`, `src/lib/mcp-runtime.ts` y `src/lib/api-security.ts`.

### 03 · Media · Indexación interna y buscadores

La biblioteca busca por metadatos de tareas y recursos. La vista de fotos subidas se alimenta de archivos vinculados y cargas identificadas. No enumera archivos huérfanos. El inventario de solo lectura `node scripts/image-storage-report.mjs` contrasta los nombres de archivos con el historial JSON local. Sus totales no equivalen a un registro de borrados. Si está activa la persistencia en base de datos, revisar también esa fuente.

El sitio emite `X-Robots-Tag` con `noindex, nofollow, noimageindex, noarchive, nosnippet`. El HTML también incluye las directivas de robots. Se retiró la publicación del sitemap. Los buscadores pueden leer la directiva en la página de entrada y se desaconseja el rastreo de la API privada. La [documentación de Google sobre noindex](https://developers.google.com/search/docs/crawling-indexing/block-indexing) explica por qué bloquear todo el rastreo podría impedir que se lea la directiva.

Estas directivas no conceden ni revocan acceso. Un buscador puede tardar en retirar una URL antigua y un rastreador que ignore las reglas puede conservar contenido público. Para verificar la retirada de una URL concreta se requiere acceso a las herramientas del buscador.

Implementación en `next.config.ts`, `src/app/[locale]/layout.tsx`, `src/app/robots.ts` y `src/app/sitemap.xml/route.ts`. Pruebas en `tests/no-index.test.ts`.
