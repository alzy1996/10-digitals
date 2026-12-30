import { lazy, Suspense, useEffect, useLayoutEffect, useState } from 'react';
import { BrowserRouter, Navigate, Route, Routes, useLocation, useNavigationType } from 'react-router-dom';
import { LangProvider, useT } from './lib/i18n/useT.js';
import { SnackbarProvider } from './components/Snackbar.jsx';
import { AppProvider, useApp } from './hooks/useApp.jsx';
import { SessionProvider, useSession } from './hooks/useSession.jsx';
import { SalonProvider, VisitSync } from './hooks/useSalon.jsx';
import CrashGuard from './components/CrashGuard.jsx';
import DemoMessage from './components/DemoMessage.jsx';
import Logo from './components/Logo.jsx';
import { routerBase } from './lib/url.js';
import { demoMode } from './lib/firebase.js';
import { visiting } from './site/salon.js';
import * as nails from './screens/nails/routes.jsx';
import * as beard from './screens/beard/routes.jsx';

const Site = lazy(() => import('./site/Site.jsx'));
const S01Splash = lazy(() => import('./screens/S01Splash.jsx'));
const S02Login = lazy(() => import('./screens/S02Login.jsx'));
const Join = lazy(() => import('./screens/Join.jsx'));
const CreateSalon = lazy(() => import('./screens/CreateSalon.jsx'));
const S03Home = lazy(() => import('./screens/S03Home.jsx'));
const S04Capture = lazy(() => import('./screens/S04Capture.jsx'));
const S05Profile = lazy(() => import('./screens/S05Profile.jsx'));
const S06History = lazy(() => import('./screens/S06History.jsx'));
const S07Goals = lazy(() => import('./screens/S07Goals.jsx'));
const S08Looks = lazy(() => import('./screens/S08Looks.jsx'));
const S09ColorLab = lazy(() => import('./screens/S09ColorLab.jsx'));
const S10CutStudio = lazy(() => import('./screens/S10CutStudio.jsx'));
const S11Compare = lazy(() => import('./screens/S11Compare.jsx'));
const S12AiConsent = lazy(() => import('./screens/S12AiConsent.jsx'));
const S13AiLook = lazy(() => import('./screens/S13AiLook.jsx'));
const S14Agreement = lazy(() => import('./screens/S14Agreement.jsx'));
const S15Done = lazy(() => import('./screens/S15Done.jsx'));
const S16LookCodeEntry = lazy(() => import('./screens/S16LookCodeEntry.jsx'));
const S17Dashboard = lazy(() => import('./screens/S17Dashboard.jsx'));
const S18Catalog = lazy(() => import('./screens/S18Catalog.jsx'));
const S19SwatchScan = lazy(() => import('./screens/S19SwatchScan.jsx'));
const S20Products = lazy(() => import('./screens/S20Products.jsx'));
const S21Staff = lazy(() => import('./screens/S21Staff.jsx'));
const S22Settings = lazy(() => import('./screens/S22Settings.jsx'));
const S23Reports = lazy(() => import('./screens/S23Reports.jsx'));
const S24TryAtHome = lazy(() => import('./screens/S24TryAtHome.jsx'));
const S25LookCodeResult = lazy(() => import('./screens/S25LookCodeResult.jsx'));
const S26LiveHair = lazy(() => import('./screens/S26LiveHair.jsx'));
const S27Requests = lazy(() => import('./screens/S27Requests.jsx'));
const VisitCard = lazy(() => import('./screens/VisitCard.jsx'));
// the salon's day
const Today = lazy(() => import('./screens/salon/Today.jsx'));
const Inbox = lazy(() => import('./screens/salon/Inbox.jsx'));
const Calendar = lazy(() => import('./screens/salon/Calendar.jsx'));
const Scan = lazy(() => import('./screens/salon/Scan.jsx'));
const Visit = lazy(() => import('./screens/salon/Visit.jsx'));
const Stock = lazy(() => import('./screens/salon/Stock.jsx'));
const Shop = lazy(() => import('./screens/salon/Shop.jsx'));
const Offers = lazy(() => import('./screens/salon/Offers.jsx'));
const Time = lazy(() => import('./screens/salon/Time.jsx'));
const Salaries = lazy(() => import('./screens/salon/Salaries.jsx'));
const Pass = lazy(() => import('./screens/salon/Pass.jsx'));

