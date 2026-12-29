import { Link } from 'react-router-dom';
import { ArrowLeft, CalendarClock, Gift, ShieldAlert, ShieldCheck } from 'lucide-react';
import { BotanicalSprig } from '../components/BotanicalMotifs';

interface LegalPageProps {
  hasBanner: boolean;
}

const JUMP_LINKS = [
  { id: 'vouchers', label: 'Gift Voucher Terms' },
  { id: 'age-id', label: 'Age & Photo ID (18+)' },
  { id: 'appointments', label: 'Bookings & Cancellations' },
  { id: 'aftercare', label: 'Health & Aftercare' },
  { id: 'privacy', label: 'Privacy & Data (UK GDPR)' },
] as const;

const VOUCHER_CLAUSES = [
  {
    title: 'Maximum 6-Month Redemption Period',
    body: 'Every Tattoos by Helen gift voucher is valid strictly for 6 calendar months from the date payment is confirmed and the voucher is activated. The exact expiry date is printed on the certificate and enforced automatically by the Studio Desk ledger. Expired vouchers cannot be redeemed, extended, or refunded. Recipients are strongly encouraged to contact Helen at least 3–4 weeks before expiry to secure an appointment slot.',
  },
  {
    title: 'Strictly Non-Transferable',
    body: 'Each voucher is issued exclusively to the named recipient printed on the certificate and recorded in our studio database. Vouchers may not be transferred, assigned, swapped, or gifted onward to a third party without Helen’s prior written agreement. Valid photo ID matching the named recipient may be requested at the appointment.',
  },
  {
    title: 'No Resale, Auction, or Commercial Exploitation',
    body: 'Gift vouchers may not be resold, auctioned online, listed on third-party marketplaces, exchanged for goods or services elsewhere, or used in unauthorised competitions or promotions. Any voucher found to have been resold, altered, duplicated, or obtained fraudulently will be voided immediately in our database without refund or compensation.',
  },
  {
    title: 'Single-Use Redemption & No Cash Alternative',
    body: 'Every voucher carries a unique alphanumeric code (TBH-XXXX-XXXX) and scannable QR code that can be redeemed strictly once during a single studio appointment. Once scanned and redeemed, the code is permanently locked. Vouchers carry no cash alternative, cannot be exchanged for cash, and no cash change or partial credit is given if the chosen tattoo costs less than the voucher’s face value. If the tattoo costs more than the voucher value, the remaining balance is payable at the appointment.',
  },
  {
    title: 'Refund Policy & UK 14-Day Online Cooling-Off Right',
    body: 'Gift vouchers are non-refundable once redeemed, once expired, or after the statutory cancellation window. For vouchers ordered remotely (via website order and bank payment link / transfer) only, under the UK Consumer Contracts (Information, Cancellation and Additional Charges) Regulations 2013, the original purchaser has 14 calendar days from payment confirmation to cancel an unused voucher for a full refund via the original payment method; upon cancellation, the unique voucher code is immediately voided. Vouchers purchased in person at the studio (cash, card reader, or bank transfer) are non-refundable except where required by UK statutory consumer rights.',
  },
  {
    title: 'Lost, Stolen, or Unauthorised Use',
    body: 'Please treat printed certificates, PDF copies, QR codes, and voucher codes like cash. Tattoos by Helen is not responsible for lost, stolen, damaged, forwarded, or unauthorised sharing of a voucher code once it has been redeemed in the studio ledger.',
  },
  {
    title: '18+ Legal Age Requirement (UK Law)',
    body: 'Under the Tattooing of Minors Act 1969, it is strictly illegal in the United Kingdom to tattoo anyone under the age of 18, even with parental or guardian consent. Every recipient must be aged 18 or over on the day of their appointment and present valid government-issued photographic ID. No refund is given where a voucher is purchased for someone under 18.',
  },
  {
    title: 'Consultation & Studio Discretion',
    body: 'Redemption is subject to standard design consultation, placement suitability, skin health, and Helen’s artistic discretion. Tattoos by Helen reserves the right to decline or postpone a tattoo appointment where proceeding would be unsafe, unsuitable, unlawful, or where a client appears intoxicated or unwell.',
  },
];

