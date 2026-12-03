'use strict';

require('dotenv').config();
const store = require('./store');

const db = store.get();
console.log('VGR Guatemala · resumen de datos');
console.log('Productos:', db.products.length);
console.log('Pedidos:', db.orders.length);
console.log('Administrador:', db.settings.admin && db.settings.admin.email);
console.log('Archivo:', store.DB_FILE);
