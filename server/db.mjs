import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { hashPassword } from './auth.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
fs.mkdirSync(DATA_DIR, { recursive: true });

export const DB_PATH = path.join(DATA_DIR, 'tattoos-by-helen.db');

export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL,
    favourite_style TEXT NOT NULL DEFAULT 'Fine-Line Botanical',
    birthday_month TEXT NOT NULL DEFAULT '',
    member_note TEXT NOT NULL DEFAULT '',
    phone TEXT NOT NULL DEFAULT '',
    instagram TEXT NOT NULL DEFAULT '',
    client_tags TEXT NOT NULL DEFAULT '',
    studio_notes TEXT NOT NULL DEFAULT '',
    email_opt_in INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS vouchers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    amount_pence INTEGER NOT NULL,
    currency TEXT NOT NULL DEFAULT 'gbp',
    recipient_name TEXT NOT NULL,
    sender_name TEXT NOT NULL,
    buyer_email TEXT NOT NULL COLLATE NOCASE,
    buyer_phone TEXT NOT NULL DEFAULT '',
    message TEXT NOT NULL DEFAULT '',
    style_hint TEXT NOT NULL DEFAULT 'Fine-Line & Botanical',
    status TEXT NOT NULL DEFAULT 'active',
    payment_provider TEXT NOT NULL DEFAULT 'bank_transfer',
    created_at TEXT NOT NULL,
    expires_at TEXT NOT NULL,
    paid_at TEXT,
    redeemed_at TEXT,
    redemption_note TEXT NOT NULL DEFAULT '',
    terms_accepted_at TEXT,
    terms_version TEXT NOT NULL DEFAULT '2026-v1'
  );

  CREATE TABLE IF NOT EXISTS client_tattoos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    placement TEXT NOT NULL,
    style TEXT NOT NULL DEFAULT 'Fine-Line',
    tattoo_date TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT '',
    verified_by_helen INTEGER NOT NULL DEFAULT 0,
    aftercare_json TEXT NOT NULL DEFAULT '[]',
    photo_data_url TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS client_wishlist (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    title TEXT NOT NULL,
    placement TEXT NOT NULL,
    style TEXT NOT NULL DEFAULT 'Fine-Line Botanical',
    notes TEXT NOT NULL DEFAULT '',
    photo_data_url TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS enquiries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    placement TEXT NOT NULL,
    reference_piece TEXT NOT NULL DEFAULT '',
    idea TEXT NOT NULL,
    preferred_timing TEXT NOT NULL DEFAULT 'Flexible',
    status TEXT NOT NULL DEFAULT 'new',
    photo_data_url TEXT NOT NULL DEFAULT '',
    admin_notes TEXT NOT NULL DEFAULT '',
    quoted_pence INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER,
    enquiry_id INTEGER,
    client_name TEXT NOT NULL,
    client_email TEXT NOT NULL DEFAULT '',
    client_phone TEXT NOT NULL DEFAULT '',
    title TEXT NOT NULL,
    placement TEXT NOT NULL DEFAULT 'forearm-botanical',
    appointment_date TEXT NOT NULL,
    appointment_time TEXT NOT NULL DEFAULT '11:00',
    duration_mins INTEGER NOT NULL DEFAULT 90,
    price_pence INTEGER NOT NULL DEFAULT 0,
    deposit_pence INTEGER NOT NULL DEFAULT 0,
    deposit_paid INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'scheduled',
    notes TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE SET NULL
  );

  CREATE TABLE IF NOT EXISTS studio_settings (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS email_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    event_type TEXT NOT NULL,
    category TEXT NOT NULL,
    recipient_email TEXT NOT NULL,
    recipient_name TEXT NOT NULL DEFAULT '',
    subject TEXT NOT NULL,
    html_body TEXT NOT NULL,
    text_body TEXT NOT NULL,
    provider TEXT NOT NULL DEFAULT 'studio_outbox',
    status TEXT NOT NULL DEFAULT 'preview',
    provider_message_id TEXT NOT NULL DEFAULT '',
    error_message TEXT NOT NULL DEFAULT '',
    related_ref TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL,
    sent_at TEXT
  );
