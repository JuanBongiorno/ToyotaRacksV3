# Implementación de reposiciones por sector

## Preparación

1. Hacer una copia de seguridad de la planilla y del Apps Script actual. La hoja `RACKS` debe existir y sus columnas J y K deben estar libres, o tener los encabezados `ID reporte` y `Capacidad`.
2. Copiar el contenido de `AppsScript.gs` al proyecto Apps Script vinculado a esa misma planilla. Comprobar que `FOLDER_ID` corresponda a la carpeta de fotos.
3. Ejecutar `prepararSistema` desde el editor y autorizar los permisos. Se crean las hojas `SECTORES` y `CATALOGO_RACKS` si no existen; no se borran las reposiciones anteriores.
4. Los sectores pueden crearse desde la aplicación o en `SECTORES`, escribiendo uno por fila en la columna A, debajo del encabezado. Los nombres deben ser únicos, incluso si solo difieren en mayúsculas.
5. Implementar una nueva versión de la aplicación web de Apps Script y comprobar que la URL usada en `index.html` corresponda a esa implementación. Publicar la aplicación web con `fondo1.1.png` y `service-worker.js`. El QR general debe apuntar a la dirección publicada de la aplicación.
6. Abrir la aplicación con conexión en cada dispositivo para actualizar el catálogo y guardar los archivos necesarios antes de usarla sin señal.

Probar primero con una copia de la planilla y un rack de prueba. El backend debe actualizarse antes de publicar la nueva aplicación; esta última deja los nuevos reportes pendientes si no encuentra la versión requerida del servidor.

## Administración

- Los repartidores pueden agregar sectores desde la aplicación y registrar el número, ubicación y capacidad de un rack al cargar su primera reposición. El número debe ser único entre todos los sectores.
- `CATALOGO_RACKS` contiene `Número de rack`, `Sector`, `Ubicación` y `Capacidad`. Para mover un rack, cambiar su sector en esa hoja por uno existente en `SECTORES`; también se pueden corregir su ubicación y capacidad. No cambiar el número del rack, ya que identifica su historial.
- Usar formato de texto para los números de rack, especialmente si tienen ceros iniciales. `prepararSistema` lo configura al crear la hoja.
- Los reportes se guardan primero en el dispositivo y se envían en segundo plano mientras la aplicación está abierta. Se pueden cargar más reportes durante el envío; los pendientes se reintentan al abrir la aplicación o recuperar la conexión. Consultar el estado de sincronización antes de cerrar la aplicación y no borrar los datos del navegador mientras existan pendientes. Un cambio en la ficha de un rack mientras haya reportes pendientes puede requerir revisión del administrador.

## Resúmenes en la planilla

Se crea una pestaña de resumen por sector, sin reemplazar pestañas existentes. En la primera fila aparecen el nombre del sector, los bidones llenos entregados y los vacíos retirados durante el período elegido. La segunda fila muestra la cantidad actual de racks. Las fechas desde y hasta se editan en B3 y B4, ambas inclusive y con fondo celeste. Inicialmente se muestra desde el primer día del mes hasta el día de creación de la pestaña; para otro período, cambiar las fechas.

Debajo, desde la fila 9, aparece el detalle de las reposiciones del período, ordenadas de más reciente a más antigua: fecha y hora con fondo celeste, rack, sector y ubicación de la visita, capacidad total, entregados, retirados, operador, observaciones, enlace a la foto e ID del reporte. Estos datos se generan automáticamente; no editar esa tabla. Los totales y el detalle usan el mismo período.

Para actualizar pestañas de sectores ya creadas, copiar el nuevo `AppsScript.gs`, ejecutar `actualizarResumenes` y actualizar la implementación web con una nueva versión. Se conservan las fechas elegidas en B3 y B4 y los registros originales de `RACKS`; se reemplaza únicamente la vista generada de cada sector.

Los resúmenes se actualizan al sincronizar nuevas visitas y cuando se editan manualmente el catálogo, los sectores, los reportes o las fechas en la planilla. Suman únicamente las nuevas visitas con ID y capacidad. Al mover un rack, todas sus visitas nuevas se contabilizan en su sector actual. Los entregados son una aproximación y no una medición exacta del consumo.

Si un sector se elimina o renombra en la planilla, su pestaña anterior queda marcada como tal y no se borra automáticamente. Para renombrarlo, también hay que actualizar el sector de sus racks en `CATALOGO_RACKS`.

## Datos para el proyecto Toyota

Las nuevas visitas se agregan en `RACKS`, conservando las primeras nueve columnas existentes. La columna J contiene el ID único del reporte y la K, la capacidad al momento de la visita. La fecha es la registrada por el dispositivo al cargar el reporte, no la hora de sincronización.

Para mostrar el historial completo en el sector **actual** de un rack, el proyecto Toyota debe relacionar el número de rack de `RACKS` con `CATALOGO_RACKS` y filtrar por el sector actual del catálogo. Las columnas de sector y ubicación de cada visita mantienen lo que se registró ese día. Los reportes antiguos sin ID quedan en la planilla, pero no se incluyen en el alcance inicial de la nueva consulta.

El proyecto actual conserva el mecanismo de acceso existente. El inicio de sesión validado en el navegador no protege por sí solo el catálogo ni los reportes, y las fotos se comparten mediante enlace; hay que definir y aplicar controles de acceso antes de publicar información para Toyota.

## Pruebas locales

Con Node.js instalado: `node --test .\tests\frontend.test.cjs .\tests\apps-script.test.cjs`
