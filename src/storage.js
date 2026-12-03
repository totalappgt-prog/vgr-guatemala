'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { S3Client, PutObjectCommand, DeleteObjectCommand, GetObjectCommand } = require('@aws-sdk/client-s3');

const UPLOAD_DIR = path.join(require('./store').DATA_DIR, 'uploads');
const PREFIX = (process.env.R2_PREFIX || 'vgr-gt').replace(/^\/+|\/+$/g, '');
const BUCKET = process.env.R2_BUCKET || '';
const PUBLIC_URL = (process.env.R2_PUBLIC_URL || '').replace(/\/$/, '');

let client = null;
function getClient() {
  if (client) return client;
  if (!process.env.R2_ACCOUNT_ID || !process.env.R2_ACCESS_KEY_ID || !process.env.R2_SECRET_ACCESS_KEY || !BUCKET) {
    return null;
  }
  client = new S3Client({
    region: 'auto',
    endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID,
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY
    }
  });
  return client;
}

function r2Enabled() {
  return Boolean(getClient());
}

const EXT_BY_TYPE = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/svg+xml': '.svg'
};

function safeExt(originalName, contentType) {
  const fromName = path.extname(originalName || '').toLowerCase();
  if (['.jpg', '.jpeg', '.png', '.webp', '.gif'].includes(fromName)) return fromName === '.jpeg' ? '.jpg' : fromName;
  return EXT_BY_TYPE[contentType] || '.jpg';
}

function publicUrl(key) {
  if (PUBLIC_URL) return `${PUBLIC_URL}/${key}`;
  return `/media/${key}`;
}

async function uploadBuffer(buffer, originalName, prefix, contentType) {
  const ext = safeExt(originalName, contentType);
  const name = crypto.randomBytes(16).toString('hex') + ext;
  const folder = (prefix || 'productos').replace(/^\/+|\/+$/g, '');
  const key = `${PREFIX}/${folder}/${name}`;
  const c = getClient();
  if (c) {
    await c.send(new PutObjectCommand({
      Bucket: BUCKET,
      Key: key,
      Body: buffer,
      ContentType: contentType || 'image/jpeg',
      CacheControl: 'public, max-age=31536000, immutable'
    }));
    return { key, url: publicUrl(key), storage: 'r2' };
  }
  const filename = crypto.randomBytes(16).toString('hex') + ext;
  fs.mkdirSync(UPLOAD_DIR, { recursive: true });
  fs.writeFileSync(path.join(UPLOAD_DIR, filename), buffer);
  return { key: 'local/' + filename, url: '/uploads/' + filename, storage: 'local' };
}

async function uploadFile(filePath, prefix, originalName, contentType) {
  const buffer = fs.readFileSync(filePath);
  return uploadBuffer(buffer, originalName || path.basename(filePath), prefix, contentType);
}

async function getObject(key) {
  const c = getClient();
  if (!c) return null;
  const r = await c.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
  return { body: r.Body, contentType: r.ContentType, contentLength: r.ContentLength };
}

async function remove(key) {
  if (!key) return;
  if (key.startsWith('local/')) {
    const filename = key.slice(6);
    if (!filename.includes('..') && !filename.includes('/') && !filename.includes('\\')) {
      try { fs.unlinkSync(path.join(UPLOAD_DIR, filename)); } catch (_) { /* ignore */ }
    }
    return;
  }
  const c = getClient();
  if (!c) return;
  try {
    await c.send(new DeleteObjectCommand({ Bucket: BUCKET, Key: key }));
  } catch (err) {
    console.error('No se pudo borrar el objeto R2:', key, err.message);
  }
}

module.exports = { uploadBuffer, uploadFile, getObject, remove, publicUrl, r2Enabled, UPLOAD_DIR };
