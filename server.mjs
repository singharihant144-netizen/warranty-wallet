import { createServer } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scrypt, timingSafeEqual, createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const deriveKey = promisify(scrypt);
const directory = process.env.DATA_DIR || 'data';
const port = Number(process.env.PORT || 3000);
const host = process.env.HOST || '127.0.0.1';
const allowedOrigin = process.env.RENDER_EXTERNAL_URL || process.env.PUBLIC_ORIGIN;
mkdirSync(directory, { recursive: true });
const db = new DatabaseSync(join(directory, 'wallet.sqlite'));
db.exec(
  'PRAGMA foreign_keys = ON;' +
  'CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY, email TEXT UNIQUE NOT NULL, salt TEXT NOT NULL, password TEXT NOT NULL);' +
  'CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, owner INTEGER NOT NULL REFERENCES users(id), expires INTEGER NOT NULL);' +
  'CREATE TABLE IF NOT EXISTS products (id INTEGER PRIMARY KEY, owner INTEGER NOT NULL REFERENCES users(id), name TEXT NOT NULL, brand TEXT NOT NULL, purchase TEXT NOT NULL, expiry TEXT NOT NULL, invoice BLOB, warranty BLOB);'
);
const style = readFileSync(new URL('./style.css', import.meta.url));
const maxFile = 10 * 1024 * 1024;
const sessionLength = 7 * 86400;
const cookie = 'wallet_session';
const sha = value => createHash('sha256').update(value).digest('hex');
const run = (sql, ...args) => db.prepare(sql).run(...args);
const get = (sql, ...args) => db.prepare(sql).get(...args);
const all = (sql, ...args) => db.prepare(sql).all(...args);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);
const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Kolkata' }).format();
const date = value => /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const owned = (id, owner) => get('SELECT id,name,brand,purchase,expiry,invoice IS NOT NULL AS invoice,warranty IS NOT NULL AS warranty FROM products WHERE id=? AND owner=?', id, owner);

