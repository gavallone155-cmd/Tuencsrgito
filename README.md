# Tu Encarguito USA — entrega independiente

Código editable de la tienda de Valera. Incluye el catálogo de 803 productos, 915 archivos de imagen optimizados, carrito, chat, administración, inventario, POS, comprobantes, clientes, encargos, créditos, abonos, gastos, reportes, Encarguito AI (consultas automáticas basadas en datos reales), grupos privados y roles. No requiere cuenta ni dominio de ChatGPT.

## Publicar actualizaciones desde GitHub

En **Settings → Environments → produccion**, configura una vez el secreto `CLOUDFLARE_API_TOKEN` con permiso para publicar en el Worker `tu-encarguito` y leer el esquema de su base D1 y la variable `CLOUDFLARE_ACCOUNT_ID` de la cuenta que aloja `www.tuencargito.com`. Guarda el token únicamente como secreto de Actions.

El flujo **Publicar Tu Encarguito** prueba y publica los cambios de `produccion`. Sube las actualizaciones de la tienda a esa rama. Para lanzar el flujo manualmente, abre **Actions → Publicar Tu Encarguito → Run workflow** y selecciona `produccion`. El proceso verifica el dominio, conserva la conexión D1 y las credenciales de producción y publica el código y los archivos de la tienda. Aplica `0007_online_store.sql` en la D1 existente antes de habilitar este despliegue. Aplica por separado las migraciones D1 si una actualización futura cambia el esquema.

## Despliegue asistido

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/gavallone155-cmd/Tuencsrgito)

Cloudflare permite crear el servicio y su base D1 a partir del repositorio. Inicia sesión con la cuenta propietaria, selecciona un repositorio de destino privado (el asistente puede crear una copia), revisa los valores de propietario y administradora y configura los dos secretos de ejecución con valores aleatorios y privados. El comando de despliegue aplica las migraciones; nunca publiques los datos privados ni los secretos en Git. El repositorio declara los dominios personalizados tuencargito.com y www.tuencargito.com para el Worker de producción. Cloudflare debe tener el dominio activo en la misma cuenta propietaria; verifica que la URL del sitio y HTTPS funcionan después del despliegue. Para conservar el repositorio existente, también puedes importarlo directamente en Workers & Pages y aprovisionar la base D1 en esa cuenta.

### Fotos originales del catálogo

La compilación incorpora automáticamente 862 fotos grandes de `worker/originals` y las 47 vistas de producto de `worker/photos`. Hay 801 productos con foto y dos fichas con imagen provisional porque no tienen foto de origen. El catálogo carga miniaturas y las fichas permiten ampliar las fotos. Para sustituir archivos durante una compilación concreta, se puede apuntar `TUENCARGUITO_FOTOS_ORIGINALES` a una carpeta de WebP con los mismos nombres. Es opcional.

## Puesta en producción en la cuenta de Cloudflare del propietario

1. Conserva el sitio anterior sin cambios hasta verificar esta aplicación en su URL de prueba.
2. Instala Node.js 24 y ejecuta `npm install`, `npm test`. El comando prueba con SQLite temporal y no toca la base real.
3. En Cloudflare, crea una base D1 `tu-encarguito-db`. Usa su ID. CLI: `npx wrangler login` y `npx wrangler d1 create tu-encarguito-db`. El inicio de sesión y las credenciales se introducen en la cuenta del propietario, no en el repositorio.
4. Copia `wrangler.template.json` como `wrangler.local.json`, cambia el ID, el correo del propietario y el de la administradora general, o configura las variables de compilación `ENCARGUITO_D1_ID`, `ENCARGUITO_OWNER_EMAIL` y `ENCARGUITO_ADMIN_EMAIL`, y ejecuta `npm run configure`.
5. Ejecuta `npm run deploy:cloudflare` con las variables privadas de configuración, o utiliza el botón de despliegue asistido. Las migraciones se aplican antes del despliegue. Para GitHub, carga SOLO el contenido de esta carpeta; se recomienda mantener el repositorio privado aunque el código no contiene credenciales (sin archivos de respaldo, secretos, dist o node_modules). En Workers & Pages, importa ese repositorio, nombre del Worker `tu-encarguito`, rama `main`, comando de despliegue `npm run deploy:cloudflare`, y configura las tres variables de compilación anteriores. La cuenta de Cloudflare debe autorizar el despliegue y las migraciones D1. No se requiere guardar tokens de despliegue en Git.
6. Configura dos secretos de ejecución distintos: `AUTH_PEPPER` (secreto aleatorio fuerte de 32 caracteres o más, permanente; guárdalo en un gestor seguro) y `SETUP_TOKEN` (código de instalación aleatorio de 32 caracteres o más, que se elimina después) (por ejemplo, generado localmente con un gestor de contraseñas). Configúralos mediante `npx wrangler secret put AUTH_PEPPER` y `npx wrangler secret put SETUP_TOKEN` o en el panel de Workers. No lo pongas en Git ni en mensajes. Abre la URL de prueba `/setup`, coloca tu correo de propietario, el código y una contraseña propia de mínimo 8 caracteres. Después de crear la cuenta, elimina `SETUP_TOKEN` del Worker. Inicia sesión por `/admin`; en Equipo, genera el enlace privado de activación de la administradora, válido 24 horas y de un solo uso. La administradora configura su propia contraseña. También puedes añadir empleados con roles.
7. Importa el respaldo de datos privado por separado, si corresponde, utilizando `npx wrangler d1 execute DB --remote --file RUTA_AL_RESPALDO.sql`. Antes del cambio definitivo, reconcilia los registros con la base anterior y aplica únicamente los datos nuevos. El código fuente no contiene datos de ventas ni clientes. No publiques el respaldo privado en Git.
8. Prueba el catálogo, inicio de sesión, permisos de propietario/encargada/cajera, pedidos, ventas, impresión, cobros y persistencia en la dirección workers.dev. Las contraseñas nunca se incluyen en la entrega.
9. Los dos dominios se declaran en `wrangler.jsonc` y `wrangler.template.json`. El sitio oficial es `https://www.tuencargito.com`. Cuando el dominio raíz está conectado al Worker, redirige a la misma ruta de www mediante HTTPS.
10. Sólo después de comprobar la nueva tienda y su base, retira el despliegue anterior con autorización. La configuración de cuentas y el respaldo de datos deben quedar en poder del propietario.

