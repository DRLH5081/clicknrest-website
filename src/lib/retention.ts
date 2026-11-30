import type Database from "better-sqlite3";

/**
 * Automatic data clean-up (UK GDPR storage limitation), as stated in the privacy policy:
 * - Bookings that were paid: guest details removed 6 years after check-out (amounts kept for the accounts).
 * - Bookings never paid (expired, abandoned or cancelled unpaid): guest details removed after 12 months.
 * - Enquiries and copies of sent emails: deleted after 12 months.
 * Runs once a day.
 */
export const RETENTION = { paidBookingYears: 6, otherMonths: 12 };

export function runRetention(db: Database.Database): { bookings: number; enquiries: number; emails: number } {
  const anonymise = `UPDATE bookings SET guest_name = 'Deleted guest', guest_email = '', guest_phone = '', guest_message = '', admin_notes = '', cancellation_reason = '', updated_at = datetime('now')
    WHERE guest_name != 'Deleted guest' AND is_demo = 0 AND `;
  return db.transaction(() => {
    const paid = db.prepare(anonymise + `(amount_paid > 0 OR status = 'confirmed') AND check_out < date('now', '-${RETENTION.paidBookingYears} years')`).run().changes;
    const unpaid = db.prepare(anonymise + `amount_paid = 0 AND status != 'confirmed' AND created_at < datetime('now', '-${RETENTION.otherMonths} months')`).run().changes;
    const enquiries = db.prepare(`DELETE FROM enquiries WHERE created_at < datetime('now', '-${RETENTION.otherMonths} months')`).run().changes;
    const emails = db.prepare(`DELETE FROM email_outbox WHERE created_at < datetime('now', '-${RETENTION.otherMonths} months')`).run().changes;
    return { bookings: paid + unpaid, enquiries, emails };
  })();
}
