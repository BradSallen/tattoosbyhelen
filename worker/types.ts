export interface EmailAddressInput {
  email: string;
  name: string;
}

export interface EmailMessageInput {
  from: string | EmailAddressInput;
  to: string | EmailAddressInput | (string | EmailAddressInput)[];
  replyTo?: string | EmailAddressInput;
  subject: string;
  html?: string;
  text?: string;
}

export interface SendEmailLike {
  send(message: EmailMessageInput): Promise<{ messageId?: string } | void>;
}

export interface Env {
  DB: D1Database;
  MEDIA: R2Bucket;
  EMAIL?: SendEmailLike;
  SESSION_SECRET?: string;
  STUDIO_ADMIN_PIN?: string;
  RESEND_API_KEY?: string;
  PUBLIC_ORIGIN?: string;
}

export interface UserRow {
  id: number;
  name: string;
  email: string;
  password_hash?: string;
  favourite_style: string;
  birthday_month: string;
  member_note: string;
  phone?: string;
  instagram?: string;
  client_tags?: string;
  studio_notes?: string;
  email_opt_in: number;
  created_at: string;
}

export interface VoucherRow {
  id: number;
  code: string;
  amount_pence: number;
  currency: string;
  recipient_name: string;
  sender_name: string;
  buyer_email: string;
  buyer_phone: string;
  message: string;
  style_hint: string;
  status: string;
  payment_provider: string;
  created_at: string;
  expires_at: string;
  paid_at: string | null;
  redeemed_at: string | null;
  redemption_note: string;
  terms_accepted_at: string | null;
  terms_version: string;
}

export interface TattooRow {
  id: number;
  user_id: number;
  title: string;
  placement: string;
  style: string;
  tattoo_date: string;
  notes: string;
  verified_by_helen: number;
  aftercare_json: string;
  photo_data_url: string;
  created_at: string;
}

export interface WishlistRow {
  id: number;
  user_id: number;
  title: string;
  placement: string;
  style: string;
  notes: string;
  photo_data_url: string;
  created_at: string;
}

export interface EnquiryRow {
  id: number;
  name: string;
  email: string;
  placement: string;
  reference_piece: string;
  idea: string;
  preferred_timing: string;
  status: string;
  photo_data_url: string;
  admin_notes: string;
  quoted_pence: number;
  created_at: string;
}

export interface AppointmentRow {
  id: number;
  user_id: number | null;
  enquiry_id: number | null;
  client_name: string;
  client_email: string;
  client_phone: string;
  title: string;
  placement: string;
  appointment_date: string;
  appointment_time: string;
  duration_mins: number;
  price_pence: number;
  deposit_pence: number;
  deposit_paid: number;
  status: string;
  notes: string;
  created_at: string;
}

export interface EmailLogRow {
  id: number;
  event_type: string;
  category: string;
  recipient_email: string;
  recipient_name: string;
  subject: string;
  html_body: string;
  text_body: string;
  provider: string;
  status: string;
  provider_message_id: string;
  error_message: string;
  related_ref: string;
  created_at: string;
  sent_at: string | null;
}

export interface TokenPayload {
  role: 'client' | 'admin';
  userId?: number;
  exp: number;
}
