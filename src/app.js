'use strict';

require('dotenv').config();

const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const helmet = require('helmet');
const compression = require('compression');
const cookieParser = require('cookie-parser');
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const { parse: parseCsv } = require('csv-parse/sync');

const store = require('./store');
const storage = require('./storage');
const auth = require('./auth');
const orders = require('./orders');
const { DEPARTMENTS, PAYMENT_LABELS, sendOrderEmails } = require('./orders');

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const VIEWS_DIR = path.join(__dirname, '..', 'views');

app.set('trust proxy', 1);
app.set('view engine', 'ejs');
app.set('views', VIEWS_DIR);
app.disable('x-powered-by');

app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'", "'unsafe-inline'"],
      styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
      fontSrc: ["'self'", 'https://fonts.gstatic.com', 'data:'],
      imgSrc: ["'self'", 'data:', 'blob:', 'https:'],
      connectSrc: ["'self'"],
      frameSrc: ["'self'", 'https://www.youtube.com'],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"]
    }
  },
  crossOriginEmbedderPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' }
}));
app.use(compression());
app.use(express.json({ limit: '300kb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(cookieParser());
app.use(express.static(PUBLIC_DIR, { maxAge: process.env.NODE_ENV === 'production' ? '7d' : 0 }));
app.use('/uploads', express.static(store.UPLOAD_DIR, { maxAge: '30d' }));
app.use(auth.loadAdmin);

app.use((req, res, next) => {
  res.locals.settings = store.settings();
  res.locals.categories = store.settings().categories || [];
  const visibleCounts = {};
  for (const p of store.products({ activeOnly: true })) {
    visibleCounts[p.category] = (visibleCounts[p.category] || 0) + 1;
  }
  res.locals.categoryCounts = visibleCounts;
  res.locals.navCategories = (store.settings().categories || []).filter((c) => visibleCounts[c] > 0);
  res.locals.currentPath = req.path;
  res.locals.admin = req.admin || null;
  res.locals.csrf = req.admin ? req.admin.csrf : '';
  res.locals.r2 = storage.r2Enabled();
  res.locals.emailReady = Boolean(process.env.RESEND_API_KEY);
  res.locals.hasOffers = store.globalDiscountPct() > 0 || store.get().products.some((p) => Number(p.compareAt) > Number(p.price));
  res.locals.activeCategory = String(req.query.categoria || '').trim();
  res.locals.activeOffers = req.query.ofertas === '1';
  res.locals.storeUrl = orders.baseUrl();
  res.locals.departments = DEPARTMENTS;
  res.locals.paymentLabels = PAYMENT_LABELS;
  res.locals.meta = {
    title: 'VGR Guatemala · Herramientas profesionales de barbería y belleza',
    description: 'Tienda en línea guatemalteca de herramientas VGR para barbería, belleza y cuidado personal. Importación directa, ' + (store.settings().freeShippingAll ? 'envío gratis a todo Guatemala.' : 'envío a todo Guatemala.'),
    image: '/img/marca/hero-blue.jpg',
    url: orders.baseUrl() + req.path
  };
  res.locals.money = (n) => 'Q' + Number(n || 0).toLocaleString('es-GT', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  res.locals.money2 = (n) => 'Q' + Number(n || 0).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  res.locals.dateEs = (iso) => new Date(iso).toLocaleDateString('es-GT', { day: '2-digit', month: 'short', year: 'numeric' });
  res.locals.dateTimeEs = (iso) => new Date(iso).toLocaleString('es-GT', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  res.locals.statusLabel = (s) => ({
    nuevo: 'Nuevo', confirmado: 'Confirmado', preparando: 'En preparación',
    enviado: 'Enviado', entregado: 'Entregado', cancelado: 'Cancelado'
  })[s] || s;
  res.locals.renderContent = (text) => {
    const escapeHtml = (v) => String(v || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    return String(text || '').split(/\n{2,}/).map((block) => {
      const b = block.trim();
      if (!b) return '';
      if (b.startsWith('## ')) return `<h2>${escapeHtml(b.slice(3))}</h2>`;
      const lines = b.split('\n').map((l) => l.trim()).filter(Boolean);
      if (lines.length && lines.every((l) => l.startsWith('- '))) {
        return `<ul>${lines.map((l) => `<li>${escapeHtml(l.slice(2))}</li>`).join('')}</ul>`;
      }
      return `<p>${escapeHtml(b).replace(/\n/g, '<br>')}</p>`;
    }).join('\n');
  };
  res.locals.legalPages = [
    { slug: 'terminos', label: 'Términos y condiciones' },
    { slug: 'privacidad', label: 'Política de privacidad' },
    { slug: 'cookies', label: 'Política de cookies' },
    { slug: 'derechos-autor', label: 'Derechos de autor' },
    { slug: 'envios', label: 'Política de envíos' },
    { slug: 'devoluciones', label: 'Devoluciones y garantía' },
    { slug: 'quienes-somos', label: 'Quiénes somos' },
    { slug: 'mayoristas', label: 'Venta mayorista' },
    { slug: 'faq', label: 'Preguntas frecuentes' }
  ];
  next();
});

function slugify(text) {
  return String(text || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 90);
}

function uniqueSlug(base, excludeId) {
  let slug = slugify(base) || 'producto';
  let n = 1;
  while (store.get().products.some((p) => p.slug === slug && p.id !== excludeId)) {
    n += 1;
    slug = `${slugify(base)}-${n}`;
  }
  return slug;
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a || ''));
  const bb = Buffer.from(String(b || ''));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

function redirectMsg(res, to, type, message) {
  const sep = to.includes('?') ? '&' : '?';
  res.redirect(`${to}${sep}${type}=${encodeURIComponent(message)}`);
}

function csvCell(v) {
  const s = String(v == null ? '' : v);
  return `"${s.replace(/"/g, '""')}"`;
}

function adminRender(res, view, data = {}) {
  res.render('admin/' + view, {
    adminPage: view,
    ...data
  });
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (!/^image\/(jpeg|jpg|png|webp|gif|svg\+xml)$/.test(file.mimetype)) {
      return cb(new Error('Formato de imagen no permitido. Usa JPG, PNG, WEBP o GIF.'));
    }
    cb(null, true);
  }
});

const csvUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024, files: 1 },
  fileFilter: (req, file, cb) => {
    if (/\.csv$/i.test(file.originalname || '') || /csv|text|vnd\.ms-excel/i.test(file.mimetype || '')) return cb(null, true);
    cb(new Error('Sube un archivo CSV (por ejemplo, exportado desde Excel).'));
  }
}).single('csv');

const productUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 6 * 1024 * 1024, files: 3 },
  fileFilter: (req, file, cb) => {
    if (!/^image\/(jpeg|jpg|png|webp|gif|svg\+xml)$/.test(file.mimetype)) {
      return cb(new Error('Formato de imagen no permitido. Usa JPG, PNG, WEBP o GIF.'));
    }
    cb(null, true);
  }
}).fields([
  { name: 'image1', maxCount: 1 },
  { name: 'image2', maxCount: 1 },
  { name: 'image3', maxCount: 1 }
]);

function parseProductColors(body) {
  const names = [].concat(body.colorName || []);
  const hexes = [].concat(body.colorHex || []);
  const colors = [];
  for (let i = 0; i < names.length; i++) {
    const name = String(names[i] || '').trim().slice(0, 30);
    const hex = String(hexes[i] || '').trim();
    if (!name || !/^#[0-9a-f]{6}$/i.test(hex)) continue;
    if (colors.some((c) => c.name.toLowerCase() === name.toLowerCase())) continue;
    colors.push({ name, hex: hex.toLowerCase() });
    if (colors.length >= 8) break;
  }
  return colors;
}

async function resolveProductImages(req, body, existing) {
  const files = req.files || {};
  const images = [];
  for (let i = 1; i <= 3; i++) {
    const file = files['image' + i] && files['image' + i][0];
    const url = String(body['imageUrl' + i] || '').trim();
    if (file) {
      const up = await storage.uploadBuffer(file.buffer, file.originalname, 'productos', file.mimetype);
      images.push(up.url);
      store.get().media.unshift({
        id: 'med_' + crypto.randomBytes(6).toString('hex'), key: up.key, url: up.url,
        name: file.originalname, size: file.size, storage: up.storage, createdAt: new Date().toISOString()
      });
    } else if (url) {
      images.push(url);
    }
  }
  // Si el formulario no envía slots nuevos, conserva las imágenes existentes.
  if (!images.length && existing) {
    images.push(...[existing.image, ...(existing.gallery || [])].filter(Boolean));
  }
  return {
    image: images.slice(0, 3)[0] || '/img/placeholder.svg',
    gallery: images.slice(1, 3)
  };
}

function parseSpecsText(text) {
  return String(text || '')
    .split(/\||\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const i = line.indexOf(':');
      if (i < 0) return null;
      const key = line.slice(0, i).trim();
      const value = line.slice(i + 1).trim();
      return key && value ? [key, value] : null;
    })
    .filter(Boolean)
    .slice(0, 20);
}