function Loading() {
  return (
    <div className="grid min-h-dvh place-items-center bg-bg" aria-busy>
      <div className="text-center">
        <Logo className="text-[44px]" />
        <div className="mx-auto mt-4 h-0.5 w-16 bg-clay" style={{ animation: 'pulse-soft 1.2s infinite' }} />
      </div>
    </div>
  );
}

/** Every page opens at its top. Going back keeps the place where the person was, and so does a link to one card (#meta). */
function ScrollTop() {
  const { pathname, hash } = useLocation();
  const how = useNavigationType();
  useLayoutEffect(() => {
    if (how !== 'POP' && !hash) window.scrollTo(0, 0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname]);
  return null;
}

/** GitHub Pages demo build: one line on every screen so nobody mistakes it for the live app. */
function DemoBanner({ front = false }) {
  const { t } = useT();
  const loc = useLocation();
  if (!demoMode || (loc.pathname === '/' && !front)) return null; // the website says it in its own top line
  return (
    <div role="note" className="bg-[#e4d1c0] px-4 py-1.5 text-center text-xs text-[#5d4c40]">
      {t('demo.banner')}
    </div>
  );
}

/** "/" is the website for visitors. Signed-in staff go straight to their salon. Decided once per visit. */
function Front() {
  const app = useApp();
  const [visitor, setVisitor] = useState(() => (visiting() ? true : null));
  useEffect(() => {
    if (visitor === null && !app.loading) setVisitor(!app.staffUser);
  }, [visitor, app.loading, app.staffUser]);
  if (visitor === null) return app.salonId || app.staffUser ? <Loading /> : <Site />; // a salon phone waits for the sign-in check
  if (visitor) return <Site />;
  return (
    <>
      <DemoBanner front />
      <S01Splash />
    </>
  );
}

/** Staff-only routes: signed in (not anonymous) and an active staff member of the selected salon. */
function StaffOnly({ children, manager = false, owner = false }) {
  const app = useApp();
  const loc = useLocation();
  if (app.loading) return <Loading />;
  if (!app.staffUser) return <Navigate to="/login" replace state={{ from: loc.pathname }} />;
  if (!app.salonId || app.me === null) return <Navigate to="/" replace />;
  if (!app.isStaff || !app.salon) return <Loading />; // every screen may count on the salon being there
  if ((manager && !app.isManager) || (owner && !app.isOwner)) return <Navigate to="/today" replace />;
  return children;
}

/** Consultation screens: an active session (chair for staff, or the customer's Try at home). */
function InSession({ children }) {
  const session = useSession();
  const app = useApp();
  if (session.active && session.mode === 'home') return children;
  return <StaffOnly>{session.active ? children : <Navigate to={app.isStaff ? '/home' : '/'} replace />}</StaffOnly>;
}

function AppRoutes() {
  return (
    <Suspense fallback={<Loading />}>
      <Routes>
        <Route path="/" element={<Front />} />
        <Route path="/login" element={<S02Login />} />
        <Route path="/join" element={<Join />} />
        <Route path="/create-salon" element={<CreateSalon />} />
        <Route path="/home" element={<StaffOnly><S03Home /></StaffOnly>} />
        <Route path="/today" element={<StaffOnly><Today /></StaffOnly>} />
        <Route path="/inbox" element={<StaffOnly><Inbox /></StaffOnly>} />
        <Route path="/inbox/:chatId" element={<StaffOnly><Inbox /></StaffOnly>} />
        <Route path="/calendar" element={<StaffOnly><Calendar /></StaffOnly>} />
        <Route path="/scan" element={<StaffOnly><Scan /></StaffOnly>} />
        <Route path="/booking/:code" element={<StaffOnly><Visit /></StaffOnly>} />
        <Route path="/stock" element={<StaffOnly><Stock /></StaffOnly>} />
        <Route path="/shop" element={<StaffOnly><Shop /></StaffOnly>} />
        <Route path="/offers" element={<StaffOnly><Offers /></StaffOnly>} />
        <Route path="/time" element={<StaffOnly><Time /></StaffOnly>} />
        <Route path="/salaries" element={<StaffOnly owner><Salaries /></StaffOnly>} />
        <Route path="/b/:salonId/:code" element={<Pass />} />
        <Route path="/code" element={<StaffOnly><S16LookCodeEntry /></StaffOnly>} />
        <Route path="/capture" element={<InSession><S04Capture /></InSession>} />
        <Route path="/profile" element={<InSession><S05Profile /></InSession>} />
        <Route path="/history" element={<InSession><S06History /></InSession>} />
        <Route path="/goals" element={<InSession><S07Goals /></InSession>} />
        <Route path="/looks" element={<InSession><S08Looks /></InSession>} />
        <Route path="/color" element={<InSession><S09ColorLab /></InSession>} />
        <Route path="/cut" element={<InSession><S10CutStudio /></InSession>} />
        <Route path="/compare" element={<InSession><S11Compare /></InSession>} />
        <Route path="/ai/consent" element={<StaffOnly><InSession><S12AiConsent /></InSession></StaffOnly>} />
        <Route path="/ai/result" element={<StaffOnly><InSession><S13AiLook /></InSession></StaffOnly>} />
        <Route path="/agreement" element={<StaffOnly><InSession><S14Agreement /></InSession></StaffOnly>} />
        <Route path="/done" element={<StaffOnly><S15Done /></StaffOnly>} />
        <Route path="/visit/:visitId" element={<StaffOnly><VisitCard /></StaffOnly>} />
        <Route path="/owner" element={<StaffOnly manager><S17Dashboard /></StaffOnly>} />
        <Route path="/owner/catalog" element={<StaffOnly manager><S18Catalog /></StaffOnly>} />
        <Route path="/owner/swatch-scan" element={<StaffOnly manager><S19SwatchScan /></StaffOnly>} />
        <Route path="/owner/requests" element={<StaffOnly manager><S27Requests /></StaffOnly>} />
        <Route path="/nails/owner/requests" element={<Navigate to="/owner/requests" replace />} />
        <Route path="/owner/products" element={<StaffOnly manager><S20Products /></StaffOnly>} />
        <Route path="/owner/staff" element={<StaffOnly manager><S21Staff /></StaffOnly>} />
        <Route path="/owner/settings" element={<StaffOnly manager><S22Settings /></StaffOnly>} />
        <Route path="/owner/reports" element={<StaffOnly manager><S23Reports /></StaffOnly>} />
        <Route path="/t/:salonId" element={<S24TryAtHome />} />
        <Route path="/t/:salonId/live" element={<S26LiveHair />} />
        <Route path="/t/:salonId/code" element={<S25LookCodeResult />} />
        {nails.routes({ StaffOnly, InSession })}
        {beard.routes({ StaffOnly, InSession })}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Suspense>
  );
}

export default function App() {
  return (
    <LangProvider>
      <SnackbarProvider>
        <BrowserRouter basename={routerBase || undefined}>
          <AppProvider>
            <SessionProvider>
              <SalonProvider>
                <VisitSync />
                <ScrollTop />
                <DemoBanner />
                <CrashGuard>
                  <AppRoutes />
                </CrashGuard>
                {demoMode ? <DemoMessage /> : null}
              </SalonProvider>
            </SessionProvider>
          </AppProvider>
        </BrowserRouter>
      </SnackbarProvider>
    </LangProvider>
  );
}
