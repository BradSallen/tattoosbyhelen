-- Clean production schema for Tattoos by Helen (Cloudflare D1)
-- Zero demo accounts, vouchers, enquiries, or appointments seeded.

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
  status TEXT NOT NULL DEFAULT 'pending_payment',
  payment_provider TEXT NOT NULL DEFAULT 'bank_transfer',
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  paid_at TEXT,
  redeemed_at TEXT,
  redemption_note TEXT NOT NULL DEFAULT '',
  terms_accepted_at TEXT,
  terms_version TEXT NOT NULL DEFAULT '2026-v1'
);

CREATE INDEX IF NOT EXISTS idx_vouchers_buyer_email ON vouchers(buyer_email);
CREATE INDEX IF NOT EXISTS idx_vouchers_status ON vouchers(status);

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

CREATE INDEX IF NOT EXISTS idx_client_tattoos_user_id ON client_tattoos(user_id);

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

CREATE INDEX IF NOT EXISTS idx_client_wishlist_user_id ON client_wishlist(user_id);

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

CREATE INDEX IF NOT EXISTS idx_appointments_date ON appointments(appointment_date, appointment_time);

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

CREATE INDEX IF NOT EXISTS idx_email_logs_status ON email_logs(status);

-- Default production studio settings
INSERT OR IGNORE INTO studio_settings (key, value) VALUES
  ('away_banner_enabled', 'false'),
  ('away_banner_message', 'I''m away for a couple of days. If I''m slow to message back I apologise, but I''ll get to you as soon as I return. ♡'),
  ('active_season', 'winter'),
  ('email_from_name', 'Tattoos by Helen'),
  ('email_from_email', 'studio@tattoosbyhelen.co.uk'),
  ('email_reply_to', 'helen@tattoosbyhelen.co.uk'),
  ('email_studio_notify', 'helen@tattoosbyhelen.co.uk'),
  ('email_auto_vouchers', 'true'),
  ('email_auto_passport', 'true'),
  ('email_auto_bookings', 'true'),
  ('email_notify_helen', 'true');
