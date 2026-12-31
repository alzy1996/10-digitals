// Which salon this website belongs to ("Try it live" and "Book now"): the one named in VITE_SITE_SALON (the salon
// id, not a secret), otherwise the salon this device works for, otherwise the only salon there is. With several
// salons and no setting it belongs to none: a booking must never reach the wrong salon.
// The Pages demo builds a salon in memory on the first tap.
import { demoMode } from '../lib/firebase.js';
import { signInDemo } from '../services/auth.js';
import { createSalon, getPublicSalon, onlyPublicSalon } from '../services/salons.js';
import { runningOffers } from '../services/salon/offers.js';
import { APP } from '../config/app.js';

let demoSalon = null;
let guest = false; // demo build: the demo user belongs to the website, so "/" stays the website

export const visiting = () => guest;
/** The staff door of the website: from here on "/" is the staff start screen again. */
export const leaveSite = () => {
  guest = false;
};

const setSalonId = (own) => import.meta.env.VITE_SITE_SALON || own || '';

export async function siteSalonId(own = '') {
  if (demoMode) {
    if (!demoSalon) {
      guest = true;
      signInDemo();
      demoSalon = createSalon({ name: APP.name, nameAr: APP.nameAr, whatsapp: '', ownerName: 'Demo', sections: { hair: true, nails: true, beard: true } });
    }
    return demoSalon;
  }
  return setSalonId(own) || (await onlyPublicSalon())?.id || '';
}

/** Public profile of that salon (name, WhatsApp number), or null when it belongs to none. Rejects without a connection. */
export async function siteSalon(own = '') {
  if (demoMode) return null;
  const id = setSalonId(own);
  return id ? getPublicSalon(id) : onlyPublicSalon();
}

/** The offers that run today. The demo has some after its salon exists (the first "Try it live" or booking). */
export async function siteOffers(own = '') {
  const id = demoMode ? await demoSalon : (await siteSalon(own))?.id;
  return id ? runningOffers(id) : [];
}
