'use strict';

function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function money(n) {
  return 'Q' + Number(n || 0).toLocaleString('es-GT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function itemsRows(order) {
  return (order.items || []).map((it, i) => `
    <tr>
      <td style="padding:10px 12px;border-bottom:1px solid #e6ebe9;font:13px Arial,sans-serif;color:#141718;${i % 2 ? 'background:#f8faf9;' : ''}">
        <strong>${esc(it.name)}</strong>${it.color ? `<br><span style="color:#0d9b8c;font-size:11px">Color: ${esc(it.color)}</span>` : ''}<br><span style="color:#7a8486;font-size:11px">${esc(it.sku || '')}</span>
      </td>
      <td style="padding:10px 12px;border-bottom:1px solid #e6ebe9;font:13px Arial,sans-serif;color:#141718;text-align:center;${i % 2 ? 'background:#f8faf9;' : ''}">${it.qty}</td>
      <td style="padding:10px 12px;border-bottom:1px solid #e6ebe9;font:13px Arial,sans-serif;color:#141718;text-align:right;${i % 2 ? 'background:#f8faf9;' : ''}">${money(it.total)}</td>
    </tr>`).join('');
}

function shell(settings, title, intro, order, bodyExtra, ctaUrl, ctaLabel) {
  const c = order.customer || {};
  const ship = order.shipping || {};
  return `<!doctype html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#eef1f0;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef1f0;padding:24px 12px;">
<tr><td align="center">
<table role="presentation" width="620" cellpadding="0" cellspacing="0" style="max-width:620px;width:100%;background:#ffffff;border-radius:14px;overflow:hidden;box-shadow:0 8px 30px rgba(0,0,0,.08);">
  <tr><td style="background:#0a0c0d;padding:28px 32px;">
    <table width="100%" cellpadding="0" cellspacing="0"><tr>
      <td><div style="font:italic 900 30px Arial,sans-serif;color:#ffffff;letter-spacing:-1px;">VGR</div>
      <div style="font:700 9px Arial,sans-serif;color:#18d8c4;letter-spacing:4px;margin-top:2px;">GUATEMALA</div></td>
      <td align="right"><div style="font:700 9px Arial,sans-serif;color:#9aa4a6;letter-spacing:2px;">TIENDA EN LÍNEA</div>
      <div style="font:700 13px Arial,sans-serif;color:#ffffff;margin-top:5px;">${esc(order.code)}</div></td>
    </tr></table>
  </td></tr>
  <tr><td style="height:4px;background:#18d8c4;"></td></tr>
  <tr><td style="padding:34px 32px 8px;">
    <h1 style="margin:0 0 10px;font:800 25px Arial,sans-serif;color:#0a0c0d;line-height:1.15;">${esc(title)}</h1>
    <p style="margin:0;font:14px/1.65 Arial,sans-serif;color:#4f585a;">${intro}</p>
  </td></tr>
  <tr><td style="padding:24px 32px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e2e8e6;border-radius:10px;overflow:hidden;">
      <tr><td style="padding:14px 16px;background:#f7f9f8;font:11px Arial,sans-serif;color:#7a8486;text-transform:uppercase;letter-spacing:1.2px;">Pedido</td>
      <td style="padding:14px 16px;background:#f7f9f8;font:700 12px Arial,sans-serif;color:#141718;text-align:right;">${esc(order.code)} · ${new Date(order.createdAt).toLocaleDateString('es-GT', { day: '2-digit', month: 'long', year: 'numeric' })}</td></tr>
      <tr><td colspan="2" style="padding:0;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
          <tr><td style="width:55%;padding:14px 16px;font:13px Arial,sans-serif;color:#4f585a;vertical-align:top;border-top:1px solid #e6ebe9;">
            <strong style="color:#141718;">${esc(c.name)}</strong><br>${esc(c.phone)}<br>${esc(c.email)}${c.nit ? '<br>NIT: ' + esc(c.nit) : ''}
          </td>
          <td style="width:45%;padding:14px 16px;font:13px/1.55 Arial,sans-serif;color:#4f585a;vertical-align:top;border-top:1px solid #e6ebe9;">
            <strong style="color:#141718;">${ship.method === 'capital' ? 'Ciudad capital' : 'Interior del país'}</strong><br>
            ${esc(ship.address)}<br>${esc([ship.municipality, ship.department].filter(Boolean).join(', '))}<br>
            <span style="color:#7a8486;">${esc(ship.days || '')}</span>
          </td></tr>
        </table>
      </td></tr>
    </table>
  </td></tr>
  <tr><td style="padding:24px 32px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e2e8e6;border-radius:10px;overflow:hidden;">
      <tr><td style="background:#0a0c0d;padding:10px 12px;font:700 10px Arial,sans-serif;color:#ffffff;letter-spacing:1px;">PRODUCTO</td>
      <td style="background:#0a0c0d;padding:10px 12px;font:700 10px Arial,sans-serif;color:#ffffff;text-align:center;">CANT.</td>
      <td style="background:#0a0c0d;padding:10px 12px;font:700 10px Arial,sans-serif;color:#ffffff;text-align:right;">TOTAL</td></tr>
      ${itemsRows(order)}
      <tr><td colspan="2" style="padding:12px;font:13px Arial,sans-serif;color:#4f585a;text-align:right;">Subtotal</td><td style="padding:12px;font:13px Arial,sans-serif;color:#141718;text-align:right;">${money(order.subtotal)}</td></tr>
      ${order.discount ? `<tr><td colspan="2" style="padding:0 12px 10px;font:13px Arial,sans-serif;color:#0d9b8c;text-align:right;">Descuento</td><td style="padding:0 12px 10px;font:13px Arial,sans-serif;color:#0d9b8c;text-align:right;">-${money(order.discount)}</td></tr>` : ''}
      <tr><td colspan="2" style="padding:0 12px 10px;font:13px Arial,sans-serif;color:#4f585a;text-align:right;">Envío</td><td style="padding:0 12px 10px;font:13px Arial,sans-serif;color:#141718;text-align:right;">${order.shippingCost ? money(order.shippingCost) : 'Gratis'}</td></tr>
      <tr><td colspan="2" style="padding:14px 12px;background:#f7f9f8;font:700 14px Arial,sans-serif;color:#141718;text-align:right;">TOTAL</td><td style="padding:14px 12px;background:#f7f9f8;font:800 16px Arial,sans-serif;color:#0a0c0d;text-align:right;">${money(order.total)}</td></tr>
    </table>
  </td></tr>
  <tr><td style="padding:22px 32px 0;">
    <div style="border-left:3px solid #18d8c4;background:#f5fbf9;padding:12px 16px;font:13px/1.6 Arial,sans-serif;color:#3c4648;">
      <strong style="color:#141718;">Pago:</strong> ${esc(order.paymentMethodLabel || order.paymentMethod)}<br>
      ${esc(settings.paymentNote || '')}
    </div>
    ${order.notes ? `<div style="margin-top:12px;font:12px/1.6 Arial,sans-serif;color:#7a8486;"><strong style="color:#4f585a;">Notas:</strong> ${esc(order.notes)}</div>` : ''}
  </td></tr>
  ${bodyExtra || ''}
  ${ctaUrl ? `<tr><td align="center" style="padding:26px 32px 8px;">
    <a href="${esc(ctaUrl)}" style="display:inline-block;background:#0a0c0d;color:#ffffff;text-decoration:none;font:700 13px Arial,sans-serif;padding:14px 28px;border-radius:8px;letter-spacing:.3px;">${esc(ctaLabel || 'Ver pedido')}</a>
  </td></tr>` : ''}
  <tr><td style="padding:26px 32px 30px;">
    <p style="margin:0;font:12px/1.7 Arial,sans-serif;color:#7a8486;text-align:center;">
      ${esc(settings.brandName)} · ${esc(settings.owner)}<br>
      ${esc(settings.phone)} · ${esc(settings.email)}<br>
      ${esc(settings.address)}
    </p>
    <p style="margin:14px 0 0;font:10px/1.6 Arial,sans-serif;color:#a3acad;text-align:center;">
      Este correo fue generado automáticamente por la tienda en línea. Adjuntamos la constancia del pedido en PDF.
    </p>
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
}

function customerEmail(order, settings, orderUrl) {
  const intro = `Hola ${esc(order.customer.name.split(' ')[0])}, recibimos tu pedido. Adjuntamos la constancia en PDF y nos comunicaremos contigo al <strong>${esc(settings.phone)}</strong> para confirmar el pago y coordinar la entrega.`;
  return {
    subject: `Pedido ${order.code} recibido · ${settings.brandName}`,
    html: shell(settings, '¡Tu pedido está registrado!', intro, order,
      `<tr><td style="padding:20px 32px 0;"><p style="margin:0;font:13px/1.7 Arial,sans-serif;color:#4f585a;text-align:center;">Guarda tu número de pedido <strong style="color:#141718;">${esc(order.code)}</strong>. Si tienes alguna duda, escríbenos por WhatsApp al ${esc(settings.phone)}.</p></td></tr>`,
      orderUrl, 'Ver mi pedido')
  };
}

function ownerEmail(order, settings, adminUrl) {
  const intro = `Se registró un nuevo pedido en la tienda. Revisa los datos, confirma el pago y contacta a la persona para coordinar la entrega.`;
  return {
    subject: `Nuevo pedido ${order.code} · ${money(order.total)} · ${order.customer.name}`,
    html: shell(settings, 'Nuevo pedido recibido', intro, order,
      `<tr><td style="padding:18px 32px 0;"><div style="background:#0a0c0d;border-radius:10px;padding:16px 18px;font:13px/1.7 Arial,sans-serif;color:#dfe7e5;">
        <strong style="color:#18d8c4;">Acción sugerida:</strong> confirmar pago por ${esc(order.paymentMethodLabel || order.paymentMethod)}, verificar stock y responder al cliente al ${esc(order.customer.phone)}.
      </div></td></tr>`,
      adminUrl, 'Abrir en el panel')
  };
}

function contactEmail(msg, settings) {
  return {
    subject: `Nuevo mensaje de ${msg.name} · ${settings.brandName}`,
    html: `<!doctype html><html lang="es"><body style="margin:0;background:#eef1f0;padding:24px;font-family:Arial,sans-serif;">
      <div style="max-width:600px;margin:auto;background:#fff;border-radius:12px;overflow:hidden;">
        <div style="background:#0a0c0d;padding:24px 28px;color:#fff;"><div style="font:italic 900 26px Arial;color:#fff;">VGR</div><div style="font:700 9px Arial;color:#18d8c4;letter-spacing:4px;">GUATEMALA</div></div>
        <div style="height:4px;background:#18d8c4;"></div>
        <div style="padding:28px;">
          <h2 style="margin:0 0 14px;font-size:20px;color:#0a0c0d;">Nuevo mensaje de contacto</h2>
          <p style="font-size:14px;color:#4f585a;line-height:1.7;"><strong>Nombre:</strong> ${esc(msg.name)}<br>
          <strong>Correo:</strong> ${esc(msg.email)}<br>
          <strong>Teléfono:</strong> ${esc(msg.phone || 'No indicado')}<br>
          <strong>Fecha:</strong> ${new Date(msg.createdAt).toLocaleString('es-GT')}</p>
          <div style="background:#f7f9f8;border-left:3px solid #18d8c4;padding:14px 16px;font-size:14px;line-height:1.7;color:#141718;white-space:pre-wrap;">${esc(msg.message)}</div>
          <p style="margin-top:20px;font-size:12px;color:#7a8486;">Responde directamente a ${esc(msg.email)}.</p>
        </div>
      </div></body></html>`
  };
}

module.exports = { customerEmail, ownerEmail, contactEmail, esc, money };
