'use strict';

require('dotenv').config();

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const app = require('./app');
const store = require('./store');
const storage = require('./storage');

const PORT = Number(process.env.PORT) || 3000;

async function migrateSeedImages() {
  if (!storage.r2Enabled() || store.settings().seedImagesDone) return;
  const publicDir = path.join(__dirname, '..', 'public');
  let changed = false;
  for (const product of store.get().products) {
    if (typeof product.image === 'string' && product.image.startsWith('/img/productos/')) {
      const rel = product.image.replace(/^\//, '');
      const file = path.join(publicDir, rel);
      if (!fs.existsSync(file)) continue;
      try {
        const up = await storage.uploadFile(file, 'productos', path.basename(file), 'image/jpeg');
        product.image = up.url;
        product.updatedAt = new Date().toISOString();
        store.get().media.push({
          id: 'med_' + crypto.randomBytes(6).toString('hex'),
          key: up.key,
          url: up.url,
          name: path.basename(file),
          size: fs.statSync(file).size,
          storage: up.storage,
          createdAt: new Date().toISOString()
        });
        changed = true;
      } catch (err) {
        console.error('No se pudo subir imagen inicial a R2:', product.image, err.message);
        return;
      }
    }
  }
  if (changed) {
    store.settings().seedImagesDone = true;
    store.save();
    console.log('Imágenes iniciales migradas a Cloudflare R2.');
  }
}

(async () => {
  await migrateSeedImages().catch((err) => console.error('Migración de imágenes:', err.message));
  const server = app.listen(PORT, '0.0.0.0', () => {
    const s = store.settings();
    console.log(`${s.brandName} escuchando en http://0.0.0.0:${PORT}`);
    console.log(`R2: ${storage.r2Enabled() ? 'activo' : 'no configurado (almacenamiento local)'}`);
    console.log(`Correo: ${process.env.RESEND_API_KEY ? 'Resend activo' : 'modo simulación (data/outbox)'}`);
  });

  const shutdown = (signal) => {
    console.log(`${signal} recibido. Cerrando...`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 8000).unref();
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
})();