export function LegalPage({ hasBanner }: LegalPageProps) {
  function scrollToSection(id: string) {
    const el = document.getElementById(id);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  return (
    <div className={`page-shell ${hasBanner ? 'with-banner' : ''}`}>
      <header className="page-header">
        <span className="eyebrow">Tattoos by Helen · Terms &amp; Policies (Version 2026-v1)</span>
        <h1 className="page-title">
          Studio Policies &amp; Terms
          <span className="page-script">clear &amp; fair</span>
        </h1>
        <div style={{ margin: '12px 0' }}>
          <BotanicalSprig width={150} />
        </div>
        <p className="page-lead">
          Everything you need to know about ordering and redeeming gift vouchers, statutory 18+ age verification,
          appointments, aftercare responsibilities, and how your details are looked after.
        </p>
      </header>

      <div className="legal-layout">
        <nav className="legal-jump-bar" aria-label="Legal policy sections">
          {JUMP_LINKS.map((item) => (
            <button
              key={item.id}
              type="button"
              className="legal-jump-pill"
              onClick={() => scrollToSection(item.id)}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="alert alert-info">
          <ShieldAlert size={17} style={{ flexShrink: 0, marginTop: 2 }} />
          <span>
            These studio terms are written for UK trading (England &amp; Wales) and reflect core statutory rules such
            as the <em>Tattooing of Minors Act 1969</em>, <em>Consumer Contracts Regulations 2013</em>, and UK GDPR.
            Before launching publicly, Helen should add her full studio trading address, contact email,
            and have the final wording reviewed by a qualified UK solicitor.
          </span>
        </div>

        {/* Section 1: Gift Voucher Terms */}
        <section id="vouchers" className="paper-card legal-section">
          <span className="eyebrow">Section 1 · Last Updated December 2026</span>
          <h2 className="font-serif legal-heading">Gift Voucher Terms &amp; Conditions</h2>

          <div className="terms-summary-strip">
            <div className="terms-summary-chip">
              <CalendarClock size={14} />
              <span>6-month maximum validity</span>
            </div>
            <div className="terms-summary-chip">
              <ShieldCheck size={14} />
              <span>Named recipient only</span>
            </div>
            <div className="terms-summary-chip">
              <Gift size={14} />
              <span>No resale · No cash value</span>
            </div>
          </div>

          <ol className="legal-clauses">
            {VOUCHER_CLAUSES.map((clause) => (
              <li key={clause.title} className="legal-clause-item">
                <h3 className="legal-clause-title">{clause.title}</h3>
                <p className="legal-clause-body">{clause.body}</p>
              </li>
            ))}
          </ol>
        </section>

        {/* Section 2: Age & Photo ID */}
        <section id="age-id" className="paper-card legal-section">
          <span className="eyebrow">Section 2</span>
          <h2 className="font-serif legal-heading">Age Verification &amp; Health Disclosure (18+)</h2>
          <p className="legal-clause-body">
            Tattoos by Helen operates a strict <strong>Challenge 25</strong> policy. Regardless of appearance or voucher
            ownership, clients must bring valid, in-date photographic ID to their appointment — accepted documents are
            a UK/international passport, photocard driving licence, or PASS-accredited proof-of-age card. Digital
            photos or screenshots of ID cannot be accepted.
          </p>
          <p className="legal-clause-body" style={{ marginTop: 12 }}>
            For your safety, please disclose any relevant medical conditions, allergies (including latex, pigments, or
            adhesives), blood-thinning medication, skin conditions at the placement site, or pregnancy/breastfeeding
            prior to booking. Tattoos cannot be performed during pregnancy or while breastfeeding.
          </p>
        </section>

        {/* Section 3: Appointments & Cancellations */}
        <section id="appointments" className="paper-card legal-section">
          <span className="eyebrow">Section 3</span>
          <h2 className="font-serif legal-heading">Bookings, Notice &amp; Cancellations</h2>
          <p className="legal-clause-body">
            All appointments are subject to studio availability and confirmed directly with Helen. A gift voucher does
            not reserve a specific date until an appointment is formally booked and confirmed.
          </p>
          <p className="legal-clause-body" style={{ marginTop: 12 }}>
            If you need to reschedule an appointment booked using a gift voucher, please give at least{' '}
            <strong>48 hours’ notice</strong>. One reschedule may be arranged within the voucher’s original 6-month
            validity window. Cancellations with less than 48 hours’ notice, late arrivals exceeding 20 minutes, or
            non-attendance (no-shows) may result in the voucher value being forfeited in full to cover lost studio time
            and custom drawing preparation.
          </p>
        </section>

        {/* Section 4: Hygiene & Aftercare */}
        <section id="aftercare" className="paper-card legal-section">
          <span className="eyebrow">Section 4</span>
          <h2 className="font-serif legal-heading">Studio Hygiene &amp; Aftercare Responsibility</h2>
          <p className="legal-clause-body">
            Tattoos by Helen adheres to strict UK hygiene standards using sterile, single-use needles, barriers, and
            fresh pigment caps for every client. Once you leave the studio, healed results — particularly for delicate
            fine-line work — depend closely on your skin type, immune response, lifestyle, and careful adherence to the
            14-day aftercare checklist provided in your appointment and Ink Passport.
          </p>
        </section>

        {/* Section 5: Privacy & UK GDPR */}
        <section id="privacy" className="paper-card legal-section">
          <span className="eyebrow">Section 5</span>
          <h2 className="font-serif legal-heading">Privacy Notice &amp; Data Protection (UK GDPR)</h2>
          <p className="legal-clause-body">
            We collect only the information needed to run the studio smoothly and prevent voucher fraud:
          </p>
          <ul className="legal-list">
            <li>
              <strong>Gift vouchers:</strong> Recipient name, sender name, buyer email, optional note, issue/expiry
              dates, payment method, and the timestamp &amp; version of terms accepted are stored in our secure
              Cloudflare D1 cloud database solely to verify authenticity and enforce single-use redemption.
            </li>
            <li>
              <strong>No website card payments:</strong> Tattoos by Helen does not process or store card details on the
              website. Payment is arranged directly with Helen via bank payment link or cash in studio, and only the
              payment method and confirmation status are stored in the studio ledger.
            </li>
            <li>
              <strong>Ink Passport &amp; enquiries:</strong> Account names, salted password hashes, tattoo logs, and
              placement enquiries are kept securely in Cloudflare D1 to manage your studio history and respond to your
              messages. Optional uploaded reference and healed photos are stored in encrypted, private Cloudflare R2
              object storage accessible only to you and Helen.
            </li>
            <li>
              <strong>Automated studio emails:</strong> We send essential transactional emails for gift voucher orders,
              activation receipts, enquiry confirmations, and appointment updates. Optional Ink Passport tracking and
              milestone emails can be turned off anytime inside your Ink Passport Studio Preferences.
            </li>
            <li>
              <strong>Website statistics:</strong> We use Cloudflare Web Analytics to see how many people visit the
              website, which pages they view, which site or app sent them here, their country, and their type of device
              and browser. It sets no cookies for this, and we do not use it to identify you.
            </li>
            <li>
              <strong>Your rights:</strong> We never sell or rent your personal details. Under UK GDPR you may ask to
              access, correct, or delete your personal data (except minimal financial/redemption records required for
              tax or fraud-prevention obligations).
            </li>
          </ul>
        </section>

        {/* CTA Footer */}
        <section className="paper-card legal-cta">
          <h2 className="font-serif" style={{ margin: 0, fontSize: '1.8rem', fontWeight: 400 }}>
            Ready to order a Gift Voucher?
          </h2>
          <p className="muted" style={{ margin: '8px auto 20px', maxWidth: 460, fontSize: '0.92rem' }}>
            Every online and in-studio certificate prints cleanly on A4 paper with its unique single-use code, QR, and
            exact 6-month expiry date.
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'center', gap: 10 }}>
            <Link to="/vouchers" className="btn btn-primary">
              <Gift size={15} /> Order a Gift Voucher
            </Link>
            <Link to="/" className="btn btn-outline">
              <ArrowLeft size={15} /> Return to 3D Gallery
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
