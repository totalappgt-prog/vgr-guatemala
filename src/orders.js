'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const store = require('./store');
const { buildOrderPdf } = require('./pdf');
const { sendEmail } = require('./mailer');
const { customerEmail, ownerEmail, contactEmail } = require('./emails');

const DEPARTMENTS = [
  'Alta Verapaz', 'Baja Verapaz', 'Chimaltenango', 'Chiquimula', 'El Progreso', 'Escuintla',
  'Guatemala', 'Huehuetenango', 'Izabal', 'Jalapa', 'Jutiapa', 'Petén', 'Quetzaltenango',
  'Quiché', 'Retalhuleu', 'Sacatepéquez', 'San Marcos', 'Santa Rosa', 'Sololá',
  'Suchitepéquez', 'Totonicapán', 'Zacapa'
];

const PAYMENT_LABELS = {
  transferencia: 'Transferencia o depósito bancario',
  'contra-entrega': 'Pago contra entrega (sujeto a cobertura)',
  tarjeta: 'Tarjeta de crédito o débito (enlace coordinado)'
};

function clean(value, max = 300) {
  return String(value == null ? '' : value).trim().replace(/\s+/g, ' ').slice(0, max);
}

function baseUrl() {
  return (process.env.STORE_URL || 'http://localhost:3000').replace(/\/$/, '');
}

function fail(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  throw err;
}

function normalizeItems(rawItems) {
  if (!Array.isArray(rawItems) || !rawItems.length) fail('Tu carrito está vacío.');
  if (rawItems.length > 20) fail('El pedido tiene demasiados productos.');
  const merged = new Map();
  for (const raw of rawItems) {
    const id = clean(raw && raw.id, 60);
    const qty = Math.floor(Number(raw && raw.qty));
    const color = clean(raw && raw.color, 40);
    if (!id || !Number.isFinite(qty) || qty < 1 || qty > 20) fail('Hay una cantidad inválida en el carrito.');
    const key = `${id}||${color}`;
    const prev = merged.get(key);
    merged.set(key, { id, color, qty: (prev ? prev.qty : 0) + qty });
  }
  const items = [];
  const stockByProduct = new Map();
  for (const entry of merged.values()) {
    const product = store.findProduct(entry.id);
    if (!product || product.active === false) fail('Uno de los productos ya no está disponible.');
    const colorNames = (Array.isArray(product.colors) ? product.colors : []).map((c) => c.name);
    let color = entry.color;
    if (colorNames.length) {
      if (!color) color = colorNames[0];
      if (!colorNames.includes(color)) fail(`El color "${color}" ya no está disponible para "${product.name}".`);
    } else {
      color = '';
    }
    stockByProduct.set(product.id, (stockByProduct.get(product.id) || 0) + entry.qty);
    const decorated = store.decorateProduct(product);
    items.push({
      productId: product.id,
      name: product.name,
      sku: product.sku || '',
      image: product.image || '',
      color,
      price: decorated.priceNow,
      priceBefore: decorated.priceBefore || decorated.priceNow,
      qty: entry.qty,
      total: decorated.priceNow * entry.qty
    });
  }
  for (const [productId, qty] of stockByProduct) {
    const product = store.findProduct(productId);
    if (Number(product.stock) < qty) fail(`No hay suficiente inventario de "${product.name}". Disponible: ${product.stock}.`);
  }
  return items;
}