function parseColorsText(text) {
  const colors = [];
  for (const item of String(text || '').split(/\||\n|;/)) {
    const [rawName, rawHex] = item.split(':');
    const name = String(rawName || '').trim().slice(0, 30);
    const hex = String(rawHex || '').trim();
    if (!name || !/^#[0-9a-f]{6}$/i.test(hex)) continue;
    if (colors.some((c) => c.name.toLowerCase() === name.toLowerCase())) continue;
    colors.push({ name, hex: hex.toLowerCase() });
    if (colors.length >= 8) break;
  }
  return colors;
}

function csvTruthy(value, fallback = false) {
  if (value == null || value === '') return fallback;
  return ['si', 'sí', '1', 'true', 'x', 'yes', 'activo'].includes(String(value).trim().toLowerCase());
}

/* ============================================================
   TIENDA PÚBLICA
   ============================================================ */

app.get('/', (req, res) => {
  const all = store.decoratedProducts({ activeOnly: true });
  const featured = all.filter((p) => p.featured).slice(0, 8);
  const newest = all.slice(0, 4);
  const offers = all.filter((p) => p.priceBefore > p.priceNow);
  const categoryCounts = {};
  for (const p of all) categoryCounts[p.category] = (categoryCounts[p.category] || 0) + 1;
  res.render('index', {
    featured, newest, offers, categoryCounts,
    pageTitle: 'VGR Guatemala · Herramientas profesionales de barbería y belleza',
    pageDescription: 'Compra herramientas VGR originales en Guatemala: cortadoras, trimmer, sets profesionales y más. Importación directa, envío a todo el país y atención personalizada.'
  });
});

app.get('/tienda', (req, res) => {
  const category = String(req.query.categoria || '').trim();
  const q = String(req.query.q || '').trim().toLowerCase();
  const sort = String(req.query.orden || '').trim();
  const onlyOffers = req.query.ofertas === '1';
  let list = store.decoratedProducts({ activeOnly: true });
  if (category) list = list.filter((p) => p.category.toLowerCase() === category.toLowerCase());
  if (onlyOffers) list = list.filter((p) => p.priceBefore > p.priceNow);
  if (q) {
    list = list.filter((p) => [p.name, p.summary, p.sku, p.category, p.shortName].join(' ').toLowerCase().includes(q));
  }
  if (sort === 'precio-asc') list.sort((a, b) => a.priceNow - b.priceNow);
  else if (sort === 'precio-desc') list.sort((a, b) => b.priceNow - a.priceNow);
  else if (sort === 'nuevos') list.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
  const counts = {};
  for (const p of store.decoratedProducts({ activeOnly: true })) counts[p.category] = (counts[p.category] || 0) + 1;
  res.render('tienda', {
    products: list, category, q, sort, onlyOffers, counts,
    pageTitle: category ? `${category} · VGR Guatemala` : 'Tienda · VGR Guatemala',
    pageDescription: 'Catálogo de herramientas profesionales VGR en Guatemala. Cortadoras, sets, accesorios y más con envío nacional.'
  });
});

app.get('/producto/:slug', (req, res, next) => {
  const found = store.get().products.find((p) => p.slug === req.params.slug && p.active !== false);
  if (!found) return next();
  const product = store.decorateProduct(found);
  res.locals.activeCategory = product.category;
  const related = store.decoratedProducts({ activeOnly: true })
    .filter((p) => p.id !== product.id && p.category === product.category)
    .slice(0, 4);
  res.render('producto', {
    product, related,
    pageTitle: `${product.name} · VGR Guatemala`,
    pageDescription: product.summary,
    ogImage: product.image
  });
});

app.get('/carrito', (req, res) => {
  res.render('carrito', {
    pageTitle: 'Tu carrito · VGR Guatemala',
    pageDescription: 'Revisa tu pedido y completa tus datos de entrega.',
    noindex: true
  });
});

app.get('/pedido/:code', (req, res, next) => {
  const order = store.get().orders.find((o) => o.code === req.params.code);
  if (!order || !safeEqual(order.token, req.query.token)) return next();
  res.render('confirmacion', {
    order,
    pageTitle: `Pedido ${order.code} · VGR Guatemala`,
    pageDescription: 'Constancia de pedido.',
    noindex: true
  });
});

app.get('/pedido/:code/pdf', (req, res, next) => {
  const order = store.get().orders.find((o) => o.code === req.params.code);
  if (!order || !safeEqual(order.token, req.query.token)) return next();
  const file = path.join(store.PDF_DIR, `${order.code}.pdf`);
  if (!fs.existsSync(file)) return next();
  res.download(file, `Pedido-${order.code}-VGR-Guatemala.pdf`);
});

app.get('/ofertas', (req, res) => {
  res.redirect('/tienda?ofertas=1');
});

app.get('/politicas/:slug', (req, res, next) => {
  const page = store.settings().pages[req.params.slug];
  if (!page) return next();
  res.render('pagina', {
    page, slug: req.params.slug,
    pageTitle: `${page.title} · VGR Guatemala`,
    pageDescription: page.subtitle
  });
});

app.get('/quienes-somos', (req, res) => {
  const page = store.settings().pages['quienes-somos'];
  res.render('pagina', { page, slug: 'quienes-somos', pageTitle: `${page.title} · VGR Guatemala`, pageDescription: page.subtitle });
});
app.get('/mayoristas', (req, res) => {
  const page = store.settings().pages.mayoristas;
  res.render('pagina', { page, slug: 'mayoristas', wholesale: true, pageTitle: `${page.title} · VGR Guatemala`, pageDescription: page.subtitle });
});
app.get('/preguntas-frecuentes', (req, res) => {
  const page = store.settings().pages.faq;
  res.render('pagina', { page, slug: 'faq', pageTitle: `${page.title} · VGR Guatemala`, pageDescription: page.subtitle });
});
app.get('/contacto', (req, res) => {
  res.render('contacto', {
    pageTitle: 'Contacto · VGR Guatemala',
    pageDescription: 'Escríbenos por WhatsApp, correo o teléfono. Atención personalizada en Guatemala.'
  });
});

app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /admin\nDisallow: /api\nDisallow: /pedido\nSitemap: ${orders.baseUrl()}/sitemap.xml\n`);
});

app.get('/sitemap.xml', (req, res) => {
  const base = orders.baseUrl();
  const urls = ['/', '/tienda', '/ofertas', '/quienes-somos', '/mayoristas', '/contacto', '/preguntas-frecuentes',
    '/politicas/terminos', '/politicas/privacidad', '/politicas/cookies', '/politicas/derechos-autor',
    '/politicas/envios', '/politicas/devoluciones'];
  const products = store.get().products.filter((p) => p.active !== false);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `<url><loc>${base}${u}</loc><changefreq>weekly</changefreq><priority>${u === '/' ? '1.0' : '0.7'}</priority></url>`).join('\n')}
${products.map((p) => `<url><loc>${base}/producto/${encodeURIComponent(p.slug)}</loc><lastmod>${new Date(p.updatedAt || p.createdAt || Date.now()).toISOString().slice(0, 10)}</lastmod><changefreq>weekly</changefreq><priority>0.8</priority></url>`).join('\n')}
</urlset>`;
  res.type('application/xml').send(xml);
});

app.get('/api/products', (req, res) => {
  const list = store.decoratedProducts({ activeOnly: true }).map((p) => ({
    id: p.id, slug: p.slug, name: p.name, category: p.category, price: p.priceNow,
    priceBefore: p.priceBefore, image: p.image, images: p.images, colors: p.colors,
    stock: p.stock, available: p.available, summary: p.summary, sku: p.sku
  }));
  res.json({ ok: true, products: list, settings: {
    shippingCapital: store.settings().shippingCapital,
    shippingInterior: store.settings().shippingInterior,
    freeShippingFrom: store.settings().freeShippingFrom,
    freeShippingAll: store.settings().freeShippingAll === true,
    globalDiscountPct: store.globalDiscountPct(),
    globalDiscountLabel: store.settings().globalDiscountLabel
  } });
});

app.get('/api/health', (req, res) => {
  res.json({
    ok: true,
    brand: store.settings().brandName,
    orders: store.get().orders.length,
    products: store.get().products.length,
    r2: storage.r2Enabled(),
    email: Boolean(process.env.RESEND_API_KEY),
    time: new Date().toISOString()
  });
});

const orderLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 12, standardHeaders: true, legacyHeaders: false, message: { ok: false, error: 'Demasiados intentos. Espera unos minutos o escríbenos por WhatsApp.' } });
const contactLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 6, standardHeaders: true, legacyHeaders: false, message: { ok: false, error: 'Demasiados mensajes. Espera unos minutos.' } });

