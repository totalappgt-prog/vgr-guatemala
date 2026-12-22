# VGR Guatemala — Tienda en línea

Tienda y landing page de **VGR Guatemala** para importación y venta directa de herramientas profesionales de barbería y belleza. Incluye catálogo, carrito, registro de pedidos, PDF profesional, correos transaccionales y panel administrativo autónomo.

- **Propietario:** Gabriel Paredes
- **Teléfono / WhatsApp:** +502 4209 5206
- **Correo provisional:** gabrielpalma1237@gmail.com
- **Moneda:** quetzales guatemaltecos (Q)

## Funcionalidad

### Tienda
- Landing con hero, productos destacados, categorías, beneficios, testimonios, mayoristas y preguntas frecuentes.
- Catálogo con búsqueda, filtros por categoría y orden por precio/novedad.
- Página de producto con hasta 3 fotos, carrusel con zoom, selector de colores, especificaciones, stock, WhatsApp y productos relacionados.
- Carrito persistente en el navegador y drawer lateral.
- Checkout con datos de contacto, entrega en capital/interior, departamento, municipio, NIT, notas y forma de pago.
- Registro de pedido con número consecutivo `VGR-AÑO-####`, token de consulta y página de confirmación.
- PDF profesional de una página con datos del cliente, entrega, productos, totales, pago y contacto.
- Correo automático al negocio y al cliente con el PDF adjunto.
- Páginas legales completas: términos, privacidad, cookies, derechos de autor, envíos, devoluciones, quiénes somos, mayoristas y FAQ.
- SEO: metadatos, Open Graph, JSON-LD de tienda y producto, sitemap y robots.

### Panel administrativo (`/admin`)
- Resumen con ventas, pedidos pendientes, stock bajo y actividad de 7 días.
- Productos: crear, editar, duplicar, ocultar, eliminar, stock, precio, precio anterior, destacado, hasta 3 fotos, colores disponibles y especificaciones.
- Importación masiva por CSV compatible con Excel, plantilla descargable y exportación del catálogo actual.
- Imágenes: subida a Cloudflare R2 (o disco local si R2 no está configurado), biblioteca y copia de URL.
- Pedidos: filtros, detalle, PDF, reenvío de correo, cambio de estado con historial, notas internas y contacto directo por WhatsApp/correo.
- Descuento general por porcentaje para todo el catálogo.
- Ajustes de tienda, envíos, pagos, datos bancarios, categorías, textos del hero y contraseña.
- Editor de páginas legales.
- Mensajes del formulario de contacto.
- Exportación de pedidos a CSV y respaldo JSON de toda la base.

## Tecnología

- Node.js 20+ / Express 4 / EJS
- Almacenamiento JSON con escritura atómica en `DATA_DIR` (volumen persistente)
- Cloudflare R2 (S3 API) para imágenes; servidas por la app en `/media/*` si no hay dominio público
- Resend para correo transaccional
- PDFKit para constancias de pedido
- Sesión administrativa firmada (HMAC) con 7 días de vigencia deslizante, contraseña con bcrypt, CSRF y rate limiting básico
- Docker / Coolify

## Ejecutar en local

```bash
npm install
cp .env.example .env
# edita .env
npm run dev
```

Abre `http://localhost:3000`. El panel está en `/admin`.

Sin `RESEND_API_KEY`, los correos se guardan en `data/outbox/` para revisión. Sin R2, las imágenes subidas se guardan en `data/uploads/`.

## Variables de entorno

| Variable | Obligatoria | Descripción |
| --- | --- | --- |
| `PORT` | No | Puerto HTTP. Por defecto `3000`. |
| `NODE_ENV` | Sí en producción | `production` activa cookies seguras. |
| `STORE_URL` | Sí | URL pública sin slash final. Se usa en correos, PDF y sitemap. |
| `SESSION_SECRET` | Sí | Cadena aleatoria de 64 caracteres para firmar la sesión admin. |
| `ADMIN_EMAIL` | Primer arranque | Correo/usuario del administrador. |
| `ADMIN_PASSWORD` | Primer arranque | Contraseña inicial. Luego se cambia desde el panel. |
| `OWNER_EMAIL` | No | Correo que recibe pedidos y mensajes. |
| `RESEND_API_KEY` | Sí para correo real | API key de Resend. |
| `RESEND_FROM` | Sí | Remitente verificado, por ejemplo `VGR Guatemala <pedidos@totalappgt.online>`. |
| `R2_ACCOUNT_ID` | Para R2 | ID de cuenta de Cloudflare. |
| `R2_ACCESS_KEY_ID` | Para R2 | Access key de R2. |
| `R2_SECRET_ACCESS_KEY` | Para R2 | Secret key de R2. |
| `R2_BUCKET` | Para R2 | Nombre del bucket. |
| `R2_PREFIX` | No | Carpeta dentro del bucket. Por defecto `vgr-gt`. |
| `R2_PUBLIC_URL` | No | Dominio público del bucket. Si está vacío, las imágenes se sirven por `/media/<key>`. |
| `DATA_DIR` | No | Directorio de datos persistentes. En Docker/Coolify: `/data`. |

