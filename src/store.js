'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const { defaultPages, defaultProducts } = require('./content');

const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const DB_FILE = path.join(DATA_DIR, 'db.json');
const PDF_DIR = path.join(DATA_DIR, 'pdfs');
const UPLOAD_DIR = path.join(DATA_DIR, 'uploads');

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(PDF_DIR, { recursive: true });
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

const defaultSettings = {
  brandName: 'VGR Guatemala',
  legalName: 'Gabriel Paredes',
  owner: 'Gabriel Paredes',
  nit: '',
  email: 'gabrielpalma1237@gmail.com',
  phone: '+502 4209 5206',
  whatsapp: '50242095206',
  address: 'Ciudad de Guatemala, Guatemala',
  hours: 'Lunes a sábado · 9:00 a 18:00',
  instagram: '',
  facebook: '',
  tiktok: '',
  currency: 'GTQ',
  shippingCapital: 35,
  shippingInterior: 65,
  freeShippingFrom: 1000,
  freeShippingAll: false,
  deliveryCapital: '1 a 2 días hábiles',
  deliveryInterior: '3 a 5 días hábiles',
  bankName: '',
  bankAccount: '',
  bankHolder: 'Gabriel Paredes',
  paymentNote: 'Transferencia bancaria, depósito o pago contra entrega coordinado.',
  announcement: 'Envío a todo Guatemala · Pago contra entrega · +502 4209 5206',
  heroEyebrow: 'Potencia profesional · Hecho para barberos',
  heroTitle: 'POTENCIA PROFESIONAL. PRECIO DIRECTO.',
  heroText: 'Herramientas VGR que aguantan el ritmo de tu barbería. Importación directa, precio sin intermediarios y entrega en todo Guatemala.',
  globalDiscountPct: 0,
  globalDiscountLabel: '',
  categories: ['Máquinas', 'Sets', 'Barbería', 'Belleza', 'Mascotas', 'Accesorios'],
  pages: defaultPages,
  admin: null,
  seedImagesDone: false
};

let db = null;

function deepMerge(base, extra) {
  if (Array.isArray(base)) return Array.isArray(extra) ? extra : base;
  if (base && typeof base === 'object') {
    const out = { ...base };
    if (extra && typeof extra === 'object') {
      for (const [k, v] of Object.entries(extra)) {
        out[k] = k in out ? deepMerge(out[k], v) : v;
      }
    }
    return out;
  }
  return extra === undefined ? base : extra;
}

function seedDatabase() {
  const adminEmail = (process.env.ADMIN_EMAIL || 'gabrielpalma1237@gmail.com').trim().toLowerCase();
  const adminPassword = process.env.ADMIN_PASSWORD || 'cambiar-esta-clave';
  return {
    version: 1,
    createdAt: new Date().toISOString(),
    settings: {
      ...defaultSettings,
      email: process.env.OWNER_EMAIL || defaultSettings.email,
      admin: {
        email: adminEmail,
        passwordHash: bcrypt.hashSync(adminPassword, 10),
        updatedAt: new Date().toISOString()
      }
    },
    products: defaultProducts.map((p) => ({
      ...p,
      updatedAt: p.createdAt,
      gallery: p.gallery || [],
      colors: p.colors || []
    })),
    orders: [],
    messages: [],
    media: [],
    counters: { order: 1000 }
  };
}

function load() {
  if (!fs.existsSync(DB_FILE)) {
    db = seedDatabase();
    save();
    return;
  }
  try {
    db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
  } catch (err) {
    const backup = DB_FILE + '.broken-' + Date.now();
    fs.copyFileSync(DB_FILE, backup);
    db = seedDatabase();
    save();
    console.error('Base de datos dañada. Respaldo creado en', backup);
    return;
  }

  db.settings = deepMerge(defaultSettings, db.settings || {});
  db.settings.pages = deepMerge(defaultPages, db.settings.pages || {});
  db.settings.categories = Array.isArray(db.settings.categories) && db.settings.categories.length
    ? db.settings.categories
    : defaultSettings.categories;
  db.products = Array.isArray(db.products) ? db.products : [];
  db.orders = Array.isArray(db.orders) ? db.orders : [];
  db.messages = Array.isArray(db.messages) ? db.messages : [];
  db.media = Array.isArray(db.media) ? db.media : [];
  db.counters = db.counters || { order: 1000 };

  if (!db.settings.admin) {
    const adminEmail = (process.env.ADMIN_EMAIL || 'gabrielpalma1237@gmail.com').trim().toLowerCase();
    const adminPassword = process.env.ADMIN_PASSWORD || 'cambiar-esta-clave';
    db.settings.admin = {
      email: adminEmail,
      passwordHash: bcrypt.hashSync(adminPassword, 10),
      updatedAt: new Date().toISOString()
    };
  }

  // Si aún no hay productos, sembrar el catálogo inicial.
  if (!db.products.length) {
    db.products = defaultProducts.map((p) => ({
      ...p,
      updatedAt: p.createdAt,
      gallery: p.gallery || [],
      colors: p.colors || []
    }));
  }
  for (const product of db.products) {
    if (!Array.isArray(product.gallery)) product.gallery = [];
    if (!Array.isArray(product.colors)) product.colors = [];
  }

  save();
}