function page(res, status, title, content, owner) {
  res.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8' });
  res.end('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>' +
    escape(title) + ' · Warranty Wallet</title><link rel="stylesheet" href="/style.css"><header><nav><a class="logo" href="/">Warranty Wallet</a>' +
    (owner ? '<a href="/wallet">My wallet</a><form action="/logout" method="post"><button class="quiet">Sign out</button></form>' :
      '<a href="/login">Sign in</a>') + '</nav></header><main>' + content + '</main></html>');
}
function redirect(res, location, session) {
  if (session !== undefined) {
    res.setHeader('Set-Cookie', cookie + '=' + session + '; Path=/; HttpOnly; SameSite=Strict; Max-Age=' +
      (session ? sessionLength : 0) + (process.env.COOKIE_SECURE === '1' ? '; Secure' : ''));
  }
  res.writeHead(303, { Location: location });
  res.end();
}
function error(status, message) {
  return Object.assign(new Error(message), { status });
}
async function form(req) {
  const limit = 2 * maxFile + 128 * 1024;
  let size = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > limit) {
      req.resume();
      throw error(413, 'The upload is too large.');
    }
    chunks.push(chunk);
  }
  try {
    return await new Response(Buffer.concat(chunks), {
      headers: { 'Content-Type': req.headers['content-type'] || '' }
    }).formData();
  } catch {
    throw error(400, 'The form could not be read.');
  }
}
function authForm(res, signup, status = 200, message = '') {
  const verb = signup ? 'Create account' : 'Sign in';
  page(res, status, verb, '<section class="panel"><h1>' + verb + '</h1>' +
    (message ? '<p role="alert">' + escape(message) + '</p>' : '') +
    '<form method="post"><label>Email <input type="email" name="email" maxlength="254" autocomplete="email" required></label>' +
    '<label>Password <input type="password" name="password" minlength="10" maxlength="128" autocomplete="' +
    (signup ? 'new-password' : 'current-password') + '" required></label><button>' + verb + '</button></form><p>' +
    (signup ? '<a href="/login">Already have an account?</a>' : '<a href="/signup">Create an account</a>') + '</p></section>');
}
const loginAttempts = new Map();
async function authenticate(req, res, signup) {
  const data = await form(req);
  const email = String(data.get('email') || '').trim().toLowerCase();
  const password = String(data.get('password') || '');
  const now = Date.now();
  for (const [ip, attempt] of loginAttempts) if (attempt.until <= now) loginAttempts.delete(ip);
  const ip = req.socket.remoteAddress;
  const attempt = loginAttempts.get(ip) || { count: 0, until: now + 60000 };
  loginAttempts.set(ip, attempt);
  if (++attempt.count > 15) return authForm(res, signup, 429, 'Try again in a minute.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254 || password.length < 10 || password.length > 128) {
    return authForm(res, signup, 400, 'Enter a valid email and a password with 10 to 128 characters.');
  }
  const current = get('SELECT * FROM users WHERE email=?', email);
  const salt = current?.salt || randomBytes(16).toString('hex');
  const key = await deriveKey(password, salt, 64);
  let user = current;
  if (signup) {
    const saved = run('INSERT OR IGNORE INTO users(email,salt,password) VALUES (?,?,?)', email, salt, key.toString('hex'));
    if (!saved.changes) return authForm(res, signup, 409, 'Could not create an account with that email.');
    user = { id: saved.lastInsertRowid };
  } else if (!user || !timingSafeEqual(key, Buffer.from(user.password, 'hex'))) {
    return authForm(res, signup, 401, 'Email or password is incorrect.');
  }
  const token = randomBytes(32).toString('hex');
  run('DELETE FROM sessions WHERE expires <= ?', now);
  run('INSERT INTO sessions VALUES (?,?,?)', sha(token), user.id, now + sessionLength * 1000);
  redirect(res, '/wallet', token);
}
function productForm(res, owner, item = {}) {
  page(res, 200, item.id ? 'Edit product' : 'Add product',
    '<section class="panel"><a href="/wallet">← My wallet</a><h1>' + (item.id ? 'Edit product' : 'Add product') +
    '</h1><form method="post" enctype="multipart/form-data">' +
    [['name', 'Product name', 'text'], ['brand', 'Brand', 'text'], ['purchase', 'Purchase date', 'date'], ['expiry', 'Warranty expiry', 'date']]
      .map(([key, label, type]) => '<label>' + label + '<input required type="' + type + '" name="' + key + '" maxlength="120" value="' + escape(item[key]) + '"></label>').join('') +
    ['invoice', 'warranty'].map(key => '<label>' + (key === 'invoice' ? 'Invoice' : 'Warranty card') +
      (item[key] ? ' · choose a file to replace' : ' · optional') +
      '<input type="file" name="' + key + '" accept=".pdf,.png,.jpg,.jpeg,.webp"></label>').join('') +
    '<p>PDF, PNG, JPEG or WebP. Up to 10 MB per file.</p><button>Save product</button></form></section>', owner);
}
function extension(bytes) {
  if (bytes.subarray(0, 5).toString() === '%PDF-') return 'pdf';
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  if (bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'jpg';
  if (bytes.length >= 12 && bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP') return 'webp';
}
async function upload(file) {
  if (!(file instanceof File) || !file.size) return null;
  if (file.size > maxFile) throw error(413, 'Each file must be 10 MB or smaller.');
  const bytes = Buffer.from(await file.arrayBuffer());
  if (!extension(bytes)) throw error(400, 'Upload a PDF, PNG, JPEG or WebP file.');
  return bytes;
}
async function saveProduct(req, res, owner, id) {
  const data = await form(req);
  const [name, brand, purchase, expiry] = ['name', 'brand', 'purchase', 'expiry'].map(key => String(data.get(key) || '').trim());
  if (!name || !brand || name.length > 120 || brand.length > 120 || !date(purchase) || !date(expiry) || expiry < purchase) {
    throw error(400, 'Enter a product name, brand and valid dates. Expiry must be on or after the purchase date.');
  }
  const [invoice, warranty] = await Promise.all(['invoice', 'warranty'].map(key => upload(data.get(key))));
  if (id) {
    run('UPDATE products SET name=?,brand=?,purchase=?,expiry=?,invoice=COALESCE(?,invoice),warranty=COALESCE(?,warranty) WHERE id=? AND owner=?',
      name, brand, purchase, expiry, invoice, warranty, id, owner);
  } else {
    run('INSERT INTO products(owner,name,brand,purchase,expiry,invoice,warranty) VALUES (?,?,?,?,?,?,?)',
      owner, name, brand, purchase, expiry, invoice, warranty);
  }
  redirect(res, '/wallet');
}
function wallet(res, owner) {
  const products = all('SELECT id,name,brand,purchase,expiry,invoice IS NOT NULL AS invoice,warranty IS NOT NULL AS warranty FROM products WHERE owner=? ORDER BY expiry,id', owner);
  const rows = products.map(item => {
    const days = (Date.parse(item.expiry) - Date.parse(today())) / 86400000;
    const [state, label] = days < 0 ? ['expired', 'Expired'] : days <= 30 ? ['soon', 'Expiring soon'] : ['active', 'Active'];
    const url = '/products/' + item.id;
    return '<article><span class="status ' + state + '">' + label + '</span><h2>' + escape(item.name) +
      '</h2><p>' + escape(item.brand) + ' · Expires ' + item.expiry + '</p><div class="actions">' +
      (item.invoice ? '<a href="' + url + '/invoice">Invoice</a>' : '') +
      (item.warranty ? '<a href="' + url + '/warranty">Warranty card</a>' : '') +
      '<a href="' + url + '/edit">Edit</a><details><summary>Delete</summary><form method="post" action="' + url +
      '/delete"><button>Confirm delete</button></form></details></div></article>';
  });
  page(res, 200, 'My wallet', '<div class="bar"><h1>My wallet</h1><a class="button" href="/products/new">Add product</a></div>' +
    (rows.length ? '<section class="grid">' + rows.join('') + '</section>' : '<p class="panel">Add your first product to start tracking its warranty.</p>'), owner);
}

createServer(async (req, res) => {
  const path = new URL(req.url, 'http://localhost').pathname;
  const token = (req.headers.cookie || '').match(/(?:^|; )wallet_session=([a-f0-9]{64})(?:;|$)/)?.[1];
  const owner = token && get('SELECT owner FROM sessions WHERE token=? AND expires>?', sha(token), Date.now())?.owner;
  const post = req.method === 'POST';
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'");
  res.setHeader('Referrer-Policy', 'no-referrer');
  try {
    if (!post && req.method !== 'GET') throw error(405, 'Method not allowed.');
    if (post && (req.headers['sec-fetch-site'] === 'cross-site' ||
        (req.headers.origin && req.headers.origin !== (allowedOrigin || 'http://' + req.headers.host)))) {
      throw error(403, 'This form must be submitted from Warranty Wallet.');
    }
    if (!post && path === '/health') {
      get('SELECT 1');
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('ok');
    }
    if (!post && path === '/style.css') {
      res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
      return res.end(style);
    }
    if (!post && path === '/') return page(res, 200, 'Home',
      '<section class="hero"><p class="eyebrow">Your purchase records</p><h1>Find your warranty when you need it.</h1><p>Keep invoices and warranty cards together, and see when your coverage expires.</p><a class="button" href="' +
      (owner ? '/wallet">Open my wallet' : '/signup">Create your wallet') + '</a></section><section class="grid"><article><h2>Add a product</h2><p>Enter the purchase and expiry dates.</p></article><article><h2>Save your documents</h2><p>Upload your invoice and warranty card.</p></article><article><h2>Check your coverage</h2><p>See what’s active, expiring soon or expired.</p></article></section>', owner);
    if (path === '/signup' || path === '/login') {
      return post ? await authenticate(req, res, path === '/signup') : authForm(res, path === '/signup');
    }
    if (!owner) return redirect(res, '/login');
    if (post && path === '/logout') {
      run('DELETE FROM sessions WHERE token=?', sha(token));
      return redirect(res, '/', '');
    }
    if (!post && path === '/wallet') return wallet(res, owner);
    if (path === '/products/new') return post ? await saveProduct(req, res, owner) : productForm(res, owner);
    const match = /^\/products\/(\d+)\/(edit|delete|invoice|warranty)$/.exec(path);
    const item = match && owned(match[1], owner);
    if (!item) throw error(404, 'Page or product not found.');
    const action = match[2];
    if (action === 'edit') return post ? await saveProduct(req, res, owner, item.id) : productForm(res, owner, item);
    if (post && action === 'delete') {
      run('DELETE FROM products WHERE id=? AND owner=?', item.id, owner);
      return redirect(res, '/wallet');
    }
    if (!post && (action === 'invoice' || action === 'warranty') && item[action]) {
      const { document } = get('SELECT ' + action + ' AS document FROM products WHERE id=? AND owner=?', item.id, owner);
      const bytes = Buffer.from(document);
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Disposition': 'attachment; filename="' + action + '.' + extension(bytes) + '"'
      });
      return res.end(bytes);
    }
    throw error(404, 'Page or document not found.');
  } catch (problem) {
    if (!problem.status) console.error(problem);
    page(res, problem.status || 500, 'Request error', '<section class="panel"><h1>' +
      escape(problem.status ? problem.message : 'Something went wrong.') + '</h1><a href="/">Back to home</a></section>', owner);
  }
}).listen(port, host, () => console.log('Warranty Wallet listening on ' + host + ':' + port));