## Flujo de un pedido

1. El cliente agrega productos al carrito.
2. Completa el checkout con teléfono, correo, dirección, departamento, envío y pago.
3. El servidor valida stock, recalcula precios y descuenta inventario.
4. Genera el número de pedido, el token de consulta y el PDF.
5. Envía dos correos con PDF adjunto: al negocio y al cliente.
6. El pedido aparece en `/admin/pedidos` con estado **Nuevo**.
7. El administrador confirma pago, prepara, envía y entrega, dejando historial.

Si el correo falla, el pedido queda guardado y el panel permite reenviarlo. El estado del envío de correo se muestra en el detalle del pedido.

## Despliegue en Coolify

1. Crear un proyecto y una aplicación desde el repositorio (build pack **Dockerfile**, puerto `3000`).
2. Configurar todas las variables de entorno.
3. Montar un volumen persistente en `/data`.
4. Asignar dominio. Para pruebas se puede usar el dominio `sslip.io` que genera Coolify.
5. Desplegar y verificar `https://<dominio>/api/health`.

Producci?n actual: proyecto **VGR Guatemala** en el Coolify de **TotalAppGT** (`149.28.105.1`), con volumen persistente `/data`.

El `Dockerfile` incluye healthcheck en `/api/health`. La app escucha en `0.0.0.0:3000`.

### Volumen y respaldos
- Todo vive en `DATA_DIR`: `db.json`, `pdfs/` y `uploads/`.
- Descarga un respaldo desde **Ajustes → Descargar respaldo JSON**.
- Exporta pedidos desde **Ajustes → Exportar pedidos CSV**.
- Configura respaldos del volumen desde Coolify o del proveedor del VPS.

## Seguridad

- El panel no es público: requiere sesión firmada y contraseña bcrypt.
- CSRF en todos los formularios administrativos.
- Rate limiting en login, pedidos y contacto.
- Validación y recálculo de precios en el servidor (el carrito nunca define el precio final).
- Los PDFs no son públicos: se sirven con token de pedido o sesión admin.
- No se almacenan datos de tarjetas.
- Cambia `ADMIN_PASSWORD` después del primer acceso y usa un `SESSION_SECRET` único.

## Estructura

```
src/
  app.js        Rutas públicas, API y administración
  server.js     Arranque, migración de imágenes a R2
  store.js      Base JSON, productos, pedidos, ajustes
  orders.js     Validación, totales, stock, correos
  emails.js     Plantillas HTML de correo
  pdf.js        Constancia PDF
  storage.js    Cloudflare R2 / almacenamiento local
  mailer.js     Resend / modo simulación
  auth.js       Sesión, CSRF y contraseña
  content.js    Catálogo y textos legales iniciales
views/          Tienda y panel (EJS)
public/         CSS, JS e imágenes
data/           Datos persistentes (no se versiona)
```

## Mantenimiento

- **Cambiar precios:** Productos → Editar. Para un descuento global: Ajustes → Descuento general.
- **Agregar productos:** Productos → Nuevo producto. Sube la foto y completa precio/stock.
- **Cambiar envíos:** Ajustes → Envíos, pagos y facturación.
- **Editar textos legales:** Páginas / legal.
- **Cambiar contraseña:** Ajustes → Seguridad del administrador.
- **Dominio definitivo:** cuando esté registrado, apunta el DNS al VPS y actualiza el dominio en Coolify y `STORE_URL`.

© VGR Guatemala · Gabriel Paredes. Todos los derechos reservados.
