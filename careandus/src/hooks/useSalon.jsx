// The salon's day, live on every screen of the team: bookings, stock, orders, team, conversations, website requests.
// One subscription each for the whole app, so Today, the calendar and the badges always say the same.
import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { useApp } from './useApp.jsx';
import { useLive } from './useLive.js';
import { useSession } from './useSession.jsx';
import { translate } from '../lib/i18n/useT.js';
import { watchVisit } from '../services/consultations.js';
import { watchPolishes } from '../services/sections/nails.js';
import { changeBooking } from '../services/salon/bookings.js';
import { visitSummary } from '../reports/visit.js';
import { watchOpenBookings } from '../services/salon/bookings.js';
import { watchStock } from '../services/salon/stock.js';
import { watchOrders } from '../services/salon/orders.js';
import { watchChats } from '../services/salon/chats.js';
import { watchOffers } from '../services/salon/offers.js';
import { watchStaff } from '../services/staff.js';
import { watchRequests } from '../services/requests.js';
import { watchClients } from '../services/clients.js';
import { dayKey } from '../lib/time.js';

const NONE = [];
const EMPTY = { bookings: NONE, stock: NONE, orders: NONE, staff: NONE, team: NONE, chats: NONE, requests: NONE, offers: NONE, clients: NONE, unread: 0, newRequests: 0, loading: false, today: dayKey(), now: new Date() };
const Ctx = createContext(EMPTY);

/** A clock that ticks every half minute, so "waiting 12 min" and the day itself stay right on a screen left open. */
export function useNow(ms = 30000) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), ms);
    return () => clearInterval(id);
  }, [ms]);
  return now;
}

export function SalonProvider({ children }) {
  const app = useApp();
  const now = useNow();
  const today = dayKey(now);
  const id = app.isStaff ? app.salonId : null;
  const on = (watch) => (id ? (cb) => watch(id, cb) : null);
  const [bookings, loading] = useLive(on(watchOpenBookings), [id, today], NONE);
  const [stock] = useLive(on(watchStock), [id], NONE);
  const [orders] = useLive(on(watchOrders), [id, today], NONE);
  const [staff] = useLive(on(watchStaff), [id], NONE);
  const [chats] = useLive(on(watchChats), [id], NONE);
  const [requests] = useLive(on(watchRequests), [id], NONE);
  const [offers] = useLive(on(watchOffers), [id], NONE);
  const [clients] = useLive(on(watchClients), [id], NONE);

  const value = useMemo(() => {
    const team = staff.filter((m) => m.active).sort((a, b) => (a.name || '').localeCompare(b.name || ''));
    return {
      bookings, stock, orders, staff, team, chats, requests, offers, clients, loading, today, now,
      unread: chats.reduce((s, c) => s + (c.unread || 0), 0),
      newRequests: requests.filter((r) => (r.status || 'new') === 'new').length,
    };
  }, [bookings, stock, orders, staff, chats, requests, offers, clients, loading, today, now]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useSalon = () => useContext(Ctx);

/** What was chosen with the mirror, in the customer's words: one line for her page and the booking. */
export function choiceText(list, { lang, catalog, polishes, products }) {
  const t = (k, v) => translate(lang, k, v);
  const name = (n) => (lang === 'ar' ? n?.ar || n?.en : n?.en || n?.ar) || '';
  return visitSummary(list, { t, name, catalog, polishes, products }).services.flatMap((s) => s.lines).join(' · ').slice(0, 300);
}

/** While somebody chooses a look with the mirror, the booking of this visit keeps the latest choice. */
export function VisitSync() {
  const app = useApp();
  const session = useSession();
  const { bookings } = useSalon();
  const visitId = session.active && session.mode === 'chair' ? session.visitId : null;
  const booking = visitId ? bookings.find((b) => b.visitId === visitId) || null : null;
  const live = booking ? app.salonId : null;
  const [list] = useLive(live ? (cb) => watchVisit(app.salonId, visitId, cb) : null, [live, visitId], NONE);
  const [polishes] = useLive(live && booking.section === 'nails' ? (cb) => watchPolishes(app.salonId, cb) : null, [live, booking?.section], NONE);
  const text = booking && list?.length ? choiceText(list, { lang: booking.lang === 'en' ? 'en' : 'ar', catalog: app.catalog, polishes, products: app.products }) : '';
  useEffect(() => {
    if (text && booking && booking.status !== 'finished' && text !== booking.choice) changeBooking(app.salonId, booking, { choice: text });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, booking?.id]);
  return null;
}

/** Where a finished mirror session leads: back to the booking it belongs to, or to the home screen. */
export function useVisitBack(visitId) {
  const { bookings } = useSalon();
  const b = visitId ? bookings.find((x) => x.visitId === visitId) : null;
  return b ? `/booking/${b.id}` : null;
}
