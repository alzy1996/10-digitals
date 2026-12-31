import { useNavigate } from 'react-router-dom';
import { useApp } from './useApp.jsx';
import { useSession } from './useSession.jsx';
import { newVisitId, sectionEntry } from '../lib/sections.js';
import { changeBooking } from '../services/salon/bookings.js';

/** "Choose with the mirror" for a booking: the look, the Agreement Card and the booking share one visit id. */
export function useStartService() {
  const app = useApp();
  const session = useSession();
  const navigate = useNavigate();
  return async (booking, client) => {
    const visitId = booking.visitId || newVisitId();
    if (!booking.visitId) changeBooking(app.salonId, booking, { visitId });
    await session.start('chair', { client: client ? { ...client } : { id: booking.clientId, displayName: booking.clientName, phone: booking.clientPhone }, salonId: app.salonId, section: booking.section, visitId });
    navigate(sectionEntry(booking.section));
  };
}