app.post('/api/orders', orderLimiter, async (req, res) => {
  try {
    const order = await orders.createOrder(req.body || {}, { ip: req.ip, userAgent: req.get('user-agent') });
    res.json({
      ok: true,
      code: order.code,
      token: order.token,
      total: order.total,
      redirect: `/pedido/${encodeURIComponent(order.code)}?token=${order.token}`
    });
  } catch (err) {
    console.error('Error al crear pedido:', err.message);
    res.status(err.status || 500).json({ ok: false, error: err.status ? err.message : 'No pudimos registrar el pedido. Inténtalo de nuevo o escríbenos por WhatsApp.' });
  }
});

app.post('/api/contacto', contactLimiter, async (req, res) => {
  try {
    await orders.saveContactMessage(req.body || {});
    res.json({ ok: true, message: 'Mensaje enviado. Te responderemos pronto.' });
  } catch (err) {
    res.status(err.status || 500).json({ ok: false, error: err.status ? err.message : 'No se pudo enviar el mensaje.' });
  }
});

app.get('/media/*', async (req, res, next) => {
  const key = req.params[0];
  if (!key) return next();
  if (key.startsWith('local/')) return res.redirect('/uploads/' + key.slice(6));
  if (!storage.r2Enabled()) return next();
  try {
    const obj = await storage.getObject(key);
    if (!obj) return next();
    res.set('Content-Type', obj.contentType || 'application/octet-stream');
    res.set('Cache-Control', 'public, max-age=31536000, immutable');
    obj.body.pipe(res);
  } catch (err) {
    if (err && (err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404)) return next();
    console.error('Error sirviendo media R2:', err.message);
    next(err);
  }
});

/* ============================================================
   ADMINISTRACIÓN
   ============================================================ */

const loginLimiter = rateLimit({ windowMs: 15 * 60 * 1000, max: 12, standardHeaders: true, legacyHeaders: false });

app.get('/admin/login', (req, res) => {
  if (req.admin) return res.redirect('/admin');
  const expired = req.query.expired === '1';
  res.render('admin/login', {
    error: expired ? 'Tu sesión expiró por seguridad. Ingresa de nuevo y vuelve a guardar el producto.' : null,
    next: String(req.query.next || '/admin'),
    adminPage: 'login'
  });
});

app.post('/admin/login', loginLimiter, (req, res) => {
  const { email, password, next } = req.body || {};
  if (!auth.checkCredentials(email, password)) {
    return res.status(401).render('admin/login', {
      error: 'Correo o contraseña incorrectos. Verifica tus datos e inténtalo de nuevo.',
      next: String(next || '/admin'), adminPage: 'login'
    });
  }
  auth.createSession(res, store.settings().admin.email);
  const target = typeof next === 'string' && next.startsWith('/admin') ? next : '/admin';
  res.redirect(target);
});

app.post('/admin/logout', auth.requireAdmin, auth.csrfProtect, (req, res) => {
  auth.clearSession(res);
  res.redirect('/admin/login');
});

app.use('/admin', auth.requireAdmin);

app.get('/admin', (req, res) => {
  adminRender(res, 'dashboard', {
    stats: store.stats(),
    recent: store.get().orders.slice(0, 6),
    lowStock: store.get().products.filter((p) => p.active !== false && Number(p.stock) <= 3).slice(0, 6),
    ok: req.query.ok, err: req.query.err
  });
});

app.get('/admin/productos', (req, res) => {
  const q = String(req.query.q || '').toLowerCase();
  let list = store.get().products.slice();
  if (q) list = list.filter((p) => [p.name, p.sku, p.category].join(' ').toLowerCase().includes(q));
  list.sort((a, b) => new Date(b.updatedAt || b.createdAt) - new Date(a.updatedAt || a.createdAt));
  adminRender(res, 'productos', { products: list, q, ok: req.query.ok, err: req.query.err });
});

app.get('/admin/productos/nuevo', (req, res) => {
  adminRender(res, 'producto-form', { product: null, ok: req.query.ok, err: req.query.err });
});

app.get('/admin/productos/:id', (req, res, next) => {
  const product = store.get().products.find((p) => p.id === req.params.id);
  if (!product) return next();
  adminRender(res, 'producto-form', { product, ok: req.query.ok, err: req.query.err });
});