function save() {
  const tmp = DB_FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db, null, 2), 'utf8');
  fs.renameSync(tmp, DB_FILE);
}

function get() {
  return db;
}

function settings() {
  return db.settings;
}

function products({ activeOnly = false } = {}) {
  return db.products
    .filter((p) => (activeOnly ? p.active !== false : true))
    .slice()
    .sort((a, b) => (b.featured ? 1 : 0) - (a.featured ? 1 : 0) || new Date(b.createdAt) - new Date(a.createdAt));
}

function globalDiscountPct() {
  const pct = Number(db.settings.globalDiscountPct) || 0;
  return Math.min(90, Math.max(0, pct));
}

function decorateProduct(p) {
  const pct = globalDiscountPct();
  const base = Number(p.price) || 0;
  const discounted = Math.round(base * (1 - pct / 100));
  const compare = Number(p.compareAt) || 0;
  const before = compare > base ? compare : pct > 0 ? base : 0;
  const images = [p.image, ...(Array.isArray(p.gallery) ? p.gallery : [])]
    .filter(Boolean)
    .filter((v, i, arr) => arr.indexOf(v) === i)
    .slice(0, 3);
  const colors = (Array.isArray(p.colors) ? p.colors : [])
    .filter((c) => c && c.name && /^#[0-9a-f]{6}$/i.test(c.hex || ''))
    .slice(0, 8);
  return {
    ...p,
    images: images.length ? images : [p.image].filter(Boolean),
    colors,
    priceNow: discounted,
    priceBefore: before,
    discountPct: before > discounted ? Math.round((1 - discounted / before) * 100) : 0,
    url: '/producto/' + encodeURIComponent(p.slug),
    available: p.active !== false && Number(p.stock) > 0,
    stockLabel: Number(p.stock) > 0 ? (Number(p.stock) <= 3 ? 'Últimas unidades' : 'Disponible') : 'Agotado'
  };
}

function decoratedProducts(opts) {
  return products(opts).map(decorateProduct);
}

function findProduct(idOrSlug) {
  return db.products.find((p) => p.id === idOrSlug || p.slug === idOrSlug);
}

function nextOrderCode() {
  const year = new Date().getFullYear();
  db.counters.order = (Number(db.counters.order) || 1000) + 1;
  let code = `VGR-${year}-${db.counters.order}`;
  while (db.orders.some((o) => o.code === code)) {
    db.counters.order += 1;
    code = `VGR-${year}-${db.counters.order}`;
  }
  save();
  return code;
}

function addOrder(order) {
  db.orders.unshift(order);
  save();
  return order;
}

function updateOrder(id, patch) {
  const idx = db.orders.findIndex((o) => o.id === id || o.code === id);
  if (idx === -1) return null;
  db.orders[idx] = { ...db.orders[idx], ...patch, updatedAt: new Date().toISOString() };
  save();
  return db.orders[idx];
}

function stats() {
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const startMonth = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const valid = db.orders.filter((o) => o.status !== 'cancelado');
  const today = valid.filter((o) => new Date(o.createdAt).getTime() >= startToday);
  const month = valid.filter((o) => new Date(o.createdAt).getTime() >= startMonth);
  const pending = db.orders.filter((o) => ['nuevo', 'confirmado', 'preparando'].includes(o.status));
  const revenueMonth = month.reduce((s, o) => s + (Number(o.total) || 0), 0);
  const lowStock = db.products.filter((p) => p.active !== false && Number(p.stock) <= 3);
  const last7 = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
    const next = new Date(d.getTime() + 86400000);
    const count = valid.filter((o) => {
      const t = new Date(o.createdAt).getTime();
      return t >= d.getTime() && t < next.getTime();
    }).length;
    last7.push({ label: d.toLocaleDateString('es-GT', { weekday: 'short' }), count });
  }
  return {
    totalOrders: db.orders.length,
    todayOrders: today.length,
    monthOrders: month.length,
    pendingOrders: pending.length,
    revenueMonth,
    todayRevenue: today.reduce((s, o) => s + (Number(o.total) || 0), 0),
    lowStock,
    last7,
    products: db.products.length,
    activeProducts: db.products.filter((p) => p.active !== false).length
  };
}

load();

module.exports = {
  DATA_DIR,
  DB_FILE,
  PDF_DIR,
  UPLOAD_DIR,
  get,
  save,
  settings,
  products,
  decorateProduct,
  decoratedProducts,
  findProduct,
  nextOrderCode,
  addOrder,
  updateOrder,
  stats,
  globalDiscountPct,
  defaultSettings
};
