'use strict';

const fs = require('fs');
const path = require('path');
const { Resend } = require('resend');

let resend = null;
function getResend() {
  if (resend) return resend;
  if (!process.env.RESEND_API_KEY) return null;
  resend = new Resend(process.env.RESEND_API_KEY);
  return resend;
}

const FROM = process.env.RESEND_FROM || 'VGR Guatemala <pedidos@totalappgt.online>';
const OUTBOX = path.join(require('./store').DATA_DIR, 'outbox');

async function sendEmail({ to, subject, html, text, attachments, replyTo, from }) {
  if (!to) throw new Error('Falta el destinatario');
  const client = getResend();
  if (!client) {
    fs.mkdirSync(OUTBOX, { recursive: true });
    const filename = `${Date.now()}-${String(subject || 'correo').replace(/[^a-z0-9]+/gi, '-').slice(0, 60)}.html`;
    fs.writeFileSync(path.join(OUTBOX, filename), html || text || '', 'utf8');
    console.log(`[correo simulado] ${subject} -> ${to} (${filename})`);
    return { id: 'simulado-' + Date.now(), simulated: true, filename };
  }
  const { data, error } = await client.emails.send({
    from: from || FROM,
    to: Array.isArray(to) ? to : [to],
    subject: subject || '(sin asunto)',
    html: html || undefined,
    text: text || undefined,
    replyTo: replyTo || process.env.OWNER_EMAIL || undefined,
    attachments: attachments || undefined
  });
  if (error) throw new Error(error.message || JSON.stringify(error));
  return data;
}

module.exports = { sendEmail };