app.post('/admin/productos', productUpload, auth.csrfProtect, async (req, res) => {
  try {
    const b = req.body;
    const name = String(b.name || '').trim();
    if (name.length < 3) throw new Error('El nombre del producto es obligatorio.');
    const price = Math.max(0, Number(b.price) || 0);
    if (!price) throw new Error('El precio debe ser mayor que cero.');
    const images = await resolveProductImages(req, b, null);
    const product = {
      id: 'p_' + crypto.randomBytes(7).toString('hex'),
      slug: uniqueSlug(b.slug || name),
      name,
      shortName: String(b.shortName || name).trim(),
      category: String(b.category || 'Máquinas').trim(),
      price,
      compareAt: Math.max(0, Number(b.compareAt) || 0),
      stock: Math.max(0, Math.floor(Number(b.stock) || 0)),
      sku: String(b.sku || '').trim(),
      badge: String(b.badge || '').trim(),
      featured: b.featured === 'on',
      active: b.active === 'on',
      image: images.image,
      gallery: images.gallery,
      colors: parseProductColors(b),
      summary: String(b.summary || '').trim(),
      description: String(b.description || '').trim(),
      specs: String(b.specs || '').split('\n').map((line) => {
        const i = line.indexOf(':');
        if (i < 0) return null;
        return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
      }).filter(Boolean),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    store.get().products.unshift(product);
    store.save();
    if (b.after === 'new') return redirectMsg(res, '/admin/productos/nuevo', 'ok', 'Producto guardado. Puedes crear el siguiente.');
    redirectMsg(res, '/admin/productos', 'ok', 'Producto creado correctamente.');
  } catch (err) {
    redirectMsg(res, '/admin/productos/nuevo', 'err', err.message);
  }
});

app.post('/admin/productos/:id', productUpload, auth.csrfProtect, async (req, res) => {
  try {
    const product = store.get().products.find((p) => p.id === req.params.id);
    if (!product) throw new Error('Producto no encontrado.');
    const b = req.body;
    const name = String(b.name || '').trim();
    if (name.length < 3) throw new Error('El nombre del producto es obligatorio.');
    const price = Math.max(0, Number(b.price) || 0);
    if (!price) throw new Error('El precio debe ser mayor que cero.');
    const images = await resolveProductImages(req, b, product);
    Object.assign(product, {
      name,
      slug: uniqueSlug(b.slug || name, product.id),
      shortName: String(b.shortName || name).trim(),
      category: String(b.category || product.category).trim(),
      price,
      compareAt: Math.max(0, Number(b.compareAt) || 0),
      stock: Math.max(0, Math.floor(Number(b.stock) || 0)),
      sku: String(b.sku || '').trim(),
      badge: String(b.badge || '').trim(),
      featured: b.featured === 'on',
      active: b.active === 'on',
      image: images.image,
      gallery: images.gallery,
      colors: parseProductColors(b),
      summary: String(b.summary || '').trim(),
      description: String(b.description || '').trim(),
      specs: String(b.specs || '').split('\n').map((line) => {
        const i = line.indexOf(':');
        if (i < 0) return null;
        return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
      }).filter(Boolean),
      updatedAt: new Date().toISOString()
    });
    store.save();
    redirectMsg(res, '/admin/productos', 'ok', 'Producto actualizado correctamente.');
  } catch (err) {
    redirectMsg(res, '/admin/productos/' + req.params.id, 'err', err.message);
  }
});

app.post('/admin/productos/:id/eliminar', auth.csrfProtect, (req, res) => {
  const db = store.get();
  const idx = db.products.findIndex((p) => p.id === req.params.id);
  if (idx >= 0) db.products.splice(idx, 1);
  store.save();
  redirectMsg(res, '/admin/productos', 'ok', 'Producto eliminado.');
});

app.post('/admin/productos/:id/duplicar', auth.csrfProtect, (req, res) => {
  const p = store.get().products.find((x) => x.id === req.params.id);
  if (p) {
    const copy = {
      ...p,
      id: 'p_' + crypto.randomBytes(7).toString('hex'),
      slug: uniqueSlug(p.slug + '-copia'),
      name: p.name + ' (copia)',
      active: false,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
    store.get().products.unshift(copy);
    store.save();
  }
  redirectMsg(res, '/admin/productos', 'ok', 'Producto duplicado. Recuerda revisar su precio y activarlo.');
});

app.post('/admin/api/productos/:id', auth.requireAdminApi, auth.csrfProtect, (req, res) => {
  const p = store.get().products.find((x) => x.id === req.params.id);
  if (!p) return res.status(404).json({ ok: false, error: 'Producto no encontrado' });
  const b = req.body || {};
  if (b.price !== undefined) p.price = Math.max(0, Number(b.price) || 0);
  if (b.compareAt !== undefined) p.compareAt = Math.max(0, Number(b.compareAt) || 0);
  if (b.stock !== undefined) p.stock = Math.max(0, Math.floor(Number(b.stock) || 0));
  if (b.active !== undefined) p.active = Boolean(b.active);
  p.updatedAt = new Date().toISOString();
  store.save();
  res.json({ ok: true });
});

app.get('/admin/pedidos', (req, res) => {
  const status = String(req.query.estado || '');
  const q = String(req.query.q || '').toLowerCase();
  let list = store.get().orders.slice();
  if (status) list = list.filter((o) => o.status === status);
  if (q) list = list.filter((o) => [o.code, o.customer.name, o.customer.phone, o.customer.email].join(' ').toLowerCase().includes(q));
  const counts = { todos: store.get().orders.length };
  for (const o of store.get().orders) counts[o.status] = (counts[o.status] || 0) + 1;
  adminRender(res, 'pedidos', { orders: list, status, q, counts, ok: req.query.ok, err: req.query.err });
});

app.get('/admin/pedidos/:id', (req, res, next) => {
  const order = store.get().orders.find((o) => o.id === req.params.id || o.code === req.params.id);
  if (!order) return next();
  adminRender(res, 'pedido-detalle', { order, ok: req.query.ok, err: req.query.err });
});

app.post('/admin/pedidos/:id/estado', auth.csrfProtect, (req, res) => {
  const order = store.get().orders.find((o) => o.id === req.params.id);
  if (!order) return redirectMsg(res, '/admin/pedidos', 'err', 'Pedido no encontrado.');
  const status = String(req.body.status || '');
  const note = String(req.body.note || '').trim().slice(0, 400);
  const allowed = ['nuevo', 'confirmado', 'preparando', 'enviado', 'entregado', 'cancelado'];
  if (!allowed.includes(status)) return redirectMsg(res, '/admin/pedidos/' + order.id, 'err', 'Estado inválido.');
  const prev = order.status;
  if (status === 'cancelado' && !order.restocked) {
    for (const it of order.items) {
      const p = store.findProduct(it.productId);
      if (p) p.stock = Number(p.stock) + Number(it.qty);
    }
    order.restocked = true;
  }
  if (prev === 'cancelado' && status !== 'cancelado' && order.restocked) {
    for (const it of order.items) {
      const p = store.findProduct(it.productId);
      if (p) p.stock = Math.max(0, Number(p.stock) - Number(it.qty));
    }
    order.restocked = false;
  }
  const history = Array.isArray(order.history) ? order.history : [];
  history.push({ at: new Date().toISOString(), status, note: note || 'Estado actualizado desde el panel' });
  store.updateOrder(order.id, { status, history });
  redirectMsg(res, '/admin/pedidos/' + order.id, 'ok', 'Estado actualizado a ' + res.locals.statusLabel(status) + '.');
});

app.post('/admin/pedidos/:id/nota', auth.csrfProtect, (req, res) => {
  const order = store.get().orders.find((o) => o.id === req.params.id);
  if (!order) return redirectMsg(res, '/admin/pedidos', 'err', 'Pedido no encontrado.');
  store.updateOrder(order.id, { adminNotes: String(req.body.adminNotes || '').trim().slice(0, 2000) });
  redirectMsg(res, '/admin/pedidos/' + order.id, 'ok', 'Nota interna guardada.');
});

app.post('/admin/pedidos/:id/reenviar', auth.csrfProtect, async (req, res) => {
  const order = store.get().orders.find((o) => o.id === req.params.id);
  if (!order) return redirectMsg(res, '/admin/pedidos', 'err', 'Pedido no encontrado.');
  try {
    const status = await sendOrderEmails(order);
    if (status.customer === 'error' || status.owner === 'error') {
      return redirectMsg(res, '/admin/pedidos/' + order.id, 'err', 'Se intentó reenviar, pero hubo un error: ' + status.lastError);
    }
    redirectMsg(res, '/admin/pedidos/' + order.id, 'ok', 'Correo reenviado al cliente y al negocio.');
  } catch (err) {
    redirectMsg(res, '/admin/pedidos/' + order.id, 'err', 'No se pudo reenviar: ' + err.message);
  }
});

app.get('/admin/pedidos/:id/pdf', (req, res, next) => {
  const order = store.get().orders.find((o) => o.id === req.params.id);
  if (!order) return next();
  const file = path.join(store.PDF_DIR, `${order.code}.pdf`);
  if (!fs.existsSync(file)) return redirectMsg(res, '/admin/pedidos/' + order.id, 'err', 'El PDF aún no existe. Reenvía el correo para regenerarlo.');
  res.download(file, `Pedido-${order.code}-VGR-Guatemala.pdf`);
});

app.get('/admin/ajustes', (req, res) => {
  adminRender(res, 'ajustes', { ok: req.query.ok, err: req.query.err });
});

app.post('/admin/ajustes', auth.csrfProtect, (req, res) => {
  try {
    const b = req.body;
    const s = store.settings();
    const str = (k, max = 300) => String(b[k] == null ? '' : b[k]).trim().slice(0, max);
    const num = (k, min, max) => Math.min(max, Math.max(min, Number(b[k]) || 0));
    const has = (k) => Object.prototype.hasOwnProperty.call(b, k);
    const previousEmail = s.email;
    if (has('brandName')) s.brandName = str('brandName', 80) || 'VGR Guatemala';
    if (has('legalName')) s.legalName = str('legalName', 120);
    if (has('owner')) s.owner = str('owner', 120);
    if (has('nit')) s.nit = str('nit', 30);
    if (has('email')) {
      const nextEmail = str('email', 120).toLowerCase();
      if (nextEmail && nextEmail !== previousEmail) {
        s.email = nextEmail;
        if (s.admin) s.admin.email = nextEmail;
        for (const key of Object.keys(s.pages || {})) {
          const page = s.pages[key];
          if (!page || !page.body) continue;
          for (const old of [previousEmail, 'totalappgt@gmail.com']) {
            if (old && old !== nextEmail) page.body = page.body.split(old).join(nextEmail);
          }
        }
      }
    }
    if (has('phone')) s.phone = str('phone', 40);
    if (has('whatsapp')) s.whatsapp = str('whatsapp', 30).replace(/\D/g, '');
    if (has('address')) s.address = str('address', 220);
    if (has('hours')) s.hours = str('hours', 120);
    if (has('instagram')) s.instagram = str('instagram', 200);
    if (has('facebook')) s.facebook = str('facebook', 200);
    if (has('tiktok')) s.tiktok = str('tiktok', 200);
    if (has('shippingCapital')) s.shippingCapital = num('shippingCapital', 0, 1000);
    if (has('shippingInterior')) s.shippingInterior = num('shippingInterior', 0, 1000);
    if (has('freeShippingFrom')) s.freeShippingFrom = num('freeShippingFrom', 0, 100000);
    if (has('shippingForm')) s.freeShippingAll = b.freeShippingAll === 'on';
    if (has('deliveryCapital')) s.deliveryCapital = str('deliveryCapital', 120);
    if (has('deliveryInterior')) s.deliveryInterior = str('deliveryInterior', 120);
    if (has('bankName')) s.bankName = str('bankName', 120);
    if (has('bankAccount')) s.bankAccount = str('bankAccount', 80);
    if (has('bankHolder')) s.bankHolder = str('bankHolder', 120);
    if (has('paymentNote')) s.paymentNote = str('paymentNote', 300);
    if (has('announcement')) s.announcement = str('announcement', 200);
    if (has('heroEyebrow')) s.heroEyebrow = str('heroEyebrow', 80);
    if (has('heroTitle')) s.heroTitle = str('heroTitle', 140);
    if (has('heroText')) s.heroText = str('heroText', 400);
    if (has('categories')) s.categories = str('categories', 500).split(',').map((x) => x.trim()).filter(Boolean);
    store.save();
    redirectMsg(res, '/admin/ajustes', 'ok', 'Datos de la tienda actualizados.');
  } catch (err) {
    redirectMsg(res, '/admin/ajustes', 'err', 'No se pudieron guardar los ajustes: ' + err.message);
  }
});

app.post('/admin/ajustes/descuento', auth.csrfProtect, (req, res) => {
  const s = store.settings();
  s.globalDiscountPct = Math.min(90, Math.max(0, Number(req.body.globalDiscountPct) || 0));
  s.globalDiscountLabel = String(req.body.globalDiscountLabel || '').trim().slice(0, 40);
  store.save();
  redirectMsg(res, '/admin/ajustes', 'ok', s.globalDiscountPct > 0 ? `Descuento general de ${s.globalDiscountPct}% activado.` : 'Descuento general desactivado.');
});

app.post('/admin/ajustes/password', auth.csrfProtect, (req, res) => {
  const r = auth.changePassword(req.body.current, req.body.next);
  if (!r.ok) return redirectMsg(res, '/admin/ajustes', 'err', r.error);
  redirectMsg(res, '/admin/ajustes', 'ok', 'Contraseña actualizada correctamente.');
});

app.get('/admin/paginas', (req, res) => {
  adminRender(res, 'paginas', { pages: store.settings().pages, ok: req.query.ok, err: req.query.err });
});

app.post('/admin/paginas/:slug', auth.csrfProtect, (req, res) => {
  const slug = req.params.slug;
  const pages = store.settings().pages;
  if (!pages[slug]) return redirectMsg(res, '/admin/paginas', 'err', 'Página no encontrada.');
  pages[slug].title = String(req.body.title || pages[slug].title).trim().slice(0, 120);
  pages[slug].subtitle = String(req.body.subtitle || '').trim().slice(0, 240);
  pages[slug].body = String(req.body.body || '').slice(0, 30000);
  store.save();
  redirectMsg(res, '/admin/paginas', 'ok', 'Página actualizada: ' + pages[slug].title);
});

app.get('/admin/medios', (req, res) => {
  adminRender(res, 'medios', {
    media: store.get().media,
    r2: storage.r2Enabled(),
    ok: req.query.ok, err: req.query.err
  });
});

app.post('/admin/medios', upload.single('file'), auth.csrfProtect, async (req, res) => {
  try {
    if (!req.file) throw new Error('Selecciona una imagen.');
    const up = await storage.uploadBuffer(req.file.buffer, req.file.originalname, 'medios', req.file.mimetype);
    store.get().media.unshift({
      id: 'med_' + crypto.randomBytes(6).toString('hex'), key: up.key, url: up.url,
      name: req.file.originalname, size: req.file.size, storage: up.storage, createdAt: new Date().toISOString()
    });
    store.save();
    redirectMsg(res, '/admin/medios', 'ok', 'Imagen subida correctamente.');
  } catch (err) {
    redirectMsg(res, '/admin/medios', 'err', err.message);
  }
});

app.post('/admin/medios/:id/eliminar', auth.csrfProtect, async (req, res) => {
  const db = store.get();
  const idx = db.media.findIndex((m) => m.id === req.params.id);
  if (idx < 0) return redirectMsg(res, '/admin/medios', 'err', 'Imagen no encontrada.');
  const item = db.media[idx];
  const used = db.products.some((p) => p.image === item.url || (p.gallery || []).includes(item.url));
  if (used) return redirectMsg(res, '/admin/medios', 'err', 'Esta imagen está en uso por un producto. Cambia la imagen del producto antes de eliminarla.');
  await storage.remove(item.key);
  db.media.splice(idx, 1);
  store.save();
  redirectMsg(res, '/admin/medios', 'ok', 'Imagen eliminada.');
});

app.get('/admin/mensajes', (req, res) => {
  adminRender(res, 'mensajes', { messages: store.get().messages, ok: req.query.ok, err: req.query.err });
});

app.post('/admin/mensajes/:id/leido', auth.csrfProtect, (req, res) => {
  const msg = store.get().messages.find((m) => m.id === req.params.id);
  if (msg) { msg.read = true; store.save(); }
  redirectMsg(res, '/admin/mensajes', 'ok', 'Mensaje marcado como leído.');
});

app.post('/admin/mensajes/:id/eliminar', auth.csrfProtect, (req, res) => {
  const db = store.get();
  db.messages = db.messages.filter((m) => m.id !== req.params.id);
  store.save();
  redirectMsg(res, '/admin/mensajes', 'ok', 'Mensaje eliminado.');
});

app.get('/admin/ayuda', (req, res) => {
  adminRender(res, 'ayuda', { ok: req.query.ok, err: req.query.err });
});

app.get('/admin/importar', (req, res) => {
  adminRender(res, 'importar', { ok: req.query.ok, err: req.query.err });
});

app.get('/admin/importar/plantilla.csv', (req, res) => {
  const headers = ['nombre', 'categoria', 'precio', 'precio_anterior', 'stock', 'sku', 'etiqueta', 'resumen', 'descripcion', 'especificaciones', 'colores', 'destacado', 'activo', 'imagen1', 'imagen2', 'imagen3'];
  const rows = [
    headers,
    ['Máquina Cortadora VGR de prueba', 'Máquinas', '500', '0', '10', 'VGR-PRUEBA-1', 'Nuevo', 'Cortadora profesional de ejemplo.', 'Descripción completa del producto.', 'Potencia: 9000 RPM | Batería: Recargable', 'Negro:#111111 | Dorado:#d4af37', 'si', 'si', 'https://ejemplo.com/foto1.jpg', 'https://ejemplo.com/foto2.jpg', ''],
    ['Set de prueba 4 en 1', 'Sets', '675', '0', '6', 'VGR-PRUEBA-2', 'Edición Pro', 'Set completo de ejemplo.', 'Descripción del set.', 'Incluye: 4 herramientas | Estación: Carga múltiple', 'Negro:#111111', 'no', 'si', '', '', '']
  ];
  const csv = '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="plantilla-productos-vgr.csv"');
  res.send(csv);
});

app.get('/admin/export/productos.csv', (req, res) => {
  const headers = ['nombre', 'categoria', 'precio', 'precio_anterior', 'stock', 'sku', 'etiqueta', 'resumen', 'descripcion', 'especificaciones', 'colores', 'destacado', 'activo', 'imagen1', 'imagen2', 'imagen3'];
  const rows = [headers];
  for (const p of store.get().products) {
    const imgs = [p.image, ...(p.gallery || [])].filter(Boolean);
    rows.push([
      p.name, p.category, p.price, p.compareAt || 0, p.stock, p.sku || '', p.badge || '',
      p.summary || '', p.description || '',
      (p.specs || []).map((s) => `${s[0]}: ${s[1]}`).join(' | '),
      (p.colors || []).map((c) => `${c.name}:${c.hex}`).join(' | '),
      p.featured ? 'si' : 'no', p.active !== false ? 'si' : 'no',
      imgs[0] || '', imgs[1] || '', imgs[2] || ''
    ]);
  }
  const csv = '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="productos-vgr-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
});

app.post('/admin/importar', csvUpload, auth.csrfProtect, (req, res) => {
  try {
    if (!req.file) throw new Error('Selecciona un archivo CSV.');
    const text = req.file.buffer.toString('utf8');
    const rows = parseCsv(text, { columns: true, skip_empty_lines: true, trim: true, bom: true, relax_column_count: true });
    if (!rows.length) throw new Error('El CSV está vacío.');
    const db = store.get();
    let created = 0;
    let updated = 0;
    const errors = [];
    rows.forEach((row, idx) => {
      try {
        const name = String(row.nombre || row.name || '').trim();
        if (name.length < 3) throw new Error('falta el nombre');
        const price = Math.max(0, Number(String(row.precio || row.price || '').replace(/[^0-9.]/g, '')) || 0);
        if (!price) throw new Error('precio inválido');
        const sku = String(row.sku || '').trim();
        const images = [row.imagen1, row.imagen2, row.imagen3].map((v) => String(v || '').trim()).filter(Boolean).slice(0, 3);
        const category = String(row.categoria || row.category || 'Máquinas').trim();
        const fields = {
          name,
          shortName: String(row.nombre_corto || row.short_name || name).trim(),
          category,
          price,
          compareAt: Math.max(0, Number(String(row.precio_anterior || row.compare_at || '').replace(/[^0-9.]/g, '')) || 0),
          stock: Math.max(0, Math.floor(Number(row.stock) || 0)),
          sku,
          badge: String(row.etiqueta || row.badge || '').trim(),
          featured: csvTruthy(row.destacado || row.featured, false),
          active: csvTruthy(row.activo || row.active, true),
          summary: String(row.resumen || row.summary || '').trim(),
          description: String(row.descripcion || row.description || '').trim(),
          specs: parseSpecsText(row.especificaciones || row.specs || ''),
          colors: parseColorsText(row.colores || row.colors || '')
        };
        if (!db.settings.categories.includes(category)) db.settings.categories.push(category);
        const existing = sku ? db.products.find((p) => p.sku && p.sku.toLowerCase() === sku.toLowerCase()) : null;
        if (existing) {
          Object.assign(existing, fields, {
            image: images[0] || existing.image,
            gallery: images.length > 1 ? images.slice(1, 3) : existing.gallery,
            updatedAt: new Date().toISOString()
          });
          updated += 1;
        } else {
          db.products.unshift({
            id: 'p_' + crypto.randomBytes(7).toString('hex'),
            slug: uniqueSlug(row.slug || name),
            ...fields,
            image: images[0] || '/img/placeholder.svg',
            gallery: images.slice(1, 3),
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString()
          });
          created += 1;
        }
      } catch (err) {
        errors.push(`Fila ${idx + 2}: ${err.message}`);
      }
    });
    store.save();
    const summary = `Importación lista: ${created} productos creados y ${updated} actualizados.`;
    if (errors.length) return redirectMsg(res, '/admin/importar', 'err', summary + ' Errores: ' + errors.slice(0, 4).join(' · '));
    redirectMsg(res, '/admin/importar', 'ok', summary);
  } catch (err) {
    redirectMsg(res, '/admin/importar', 'err', 'No se pudo importar: ' + err.message);
  }
});

app.get('/admin/export/pedidos.csv', (req, res) => {
  const rows = [['Código', 'Fecha', 'Estado', 'Cliente', 'Teléfono', 'Correo', 'NIT', 'Envío', 'Departamento', 'Municipio', 'Dirección', 'Productos', 'Subtotal', 'Descuento', 'Envío Q', 'Total', 'Pago', 'Notas']];
  for (const o of store.get().orders) {
    rows.push([
      o.code, new Date(o.createdAt).toISOString(), o.status, o.customer.name, o.customer.phone, o.customer.email,
      o.customer.nit || 'CF', o.shipping.methodLabel, o.shipping.department, o.shipping.municipality,
      o.shipping.address, o.items.map((i) => `${i.qty}x ${i.name}`).join(' | '),
      o.subtotal, o.discount, o.shippingCost, o.total, o.paymentMethodLabel, o.notes || ''
    ]);
  }
  const csv = '\uFEFF' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="pedidos-vgr-${new Date().toISOString().slice(0, 10)}.csv"`);
  res.send(csv);
});

app.get('/admin/export/respaldo', (req, res) => {
  res.download(store.DB_FILE, `respaldo-vgr-${new Date().toISOString().slice(0, 10)}.json`);
});

/* ============================================================
   ERRORES
   ============================================================ */

app.use((req, res) => {
  res.status(404).render('error', {
    title: 'Página no encontrada',
    code: 404,
    message: 'La página que buscas no existe o el enlace ya no está disponible. Revisa la dirección o vuelve al catálogo.'
  });
});

app.use((err, req, res, next) => {
  console.error('Error no controlado:', err);
  if (res.headersSent) return next(err);
  const status = err.status || (err.code === 'LIMIT_FILE_SIZE' ? 413 : 500);
  const message = err.code === 'LIMIT_FILE_SIZE'
    ? 'La imagen es demasiado grande. El máximo permitido es 6 MB.'
    : 'Ocurrió un error inesperado. Inténtalo de nuevo en unos minutos.';
  if (req.path.startsWith('/api/')) return res.status(status).json({ ok: false, error: message });
  res.status(status).render('error', { title: 'Algo salió mal', code: status, message });
});

module.exports = app;