`);

export function addSixMonths(baseDate = new Date()) {
  const d = new Date(baseDate.getTime());
  const targetMonth = d.getMonth() + 6;
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(targetMonth);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return d;
}

function migrateVoucherLegalColumns() {
  const cols = db.prepare('PRAGMA table_info(vouchers)').all().map((c) => c.name);
  if (!cols.includes('terms_accepted_at')) {
    db.exec('ALTER TABLE vouchers ADD COLUMN terms_accepted_at TEXT;');
  }
  if (!cols.includes('terms_version')) {
    db.exec("ALTER TABLE vouchers ADD COLUMN terms_version TEXT NOT NULL DEFAULT '2026-v1';");
  }

  // Bring seeded demo voucher TBH-HELN-2026 into alignment with the 6-month policy if still set to 12 months
  const demo = db.prepare('SELECT id, created_at, expires_at FROM vouchers WHERE code = ?').get('TBH-HELN-2026');
  if (demo) {
    const created = new Date(demo.created_at);
    const expires = new Date(demo.expires_at);
    const diffMonths = (expires.getTime() - created.getTime()) / (1000 * 60 * 60 * 24 * 30.44);
    if (diffMonths > 7) {
      db.prepare('UPDATE vouchers SET expires_at = ? WHERE id = ?').run(addSixMonths(created).toISOString(), demo.id);
    }
  }
}

migrateVoucherLegalColumns();

function migrateVoucherOrderColumns() {
  const cols = db.prepare('PRAGMA table_info(vouchers)').all().map((c) => c.name);
  if (!cols.includes('buyer_phone')) {
    db.exec("ALTER TABLE vouchers ADD COLUMN buyer_phone TEXT NOT NULL DEFAULT '';");
  }
  if (!cols.includes('paid_at')) {
    db.exec('ALTER TABLE vouchers ADD COLUMN paid_at TEXT;');
  }
  db.exec("UPDATE vouchers SET payment_provider = 'bank_transfer' WHERE payment_provider = 'sandbox';");
  db.exec("UPDATE vouchers SET paid_at = created_at WHERE status IN ('active', 'redeemed') AND paid_at IS NULL;");
}

migrateVoucherOrderColumns();

function migratePassportColumns() {
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('favourite_style')) {
    db.exec("ALTER TABLE users ADD COLUMN favourite_style TEXT NOT NULL DEFAULT 'Fine-Line Botanical';");
  }
  if (!userCols.includes('birthday_month')) {
    db.exec("ALTER TABLE users ADD COLUMN birthday_month TEXT NOT NULL DEFAULT '';");
  }
  if (!userCols.includes('member_note')) {
    db.exec("ALTER TABLE users ADD COLUMN member_note TEXT NOT NULL DEFAULT '';");
  }

  const tattooCols = db.prepare('PRAGMA table_info(client_tattoos)').all().map((c) => c.name);
  if (!tattooCols.includes('photo_data_url')) {
    db.exec("ALTER TABLE client_tattoos ADD COLUMN photo_data_url TEXT NOT NULL DEFAULT '';");
  }

  // Enrich seeded demo client Claire Evans politely if empty
  const claire = db.prepare('SELECT id, birthday_month FROM users WHERE LOWER(email) = ?').get('claire@example.com');
  if (claire) {
    if (!claire.birthday_month) {
      db.prepare('UPDATE users SET favourite_style = ?, birthday_month = ?, member_note = ? WHERE id = ?').run(
        'Fine-Line Botanical & Patchwork',
        'May',
        'Loves delicate florals & sentimental tiny pieces.',
        claire.id,
      );
    }
    const wishCount = db.prepare('SELECT COUNT(*) AS count FROM client_wishlist WHERE user_id = ?').get(claire.id).count;
    if (wishCount === 0) {
      const nowIso = new Date().toISOString();
      const insertWish = db.prepare(
        'INSERT INTO client_wishlist (user_id, title, placement, style, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)',
      );
      insertWish.run(
        claire.id,
        'Delicate Lavender & Crescent Sprig',
        'shoulder',
        'Fine-Line Botanical',
        'Curving gently along the left collarbone for spring.',
        nowIso,
      );
      insertWish.run(
        claire.id,
        'Tiny Sun & Wave Linework',
        'ankle',
        'Single-Needle Minimal',
        'Petite holiday keepsake right above the inner ankle bone.',
        nowIso,
      );
    }
  }
}

migratePassportColumns();

function migrateCrmAndPhotoColumns() {
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('phone')) db.exec("ALTER TABLE users ADD COLUMN phone TEXT NOT NULL DEFAULT '';");
  if (!userCols.includes('instagram')) db.exec("ALTER TABLE users ADD COLUMN instagram TEXT NOT NULL DEFAULT '';");
  if (!userCols.includes('client_tags')) db.exec("ALTER TABLE users ADD COLUMN client_tags TEXT NOT NULL DEFAULT '';");
  if (!userCols.includes('studio_notes')) db.exec("ALTER TABLE users ADD COLUMN studio_notes TEXT NOT NULL DEFAULT '';");

  const wishCols = db.prepare('PRAGMA table_info(client_wishlist)').all().map((c) => c.name);
  if (!wishCols.includes('photo_data_url')) {
    db.exec("ALTER TABLE client_wishlist ADD COLUMN photo_data_url TEXT NOT NULL DEFAULT '';");
  }

  const enqCols = db.prepare('PRAGMA table_info(enquiries)').all().map((c) => c.name);
  if (!enqCols.includes('photo_data_url')) {
    db.exec("ALTER TABLE enquiries ADD COLUMN photo_data_url TEXT NOT NULL DEFAULT '';");
  }
  if (!enqCols.includes('admin_notes')) {
    db.exec("ALTER TABLE enquiries ADD COLUMN admin_notes TEXT NOT NULL DEFAULT '';");
  }
  if (!enqCols.includes('quoted_pence')) {
    db.exec('ALTER TABLE enquiries ADD COLUMN quoted_pence INTEGER NOT NULL DEFAULT 0;');
  }

  // Enrich seeded demo client Claire Evans with realistic CRM info
  const claire = db.prepare('SELECT id, phone FROM users WHERE LOWER(email) = ?').get('claire@example.com');
  if (claire && !claire.phone) {
    db.prepare('UPDATE users SET phone = ?, instagram = ?, client_tags = ?, studio_notes = ? WHERE id = ?').run(
      '07700 900412',
      '@claire.evans',
      'Regular,Botanical',
      'Loves 3RL fine-line florals, heals very smoothly, prefers weekday mornings.',
      claire.id,
    );
  }

  // Seed 2 realistic upcoming appointments if empty
  const apptCount = db.prepare('SELECT COUNT(*) AS count FROM appointments').get().count;
  if (apptCount === 0) {
    const now = new Date();
    const d1 = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 5);
    const d2 = new Date(now.getTime() + 1000 * 60 * 60 * 24 * 12);
    const fmtDate = (d) => d.toISOString().slice(0, 10);
    const ins = db.prepare(`
      INSERT INTO appointments
        (user_id, enquiry_id, client_name, client_email, client_phone, title, placement, appointment_date, appointment_time, duration_mins, price_pence, deposit_pence, deposit_paid, status, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'scheduled', ?, ?)
    `);
    ins.run(
      null,
      null,
      'Lauren Hughes',
      'lauren.h@example.com',
      '07700 900818',
      'Celestial Sun-Cross Spine',
      'spine',
      fmtDate(d1),
      '10:30',
      150,
      18000,
      5000,
      1,
      'Symmetrical 14cm fine-line dotwork between shoulder blades.',
      now.toISOString(),
    );
    ins.run(
      claire ? claire.id : null,
      null,
      'Claire Evans',
      'claire@example.com',
      '07700 900412',
      'Delicate Lavender & Crescent Sprig',
      'shoulder',
      fmtDate(d2),
      '13:00',
      90,
      11000,
      4000,
      0,
      'Left collarbone placement — bring fine-line reference sketch.',
      now.toISOString(),
    );
  }
}

migrateCrmAndPhotoColumns();

function migrateEmailColumns() {
  const userCols = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  if (!userCols.includes('email_opt_in')) {
    db.exec('ALTER TABLE users ADD COLUMN email_opt_in INTEGER NOT NULL DEFAULT 1;');
  }
  const insertSettingIgnore = db.prepare(
    'INSERT OR IGNORE INTO studio_settings (key, value) VALUES (?, ?)',
  );
  insertSettingIgnore.run('email_from_name', 'Tattoos by Helen');
  insertSettingIgnore.run('email_from_email', 'studio@tattoosbyhelen.co.uk');
  insertSettingIgnore.run('email_studio_notify', 'helen@tattoosbyhelen.co.uk');
  insertSettingIgnore.run('email_reply_to', 'helen@tattoosbyhelen.co.uk');
  insertSettingIgnore.run('email_auto_vouchers', 'true');
  insertSettingIgnore.run('email_auto_passport', 'true');
  insertSettingIgnore.run('email_auto_bookings', 'true');
  insertSettingIgnore.run('email_notify_helen', 'true');
}

migrateEmailColumns();

export const DEFAULT_AFTERCARE_ITEMS = [
  'Remove studio wrap after 24 hours & gently wash with warm water and mild unscented soap',
  'Pat dry cleanly with fresh kitchen towel — never rub',
  'Apply a whisper-thin layer of recommended balm 2–3 times daily (days 2–7)',
  'Keep out of direct sun, baths, saunas, and swimming pools for 14 days',
  'Let flaking ink shed naturally — never pick or scratch delicate fine lines',
];

function seedDatabase() {
  const insertSettingIgnore = db.prepare(
    'INSERT OR IGNORE INTO studio_settings (key, value) VALUES (?, ?)',
  );
  insertSettingIgnore.run('away_banner_enabled', 'false');
  insertSettingIgnore.run(
    'away_banner_message',
    "I'm away for a couple of days. If I'm slow to message back I apologise, but I'll get to you as soon as I return. ♡",
  );
  insertSettingIgnore.run('active_season', 'winter');

  const usersCount = db.prepare('SELECT COUNT(*) AS count FROM users').get().count;
  if (usersCount === 0) {
    const now = new Date();
    const isoNow = now.toISOString();
    const expires = addSixMonths(now);
    const redeemedAt = new Date(now);
    redeemedAt.setDate(redeemedAt.getDate() - 18);

    const insertUser = db.prepare(
      'INSERT INTO users (name, email, password_hash, created_at) VALUES (?, ?, ?, ?)',
    );
    const userRes = insertUser.run('Claire Evans', 'claire@example.com', hashPassword('helenink123'), isoNow);
    const claireId = Number(userRes.lastInsertRowid);

    const insertTattoo = db.prepare(`
      INSERT INTO client_tattoos
        (user_id, title, placement, style, tattoo_date, notes, verified_by_helen, aftercare_json, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertTattoo.run(
      claireId,
      'Birth-Month Floral Bouquet',
      'forearm-botanical',
      'Fine-Line Botanical',
      '2026-04-14',
      'Family birth-month stems blended softly up the inner forearm. Healed crisply with whisper-light shading.',
      1,
      JSON.stringify([true, true, true, true, true]),
      isoNow,
    );
    insertTattoo.run(
      claireId,
      '"Polly" Fine-Line Script',
      'wrist',
      'Single-Needle Script',
      '2026-07-02',
      'Delicate memorial script sitting just below the palm crease in soft warm black.',
      1,
      JSON.stringify([true, true, true, true, true]),
      isoNow,
    );
    insertTattoo.run(
      claireId,
      'Stippled Nessie & Pixel Heart',
      'lower-leg',
      'Dotwork & Micro-Accent',
      '2026-11-28',
      'Playful dotwork calf piece paired with a tiny crimson pixel heart. Currently settling in!',
      1,
      JSON.stringify([true, true, true, false, false]),
      isoNow,
    );

    const insertVoucher = db.prepare(`
      INSERT INTO vouchers
        (code, amount_pence, currency, recipient_name, sender_name, buyer_email, buyer_phone, message, style_hint, status, payment_provider, created_at, expires_at, paid_at, redeemed_at, redemption_note, terms_accepted_at, terms_version)
      VALUES (?, ?, 'gbp', ?, ?, ?, ?, ?, ?, ?, 'bank_transfer', ?, ?, ?, ?, ?, ?, '2026-v1')
    `);

    insertVoucher.run(
      'TBH-HELN-2026',
      10000,
      'Hannah Evans',
      'Claire Evans',
      'claire@example.com',
      '07700 900412',
      'Happy birthday! Treat yourself to something timeless & delicate with Helen. With love always ♡',
      'Fine-Line Botanical',
      'active',
      isoNow,
      expires.toISOString(),
      isoNow,
      null,
      '',
      isoNow,
    );

    insertVoucher.run(
      'TBH-USED-1042',
      7500,
      'Claire Evans',
      'Tom Evans',
      'claire@example.com',
      '',
      'For your next little piece on the patchwork leg. Love, Tom.',
      'Patchwork & Dotwork',
      'redeemed',
      new Date(now.getTime() - 1000 * 60 * 60 * 24 * 60).toISOString(),
      expires.toISOString(),
      new Date(now.getTime() - 1000 * 60 * 60 * 24 * 60).toISOString(),
      redeemedAt.toISOString(),
      'Redeemed towards Nessie & pixel heart calf appointment.',
      new Date(now.getTime() - 1000 * 60 * 60 * 24 * 60).toISOString(),
    );

    const insertEnquiry = db.prepare(`
      INSERT INTO enquiries (name, email, placement, reference_piece, idea, preferred_timing, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertEnquiry.run(
      'Amelia Price',
      'amelia.p@example.com',
      'forearm-botanical',
      'Birth-Month Floral Bouquet',
      'Looking for a delicate 12cm wildflower sprig combining narcissus, sweet pea and cosmos along my left inner forearm.',
      'Next month (weekday morning)',
      'new',
      new Date(now.getTime() - 1000 * 60 * 60 * 26).toISOString(),
    );
    insertEnquiry.run(
      'Lauren Hughes',
      'lauren.h@example.com',
      'spine',
      'Celestial Sun-Cross',
      'A symmetrical ornamental compass-sun between my shoulder blades, fine-line dotwork around 14cm tall.',
      'Flexible weekends',
      'replied',
      new Date(now.getTime() - 1000 * 60 * 60 * 96).toISOString(),
    );
  }
}

seedDatabase();

export function getSetting(key, fallback = '') {
  const row = db.prepare('SELECT value FROM studio_settings WHERE key = ?').get(key);
  return row ? row.value : fallback;
}

export function setSetting(key, value) {
  db.prepare(
    'INSERT INTO studio_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, String(value));
}
