import { collection, doc, onSnapshot, setDoc, deleteDoc, writeBatch, serverTimestamp, arrayUnion } from 'firebase/firestore';
import { db } from '../lib/firebase.js';
import { fire, committed, pendingOf, readDoc, updated, created, snapList, uid } from './base.js';
import { currentUser } from './auth.js';
import { logAudit, diffFields } from './audit.js';
import { SECTIONS } from './schema.js';

/** A non-empty list of known services, in the fixed order. */
export function cleanSectionList(list) {
  const out = SECTIONS.filter((s) => (list || []).includes(s));
  if (!out.length) throw new Error('no-section');
  return out;
}

export function watchStaff(salonId, cb) {
  return onSnapshot(collection(db, 'salons', salonId, 'staff'), (s) => cb(snapList(s)), () => cb([]));
}

/**
 * My own staff record. A record this device has just written (joining, a new salon) counts only after the server has
 * it: until then the server refuses every other listener, and a refused listener never starts again.
 */
export function watchMe(salonId, cb) {
  let last;
  return onSnapshot(doc(db, 'salons', salonId, 'staff', uid()), { includeMetadataChanges: true }, (s) => {
    const me = s.exists() ? { id: s.id, ...s.data() } : null;
    if (me && !me.createdAt && pendingOf(s)) return;
    const now = JSON.stringify(me);
    if (now === last) return; // only the metadata changed
    last = now;
    cb(me);
  }, () => cb(null));
}

export async function getMyStaff(salonId) {
  try {
    const s = await readDoc(doc(db, 'salons', salonId, 'staff', uid()));
    return s.exists() ? { id: s.id, ...s.data() } : null;
  } catch {
    return null;
  }
}

export function updateStaff(salonId, member, patch) {
  if (member.uid === uid() && patch.role && patch.role !== member.role) throw new Error('own-role');
  const next = { ...member, ...patch, ...updated() };
  next.sections = cleanSectionList(next.sections);
  delete next.id;
  delete next._pending;
  fire(setDoc(doc(db, 'salons', salonId, 'staff', member.uid), next), 'staff');
  logAudit(salonId, 'staff.update', `salons/${salonId}/staff/${member.uid}`, diffFields(member, { ...member, ...patch }));
}

export function removeStaff(salonId, member) {
  if (member.uid === uid()) throw new Error('own-remove');
  fire(deleteDoc(doc(db, 'salons', salonId, 'staff', member.uid)), 'staff');
  logAudit(salonId, 'staff.remove', `salons/${salonId}/staff/${member.uid}`, { role: [member.role, null] });
}

/** Join a salon from an invite link: create own staff doc with the invite's role and services. */
export async function acceptInvite(salonId) {
  const me = uid();
  const email = (currentUser()?.email || '').toLowerCase();
  const inv = await readDoc(doc(db, 'salons', salonId, 'invites', email));
  if (!inv.exists()) throw Object.assign(new Error('no-invite'), { code: 'no-invite' });
  const batch = writeBatch(db);
  batch.set(doc(db, 'salons', salonId, 'staff', me), {
    uid: me,
    name: inv.data().name || currentUser()?.displayName || email.split('@')[0], // never the address: customers see this name
    email,
    role: inv.data().role,
    sections: inv.data().sections,
    active: true,
    ...created(),
  });
  batch.set(doc(db, 'users', me), { salonIds: arrayUnion(salonId), lastSalonId: salonId, updatedAt: serverTimestamp() }, { merge: true });
  await committed(batch.commit(), 'join');
  fire(deleteDoc(doc(db, 'salons', salonId, 'invites', email)), 'invite');
  return inv.data().role;
}