## Operación y alcance

- Los comprobantes son comerciales no fiscales, imprimibles en 58/80 mm, A4 y Carta. La emisión fiscal autorizada requiere integración adicional.
- La tasa de cambio de cada operación se introduce al recibir el pago. Los abonos de encargos y créditos se registran en referencia USD. Los cobros por abonos se incluyen en Caja; los saldos no se confunden con dinero recibido.
- El costo de adquisición y ganancias se restringen a la administración general. La factura comercial y el historial de una venta no contienen costos.
- Autenticación propia: contraseñas derivadas mediante PBKDF2-SHA256 de 100.000 iteraciones (límite del runtime Workers) con HMAC y secreto independiente de la base, sesión aleatoria con cookie segura, tokens de invitación de un solo uso, límites de intentos. No se confía en cabeceras de identidad externas. No hay servicio de recuperación por correo configurado; el dueño puede volver a generar invitaciones para el equipo. Guarda la contraseña propietaria en un gestor seguro.
- Las pruebas automatizadas locales cubren roles, catálogos, importes, créditos, abonos, informes y autenticación. La prueba del servidor desplegado y del acceso desde Venezuela está pendiente.
- El dominio y el alojamiento sólo se consideran migrados tras el despliegue real en Cloudflare y la validación del certificado.

## Acceso y ayuda

Configura la primera cuenta en `https://www.tuencargito.com/setup` con el correo exacto de STORE_OWNER y el código de instalación. Este formulario solo crea la primera cuenta de ese correo. Para activar una cuenta adicional, entra en Administración → Usuarios y roles y genera una invitación privada. Tanto STORE_OWNER como STORE_ADMIN representan propietarios con acceso completo. Para una encargada que deba atender chats sin ver márgenes, usa el rol Encargada del panel. No añadas su correo a STORE_ADMIN. El sonido opcional funciona con el panel abierto y visible.

La recuperación por correo es opcional. Para habilitarla, el propietario configura en Cloudflare el secreto RESEND_API_KEY de su servicio Resend y la variable ACCESS_FROM con un remitente de su dominio verificado. Sin estos valores se conservan la configuración inicial y las invitaciones manuales. El formulario en /recover solo envía correo a direcciones autorizadas en la tienda. Al activar el enlace se invalidan las sesiones anteriores de esa cuenta. El enlace vence en 30 minutos. Nunca guardes enlaces privados, contraseñas, ni secretos en GitHub.

## Catálogo y portada

Las fuentes de las 47 nuevas vistas se registran en worker/product-images.json. Las fotos anteriores siguen en las galerías. Las portadas guardadas por la tienda con enlaces propios tienen prioridad. Los dos videos en worker/media presentan distintos ángulos de los productos, se pueden pausar y respetan las preferencias de movimiento reducido. La felicitación de Año Nuevo se oculta el 11 de enero de 2027 a las 00:00 de Venezuela.
