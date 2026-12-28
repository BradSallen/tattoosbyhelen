export type PlacementId =
  | 'spine'
  | 'upper-arm'
  | 'ribs'
  | 'forearm-botanical'
  | 'forearm-keepsake'
  | 'wrist'
  | 'thigh'
  | 'lower-leg';

export type TattooStyleCategory = 'botanical' | 'animals' | 'keepsakes' | 'ornamental' | 'whimsy';

export interface TattooPiece {
  id: string;
  title: string;
  image: string;
  placement: PlacementId;
  placementLabel: string;
  style: string;
  styleCategory: TattooStyleCategory;
  description: string;
  sessionNote: string;
  aspect?: 'portrait' | 'square';
}

export interface PlacementChapter {
  id: PlacementId;
  number: string;
  eyebrow: string;
  title: string;
  scriptSubtitle: string;
  comfortNote: string;
  healingWindow: string;
  summary: string;
  pieces: TattooPiece[];
  compassLabel: string;
}

export interface VoucherRecord {
  id: number;
  code: string;
  amountPence: number;
  currency: string;
  recipientName: string;
  senderName: string;
  buyerEmail: string;
  buyerPhone?: string;
  message: string;
  styleHint: string;
  status: 'active' | 'redeemed' | 'void' | 'pending_payment';
  paymentProvider: string;
  createdAt: string;
  expiresAt: string;
  paidAt?: string | null;
  redeemedAt: string | null;
  redemptionNote: string;
  isExpired?: boolean;
  termsAcceptedAt?: string | null;
  termsVersion?: string;
}

export interface ClientUser {
  id: number;
  name: string;
  email: string;
  memberCode?: string;
  favouriteStyle?: string;
  birthdayMonth?: string;
  memberNote?: string;
  emailOptIn?: boolean;
  createdAt: string;
}

export interface ClientTattoo {
  id: number;
  userId: number;
  title: string;
  placement: PlacementId | string;
  style: string;
  tattooDate: string;
  notes: string;
  verifiedByHelen: boolean;
  aftercare: boolean[];
  photoDataUrl?: string;
  createdAt: string;
}

export interface WishlistItem {
  id: number;
  userId: number;
  title: string;
  placement: PlacementId | string;
  style: string;
  notes: string;
  photoDataUrl?: string;
  createdAt: string;
}

export interface Milestone {
  count: number;
  title: string;
  subtitle: string;
  perk?: string;
  achieved: boolean;
}

export interface EnquiryRecord {
  id: number;
  name: string;
  email: string;
  placement: string;
  referencePiece: string;
  idea: string;
  preferredTiming: string;
  status: 'new' | 'replied' | 'booked';
  photoDataUrl?: string;
  adminNotes?: string;
  quotedPence?: number;
  createdAt: string;
}

export interface AppointmentRecord {
  id: number;
  userId: number | null;
  enquiryId: number | null;
  clientName: string;
  clientEmail: string;
  clientPhone: string;
  title: string;
  placement: string;
  appointmentDate: string;
  appointmentTime: string;
  durationMins: number;
  pricePence: number;
  depositPence: number;
  depositPaid: boolean;
  status: 'scheduled' | 'completed' | 'cancelled' | 'no_show';
  notes: string;
  createdAt: string;
}

export interface StudioClientCrm {
  id: number;
  name: string;
  email: string;
  memberCode: string;
  phone: string;
  instagram: string;
  clientTags: string[];
  studioNotes: string;
  favouriteStyle: string;
  birthdayMonth: string;
  memberNote: string;
  createdAt: string;
  tattooCount: number;
  activeVoucherCreditPence: number;
  upcomingAppointmentCount: number;
  tattoos: ClientTattoo[];
  wishlist: WishlistItem[];
}

export interface EmailLogItem {
  id: number;
  eventType: string;
  category: 'vouchers' | 'passport' | 'bookings' | 'studio_alert' | string;
  recipientEmail: string;
  recipientName: string;
  subject: string;
  provider: string;
  status: 'sent' | 'preview' | 'failed' | string;
  providerMessageId: string;
  errorMessage: string;
  relatedRef: string;
  createdAt: string;
  sentAt: string | null;
}

export interface EmailLogDetail extends EmailLogItem {
  htmlBody: string;
  textBody: string;
}

export interface EmailConfig {
  activeProvider: 'resend' | 'cloudflare_rest' | 'studio_outbox' | string;
  liveDeliveryEnabled: boolean;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  studioNotifyEmail: string;
  autoVouchers: boolean;
  autoPassport: boolean;
  autoBookings: boolean;
  notifyHelen: boolean;
}

export function addSixMonths(baseDate: Date = new Date()): Date {
  const d = new Date(baseDate.getTime());
  const targetMonth = d.getMonth() + 6;
  const day = d.getDate();
  d.setDate(1);
  d.setMonth(targetMonth);
  const lastDay = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
  d.setDate(Math.min(day, lastDay));
  return d;
}

export function isVoucherExpired(
  voucher: Pick<VoucherRecord, 'status' | 'expiresAt' | 'isExpired'>,
): boolean {
  if (voucher.status !== 'active') return false;
  if (voucher.isExpired === true) return true;
  const exp = new Date(voucher.expiresAt).getTime();
  return Number.isFinite(exp) && exp < Date.now();
}

export function formatGbp(pence: number): string {
  const pounds = pence / 100;
  return Number.isInteger(pounds)
    ? `£${pounds.toLocaleString('en-GB')}`
    : `£${pounds.toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatUkDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}
