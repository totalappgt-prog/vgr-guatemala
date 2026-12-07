'use strict';

const PDFDocument = require('pdfkit');
const path = require('path');

const FONT_DIR = path.join(__dirname, '..', 'assets', 'fonts');
const FONT_REGULAR = 'VGR-Regular';
const FONT_BOLD = 'VGR-Bold';
const FONT_BOLD_ITALIC = 'VGR-BoldItalic';

const CYAN = '#18d8c4';
const INK = '#0b0d0e';
const MUTED = '#6b7476';
const LIGHT = '#f2f5f4';
const LINE = '#dfe5e3';

function money(n) {
  return 'Q' + Number(n || 0).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function fecha(iso) {
  return new Date(iso).toLocaleString('es-GT', {
    day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}

function statusLabel(status) {
  return ({
    nuevo: 'NUEVO',
    confirmado: 'CONFIRMADO',
    preparando: 'EN PREPARACIÓN',
    enviado: 'ENVIADO',
    entregado: 'ENTREGADO',
    cancelado: 'CANCELADO'
  })[status] || String(status || '').toUpperCase();
}

function buildOrderPdf(order, settings) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 42, bufferPages: true, info: {
      Title: `Pedido ${order.code} - VGR Guatemala`,
      Author: 'VGR Guatemala',
      Subject: 'Constancia de pedido'
    } });
    doc.registerFont(FONT_REGULAR, path.join(FONT_DIR, 'Inter-Regular.ttf'));
    doc.registerFont(FONT_BOLD, path.join(FONT_DIR, 'Inter-Bold.ttf'));
    doc.registerFont(FONT_BOLD_ITALIC, path.join(FONT_DIR, 'Inter-BoldItalic.ttf'));
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width;
    const left = 42;
    const right = pageW - 42;
    const contentW = right - left;

    function header() {
      doc.rect(0, 0, pageW, 108).fill(INK);
      doc.fillColor('#ffffff').font(FONT_BOLD_ITALIC).fontSize(31).text('VGR', left, 30);
      doc.fillColor(CYAN).font(FONT_BOLD).fontSize(7.5).text('G U A T E M A L A', left + 2, 66, { characterSpacing: 2.6 });
      doc.fillColor('#ffffff').font(FONT_BOLD).fontSize(8).text('TIENDA EN LÍNEA', right - 190, 34, { width: 190, align: 'right' });
      doc.fillColor('#9aa4a6').font(FONT_REGULAR).fontSize(8).text('Herramientas profesionales de barbería y belleza', right - 260, 49, { width: 260, align: 'right' });
      doc.fillColor('#ffffff').font(FONT_BOLD).fontSize(10).text(order.code, right - 190, 66, { width: 190, align: 'right' });
      doc.rect(0, 108, pageW, 3).fill(CYAN);
    }

    function footer() {
      const range = doc.bufferedPageRange();
      for (let i = 0; i < range.count; i++) {
        doc.switchToPage(range.start + i);
        const previousBottom = doc.page.margins.bottom;
        doc.page.margins.bottom = 0;
        const y = doc.page.height - 30;
        doc.strokeColor(LINE).lineWidth(0.7).moveTo(left, y - 10).lineTo(right, y - 10).stroke();
        doc.fillColor(MUTED).font(FONT_REGULAR).fontSize(7)
          .text(`${settings.brandName} · ${settings.phone} · ${settings.email}`, left, y, { width: contentW - 70, lineBreak: false })
          .text(`Página ${i + 1} de ${range.count}`, right - 70, y, { width: 70, align: 'right', lineBreak: false });
        doc.page.margins.bottom = previousBottom;
      }
    }

    function sectionTitle(text, y) {
      doc.fillColor(INK).font(FONT_BOLD).fontSize(9).text(text.toUpperCase(), left, y, { characterSpacing: 0.8 });
      doc.rect(left, y + 12, 28, 2).fill(CYAN);
      return y + 22;
    }

    function box(title, lines, x, y, w, h) {
      doc.roundedRect(x, y, w, h, 5).fillAndStroke('#fafbfb', LINE);
      doc.fillColor(CYAN).font(FONT_BOLD).fontSize(7).text(title.toUpperCase(), x + 12, y + 11, { width: w - 24, characterSpacing: 0.8 });
      let yy = y + 26;
      for (const line of lines) {
        if (!line) continue;
        const value = line.value || '—';
        doc.font(FONT_BOLD).fontSize(8);
        const valueHeight = doc.heightOfString(String(value), { width: w - 98 });
        doc.fillColor(MUTED).font(FONT_REGULAR).fontSize(7.5).text(line.label, x + 12, yy, { width: 72 });
        doc.fillColor(INK).font(FONT_BOLD).fontSize(8).text(String(value), x + 86, yy, { width: w - 98 });
        yy += Math.max(14, valueHeight + 4);
      }
    }

    header();

    doc.fillColor(INK).font(FONT_BOLD).fontSize(19).text('CONSTANCIA DE PEDIDO', left, 132);
    doc.fillColor(MUTED).font(FONT_REGULAR).fontSize(8).text(`Emitido el ${fecha(order.createdAt)}`, left, 157);
    doc.roundedRect(right - 108, 130, 108, 22, 11).fill(CYAN);
    doc.fillColor(INK).font(FONT_BOLD).fontSize(7.5).text(statusLabel(order.status), right - 108, 137, { width: 108, align: 'center', characterSpacing: 0.5 });

    const c = order.customer || {};
    const ship = order.shipping || {};
    const boxY = 184;
    box('Datos del cliente', [
      { label: 'Nombre', value: c.name },
      { label: 'Teléfono', value: c.phone },
      { label: 'Correo', value: c.email },
      { label: 'NIT', value: c.nit || 'CF' }
    ], left, boxY, 245, 126);

    box('Datos de entrega', [
      { label: 'Vía', value: ship.method === 'capital' ? 'Ciudad capital' : 'Interior del país' },
      { label: 'Dirección', value: ship.address },
      { label: 'Ubicación', value: [ship.municipality, ship.department].filter(Boolean).join(', ') },
      { label: 'Entrega', value: ship.days }
    ], right - 245, boxY, 245, 126);

    let y = 328;
    y = sectionTitle('Detalle del pedido', y);

    const cols = { desc: left + 8, sku: left + 240, qty: left + 310, price: left + 352, total: left + 420 };
    const widths = { desc: 225, sku: 62, qty: 34, price: 66, total: 85 };
    doc.rect(left, y, contentW, 24).fill(INK);
    doc.fillColor('#ffffff').font(FONT_BOLD).fontSize(7.5);
    doc.text('PRODUCTO', cols.desc, y + 8, { width: widths.desc });
    doc.text('SKU', cols.sku, y + 8, { width: widths.sku });
    doc.text('CANT.', cols.qty, y + 8, { width: widths.qty, align: 'right' });
    doc.text('PRECIO', cols.price, y + 8, { width: widths.price, align: 'right' });
    doc.text('TOTAL', cols.total, y + 8, { width: widths.total, align: 'right' });
    y += 24;

    const items = Array.isArray(order.items) ? order.items : [];
    items.forEach((it, idx) => {
      doc.font(FONT_REGULAR).fontSize(8);
      const nameH = doc.heightOfString(it.name, { width: widths.desc });
      const colorH = it.color ? 9 : 0;
      const rowH = Math.max(30, nameH + colorH + 14);
      if (y + rowH > 640) {
        doc.addPage();
        header();
        y = 132;
        doc.rect(left, y, contentW, 24).fill(INK);
        doc.fillColor('#ffffff').font(FONT_BOLD).fontSize(7.5);
        doc.text('PRODUCTO', cols.desc, y + 8, { width: widths.desc });
        doc.text('SKU', cols.sku, y + 8, { width: widths.sku });
        doc.text('CANT.', cols.qty, y + 8, { width: widths.qty, align: 'right' });
        doc.text('PRECIO', cols.price, y + 8, { width: widths.price, align: 'right' });
        doc.text('TOTAL', cols.total, y + 8, { width: widths.total, align: 'right' });
        y += 24;
      }
      if (idx % 2 === 1) doc.rect(left, y, contentW, rowH).fill('#f7f9f8');
      doc.fillColor(INK).font(FONT_BOLD).fontSize(8).text(it.name, cols.desc, y + 6, { width: widths.desc });
      if (it.color) {
        doc.fillColor(MUTED).font(FONT_REGULAR).fontSize(6.5).text('Color: ' + it.color, cols.desc, y + 6 + nameH + 2, { width: widths.desc });
      }
      doc.fillColor(MUTED).font(FONT_REGULAR).fontSize(7).text(it.sku || '—', cols.sku, y + 7, { width: widths.sku });
      doc.fillColor(INK).font(FONT_REGULAR).fontSize(8).text(String(it.qty), cols.qty, y + 7, { width: widths.qty, align: 'right' });
      doc.text(money(it.price), cols.price, y + 7, { width: widths.price, align: 'right' });
      doc.font(FONT_BOLD).text(money(it.total), cols.total, y + 7, { width: widths.total, align: 'right' });
      doc.strokeColor(LINE).lineWidth(0.5).moveTo(left, y + rowH).lineTo(right, y + rowH).stroke();
      y += rowH;
    });

    // Totales
    y += 10;
    if (y > 690) { doc.addPage(); header(); y = 132; }
    const totX = right - 220;
    const totW = 220;
    doc.fillColor(MUTED).font(FONT_REGULAR).fontSize(8.5);
    const lines = [
      ['Subtotal', money(order.subtotal)],
      ...(order.discount ? [[`Descuento${order.discountLabel ? ' · ' + order.discountLabel : ''}`, '-' + money(order.discount)]] : []),
      ['Envío', order.shippingCost ? money(order.shippingCost) : 'Gratis']
    ];
    lines.forEach(([label, val]) => {
      doc.fillColor(MUTED).text(label, totX, y, { width: 140 });
      doc.fillColor(INK).text(val, totX + 140, y, { width: 80, align: 'right' });
      y += 15;
    });
    doc.rect(totX, y + 2, totW, 30).fill(INK);
    doc.fillColor('#ffffff').font(FONT_BOLD).fontSize(9).text('TOTAL', totX + 12, y + 12);
    doc.fillColor(CYAN).font(FONT_BOLD).fontSize(13).text(money(order.total), totX + 110, y + 9, { width: 98, align: 'right' });
    y += 44;

    // Pago y notas
    if (y > 660) { doc.addPage(); header(); y = 132; }
    doc.roundedRect(left, y, contentW, order.notes ? 72 : 46, 5).fillAndStroke('#f7f9f8', LINE);
    doc.fillColor(CYAN).font(FONT_BOLD).fontSize(7).text('PAGO', left + 12, y + 10, { characterSpacing: 0.8 });
    doc.fillColor(INK).font(FONT_BOLD).fontSize(8.5).text(order.paymentMethodLabel || order.paymentMethod || 'A coordinar', left + 12, y + 22, { width: 250 });
    doc.fillColor(MUTED).font(FONT_REGULAR).fontSize(7.5).text(settings.paymentNote || '', left + 12, y + 35, { width: contentW - 24 });
    if (order.notes) {
      doc.fillColor(CYAN).font(FONT_BOLD).fontSize(7).text('NOTAS DEL CLIENTE', left + 12, y + 53, { characterSpacing: 0.8 });
      doc.fillColor(INK).font(FONT_REGULAR).fontSize(8).text(order.notes, left + 115, y + 52, { width: contentW - 130 });
    }

    y += (order.notes ? 72 : 46) + 16;
    if (y < 700) {
      doc.fillColor(MUTED).font(FONT_REGULAR).fontSize(8).text(
        'Gracias por tu compra. Nos comunicaremos contigo para confirmar el pago y coordinar la entrega. ' +
        'Conserva esta constancia y el número de pedido para cualquier consulta.',
        left, y, { width: contentW, align: 'center', lineGap: 3 }
      );
    }

    footer();
    doc.end();
  });
}

module.exports = { buildOrderPdf, money };
