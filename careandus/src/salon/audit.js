// The change log in plain words: "Booking · Finished" instead of booking.finished. Every action has the form thing.verb;
// catalogs name the list in between (catalog.beard.update, nails.polish.import).
const DID = {
  signature: 'change', order: 'change', update: 'change', save: 'change', fix: 'change', offers: 'change',
  delete: 'delete', remove: 'delete', hide: 'delete', sweep: 'delete', forget: 'delete',
};
const WHAT = { attendance: 'attendance', swatchLine: 'swatch', payment: 'pay' };

/** The two text keys of an action. */
export function auditWords(action) {
  const parts = String(action || '').split('.');
  const verb = parts[parts.length - 1];
  return [`audit.what.${WHAT[parts[0]] || parts[0]}`, `audit.did.${DID[verb] || verb}`];
}