function validateCustomer(input) {
  const c = input || {};
  if (clean(c.website, 100)) fail('Solicitud inválida.');
  const name = clean(c.name, 90);
  const phone = clean(c.phone, 25);
  const email = clean(c.email, 120).toLowerCase();
  const nit = clean(c.nit, 20);
  const notes = clean(c.notes, 700);
  const address = clean(c.address, 220);
  const municipality = clean(c.municipality, 90);
  const department = clean(c.department, 60);
  const method = clean(c.shippingMethod, 20);
  const paymentMethod = clean(c.paymentMethod, 30);

  if (name.length < 3) fail('Escribe tu nombre completo.');
  if (phone.replace(/\D/g, '').length < 8) fail('Escribe un teléfono válido.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) fail('Escribe un correo electrónico válido.');
  if (address.length < 6) fail('Escribe una dirección de entrega completa.');
  if (municipality.length < 2) fail('Indica el municipio o zona de entrega.');
  if (!DEPARTMENTS.includes(department)) fail('Selecciona un departamento válido.');
  if (!['capital', 'interior'].includes(method)) fail('Selecciona el tipo de envío.');
  if (!PAYMENT_LABELS[paymentMethod]) fail('Selecciona un método de pago válido.');

  return { name, phone, email, nit, notes, address, municipality, department, method, paymentMethod };
}

function shippingFor(method, subtotalAfterDiscount, settings) {
  const base = method === 'capital' ? Number(settings.shippingCapital) || 0 : Number(settings.shippingInterior) || 0;
  const freeFrom = Number(settings.freeShippingFrom) || 0;
  const free = settings.freeShippingAll === true || (freeFrom > 0 && subtotalAfterDiscount >= freeFrom);
  return {
    cost: free ? 0 : base,
    free,
    days: method === 'capital' ? settings.deliveryCapital : settings.deliveryInterior,
    label: method === 'capital' ? 'Ciudad capital' : 'Interior del país'
  };
}

async function createOrder(payload, meta = {}) {
  const settings = store.settings();
  const customer = validateCustomer(payload);
  const items = normalizeItems(payload.items);

  const listSubtotal = items.reduce((s, it) => s + it.priceBefore * it.qty, 0);
  const subtotal = items.reduce((s, it) => s + it.price * it.qty, 0);
  const discount = Math.max(0, listSubtotal - subtotal);
  const shipping = shippingFor(customer.method, subtotal, settings);
  const total = subtotal + shipping.cost;

  const code = store.nextOrderCode();
  const now = new Date().toISOString();
  const order = {
    id: 'ord_' + crypto.randomBytes(9).toString('hex'),
    code,
    token: crypto.randomBytes(18).toString('hex'),
    status: 'nuevo',
    createdAt: now,
    updatedAt: now,
    customer: {
      name: customer.name,
      phone: customer.phone,
      email: customer.email,
      nit: customer.nit,
      notes: customer.notes
    },
    shipping: {
      method: customer.method,
      methodLabel: shipping.label,
      address: customer.address,
      municipality: customer.municipality,
      department: customer.department,
      cost: shipping.cost,
      free: shipping.free,
      days: shipping.days
    },
    paymentMethod: customer.paymentMethod,
    paymentMethodLabel: PAYMENT_LABELS[customer.paymentMethod],
    items,
    listSubtotal,
    subtotal,
    discount,
    discountLabel: settings.globalDiscountPct > 0 ? (settings.globalDiscountLabel || `${settings.globalDiscountPct}% OFF`) : '',
    shippingCost: shipping.cost,
    total,
    notes: customer.notes,
    adminNotes: '',
    emailStatus: { owner: 'pendiente', customer: 'pendiente', lastError: '' },
    history: [{ at: now, status: 'nuevo', note: 'Pedido recibido en la tienda en línea' }],
    meta: { ip: meta.ip || '', userAgent: clean(meta.userAgent, 250) }
  };

  // Descontar inventario después de validar todo el pedido.
  for (const it of items) {
    const p = store.findProduct(it.productId);
    if (p) p.stock = Math.max(0, Number(p.stock) - it.qty);
  }
  store.save();
  store.addOrder(order);

  // PDF
  let pdfBuffer = null;
  try {
    pdfBuffer = await buildOrderPdf(order, settings);
    fs.writeFileSync(path.join(store.PDF_DIR, `${order.code}.pdf`), pdfBuffer);
  } catch (err) {
    console.error('No se pudo generar el PDF del pedido', order.code, err);
    order.emailStatus.lastError = 'PDF: ' + err.message;
  }

  await sendOrderEmails(order, { settings, pdfBuffer });
  return order;
}

async function sendOrderEmails(order, opts = {}) {
  const settings = opts.settings || store.settings();
  let pdfBuffer = opts.pdfBuffer || null;
  if (!pdfBuffer) {
    const file = path.join(store.PDF_DIR, `${order.code}.pdf`);
    if (fs.existsSync(file)) pdfBuffer = fs.readFileSync(file);
  }
  const attachments = pdfBuffer ? [{ filename: `Pedido-${order.code}-VGR-Guatemala.pdf`, content: pdfBuffer }] : [];
  const orderUrl = `${baseUrl()}/pedido/${encodeURIComponent(order.code)}?token=${order.token}`;
  const adminUrl = `${baseUrl()}/admin/pedidos/${order.id}`;

  const customer = customerEmail(order, settings, orderUrl);
  const owner = ownerEmail(order, settings, adminUrl);

  const results = await Promise.allSettled([
    sendEmail({ to: order.customer.email, subject: customer.subject, html: customer.html, attachments }),
    sendEmail({ to: settings.email, subject: owner.subject, html: owner.html, attachments, replyTo: order.customer.email })
  ]);

  const status = { owner: 'enviado', customer: 'enviado', lastError: '' };
  if (results[0].status === 'rejected') {
    status.customer = 'error';
    status.lastError = String(results[0].reason && results[0].reason.message || results[0].reason).slice(0, 300);
    console.error('Error al enviar correo al cliente', order.code, status.lastError);
  }
  if (results[1].status === 'rejected') {
    status.owner = 'error';
    status.lastError = [status.lastError, String(results[1].reason && results[1].reason.message || results[1].reason)].filter(Boolean).join(' | ').slice(0, 300);
    console.error('Error al enviar correo al negocio', order.code, status.lastError);
  }
  store.updateOrder(order.id, { emailStatus: status, updatedAt: new Date().toISOString() });
  return status;
}

async function saveContactMessage(payload) {
  const settings = store.settings();
  if (clean(payload.website, 100)) fail('Solicitud inválida.');
  const msg = {
    id: 'msg_' + crypto.randomBytes(8).toString('hex'),
    name: clean(payload.name, 90),
    email: clean(payload.email, 120).toLowerCase(),
    phone: clean(payload.phone, 25),
    message: clean(payload.message, 1200),
    createdAt: new Date().toISOString(),
    read: false
  };
  if (msg.name.length < 2) fail('Escribe tu nombre.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(msg.email)) fail('Escribe un correo válido.');
  if (msg.message.length < 5) fail('Escribe tu mensaje.');
  const db = store.get();
  db.messages.unshift(msg);
  store.save();
  try {
    const mail = contactEmail(msg, settings);
    await sendEmail({ to: settings.email, subject: mail.subject, html: mail.html, replyTo: msg.email });
  } catch (err) {
    console.error('No se pudo enviar el correo de contacto', err.message);
  }
  return msg;
}

module.exports = {
  DEPARTMENTS,
  PAYMENT_LABELS,
  createOrder,
  sendOrderEmails,
  saveContactMessage,
  baseUrl
};
