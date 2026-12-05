// whatsapp.js — Invio messaggi WhatsApp (mock o reale via Meta Cloud API)
const db = require('./db');
const templates = require('./whatsapp-templates');

function getSetting(key, def = '') {
  const r = db.prepare(`SELECT value FROM settings WHERE restaurant_id = 1 AND key = ?`).get(key);
  return r ? r.value : def;
}

function isEnabled() {
  return getSetting('whatsapp_enabled', '0') === '1'
    && getSetting('whatsapp_phone_number_id', '') !== ''
    && getSetting('whatsapp_access_token', '') !== '';
}

// Sostituisce {nome}, {id}, ecc con i valori
function fillTemplate(text, params) {
  return text.replace(/\{(\w+)\}/g, (_, k) => params[k] != null ? String(params[k]) : '');
}

// Pulisce numero: solo cifre, aggiunge 39 se cellulare italiano
function cleanPhone(phone) {
  if (!phone) return null;
  let c = String(phone).replace(/[^0-9]/g, '');
  if (c.startsWith('0039')) c = c.slice(4);
  if (c.startsWith('39') && c.length > 11) c = c.slice(2);
  if (c.startsWith('3') && c.length >= 9 && c.length <= 11) return '39' + c;
  if (c.length >= 9) return c;
  return null;
}

function logMessage(opts) {
  const stmt = db.prepare(`
    INSERT INTO whatsapp_messages
      (restaurant_id, order_id, direction, phone, template_name, message_text, status, external_id, error)
    VALUES (1, ?, 'out', ?, ?, ?, ?, ?, ?)
  `);
  const i = stmt.run(
    opts.orderId || null,
    opts.phone,
    opts.templateName || null,
    opts.text || null,
    opts.status,
    opts.externalId || null,
    opts.error || null
  );
  return i.lastInsertRowid;
}

/**
 * Invia un template. In mock mode logga soltanto.
 * Restituisce {mock: true} oppure {mock: false, externalId}.
 */
async function sendTemplate({ to, templateName, params, orderId }) {
  const phone = cleanPhone(to);
  if (!phone) {
    logMessage({ orderId, phone: to, templateName, text: '', status: 'skipped', error: 'Numero non valido' });
    return { skipped: true, reason: 'invalid_phone' };
  }
  const tpl = templates[templateName];
  if (!tpl) {
    logMessage({ orderId, phone, templateName, text: '', status: 'error', error: 'Template sconosciuto' });
    return { error: 'unknown_template' };
  }

  // MOCK MODE
  if (!isEnabled()) {
    const text = fillTemplate(tpl.mockText, params);
    logMessage({ orderId, phone, templateName, text, status: 'mock' });
    console.log(`[WhatsApp MOCK] → ${phone} | ${templateName} | ${text}`);
    return { mock: true, text };
  }

  // REALE
  const phoneNumberId = getSetting('whatsapp_phone_number_id');
  const accessToken = getSetting('whatsapp_access_token');
  const url = `https://graph.facebook.com/v20.0/${phoneNumberId}/messages`;
  const body = {
    messaging_product: 'whatsapp',
    to: phone,
    type: 'template',
    template: {
      name: templateName,
      language: { code: 'it' },
      components: [{
        type: 'body',
        parameters: tpl.params.map(p => ({ type: 'text', text: String(params[p] != null ? params[p] : '') }))
      }]
    }
  };

  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': 'Bearer ' + accessToken
      },
      body: JSON.stringify(body)
    });
    const data = await resp.json();
    if (!resp.ok) {
      const errMsg = (data.error && data.error.message) || 'Errore Meta';
      logMessage({ orderId, phone, templateName, text: '', status: 'error', error: errMsg });
      console.error('[WhatsApp] Errore:', errMsg);
      return { error: errMsg };
    }
    const externalId = data.messages && data.messages[0] && data.messages[0].id;
    logMessage({ orderId, phone, templateName, text: '', status: 'sent', externalId });
    return { sent: true, externalId };
  } catch (e) {
    logMessage({ orderId, phone, templateName, text: '', status: 'error', error: e.message });
    console.error('[WhatsApp] Fetch error:', e.message);
    return { error: e.message };
  }
}

// Recupera dati ordine per i template
function loadOrderContext(orderId) {
  const order = db.prepare(`
    SELECT o.*, c.name AS customer_name, c.phone AS customer_phone
    FROM orders o LEFT JOIN customers c ON c.id = o.customer_id
    WHERE o.id = ? AND o.restaurant_id = 1
  `).get(orderId);
  if (!order) return null;
  const items = db.prepare(`
    SELECT oi.quantity, mi.name FROM order_items oi
    JOIN menu_items mi ON mi.id = oi.menu_item_id
    WHERE oi.order_id = ?
  `).all(orderId);
  order._items = items;
  return order;
}

function formatEuro(cents) {
  return (cents / 100).toFixed(2).replace('.', ',') + ' €';
}

function typeLabel(t) {
  return { asporto: 'asporto', consegna: 'consegna', al_tavolo: 'al tavolo' }[t] || t;
}

async function onOrderCreated(orderId) {
  const order = loadOrderContext(orderId);
  if (!order || !order.customer_phone) return;
  const riepilogo = order._items.map(i => i.quantity + 'x ' + i.name).join(', ');
  return sendTemplate({
    to: order.customer_phone,
    templateName: 'ordine_confermato',
    orderId,
    params: {
      nome: order.customer_name || 'cliente',
      id: order.id,
      totale: formatEuro(order.total_cents),
      riepilogo: riepilogo || '—'
    }
  });
}

async function onStatusChange(orderId, newStatus) {
  const order = loadOrderContext(orderId);
  if (!order || !order.customer_phone) return;
  const nome = order.customer_name || 'cliente';
  if (newStatus === 'in_preparazione') {
    return sendTemplate({ to: order.customer_phone, templateName: 'ordine_in_preparazione', orderId, params: { nome, id: order.id } });
  }
  if (newStatus === 'pronto') {
    return sendTemplate({ to: order.customer_phone, templateName: 'ordine_pronto', orderId, params: { nome, id: order.id, tipo: typeLabel(order.order_type) } });
  }
  if (newStatus === 'in_consegna') {
    const driver = order.driver_id ? db.prepare(`SELECT name FROM drivers WHERE id = ?`).get(order.driver_id) : null;
    return sendTemplate({ to: order.customer_phone, templateName: 'rider_in_arrivo', orderId, params: { nome, id: order.id, rider: (driver && driver.name) || 'il nostro rider' } });
  }
}

// Verifica firma HMAC del webhook Meta
function verifyWebhookSignature(rawBody, signatureHeader) {
  const crypto = require('crypto');
  const secret = getSetting('whatsapp_app_secret', '');
  if (!secret) return true; // se non configurato, non blocchiamo
  if (!signatureHeader) return false;
  const expected = 'sha256=' + crypto.createHmac('sha256', secret).update(rawBody).digest('hex');
  try { return crypto.timingSafeEqual(Buffer.from(expected), Buffer.from(signatureHeader)); }
  catch { return false; }
}

module.exports = { sendTemplate, onOrderCreated, onStatusChange, verifyWebhookSignature, isEnabled, getSetting };
