// The frame of every team screen. Desktop: the whole salon in one side menu. Phone: five places at the bottom, the
// rest under "More". What a person does not work with is not shown (the database rules refuse it as well).
import { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import Icon from './Icon.jsx';
import Sheet from './Sheet.jsx';
import TopBar from './TopBar.jsx';
import { useT } from '../lib/i18n/useT.js';
import { useApp } from '../hooks/useApp.jsx';
import { useSalon } from '../hooks/useSalon.jsx';
import * as nails from '../screens/nails/routes.jsx';
import * as beard from '../screens/beard/routes.jsx';

// need: nothing = everybody of the team, 'manager' = owner and managers, 'owner' = the owner only
const GROUPS = [
  {
    key: 'nav.g_day',
    items: [
      { to: '/today', key: 'nav.today', icon: 'day' },
      { to: '/inbox', key: 'nav.inbox', icon: 'chat', badge: 'unread' },
      { to: '/calendar', key: 'nav.calendar', icon: 'calendar' },
      { to: '/scan', key: 'nav.scan', icon: 'qr' },
      { to: '/home', key: 'nav.chair', icon: 'scissors' },
    ],
  },
  {
    key: 'nav.g_shop',
    items: [
      { to: '/stock', key: 'nav.stock', icon: 'box' },
      { to: '/shop', key: 'nav.shop', icon: 'bag' },
      { to: '/offers', key: 'nav.offers', icon: 'megaphone' },
    ],
  },
  {
    key: 'nav.g_team',
    items: [
      { to: '/time', key: 'nav.time', icon: 'clock' },
      { to: '/owner/staff', key: 'nav.staff', icon: 'users', need: 'owner' },
      { to: '/salaries', key: 'nav.salaries', icon: 'wallet', need: 'owner' },
    ],
  },
  {
    key: 'nav.g_manage',
    items: [
      { to: '/owner', key: 'nav.dashboard', icon: 'chart', end: true, need: 'manager' },
      { to: '/owner/requests', key: 'nav.requests', icon: 'list', need: 'manager', badge: 'newRequests' },
      { to: '/owner/products', key: 'nav.products', icon: 'tag', need: 'manager' },
      { to: '/owner/catalog', key: 'nav.catalog', icon: 'grid', section: 'hair', need: 'manager' },
      { to: '/owner/swatch-scan', key: 'nav.swatch', icon: 'swatch', section: 'hair', need: 'manager' },
      ...nails.OWNER_TABS.map((n) => ({ to: n.to, key: n.labelKey, icon: n.icon, section: 'nails', need: 'manager' })),
      ...beard.OWNER_TABS.map((n) => ({ to: n.to, key: n.labelKey, icon: n.icon, section: 'beard', need: 'manager' })),
      { to: '/owner/reports', key: 'nav.reports', icon: 'print', need: 'manager' },
      { to: '/owner/settings', key: 'nav.settings', icon: 'settings', need: 'manager' },
    ],
  },
];
const BAR = ['/today', '/inbox', '/calendar', '/stock'];

function Badge({ n, className = '' }) {
  return n ? <span className={`num grid h-5 min-w-5 place-items-center rounded-full bg-risk px-1 text-[12px] font-semibold leading-none text-white ${className}`}>{n > 99 ? '99+' : n}</span> : null;
}

/** back: a page inside a place (a booking, one offer) goes back to where the person came from. */
export default function OwnerLayout({ title, children, actions, back = false, wide = false }) {
  const { t, name } = useT();
  const app = useApp();
  const salon = useSalon();
  const navigate = useNavigate();
  const { pathname, key } = useLocation();
  const [more, setMore] = useState(false);
  useEffect(() => setMore(false), [pathname]);
  const on = app.salon?.sections || { hair: true };
  const may = (n) => (n.need !== 'owner' || app.isOwner) && (n.need !== 'manager' || app.isManager) && (!n.section || on[n.section]);
  const groups = GROUPS.map((g) => ({ ...g, items: g.items.filter(may) })).filter((g) => g.items.length);
  const all = groups.flatMap((g) => g.items);
  const inBar = BAR.map((to) => all.find((n) => n.to === to)).filter(Boolean);
  const elsewhere = !BAR.some((to) => pathname.startsWith(to));
  const rest = all.filter((n) => !BAR.includes(n.to)).reduce((s, n) => s + (n.badge ? salon[n.badge] || 0 : 0), 0);
  const goBack = () => (key === 'default' ? navigate('/today') : navigate(-1));

  const side = (n) => (
    <NavLink
      key={n.to}
      to={n.to}
      end={n.end}
      className={({ isActive }) => `press flex min-h-[44px] items-center gap-3 rounded-control px-3 ${isActive ? 'bg-plum text-onplum' : 'text-ink active:bg-surface2'}`}
    >
      <Icon name={n.icon} size={20} />
      <span className="flex-1 whitespace-nowrap text-[15px] font-medium">{t(n.key)}</span>
      {n.badge ? <Badge n={salon[n.badge]} /> : null}
    </NavLink>
  );
  const tab = 'press relative flex min-h-[60px] flex-1 flex-col items-center justify-center gap-0.5 text-[12px] font-medium';

  return (
    <div className="min-h-dvh desk:flex">
      <aside className="no-print sticky top-0 hidden h-dvh w-[260px] shrink-0 flex-col border-line bg-surface p-4 desk:flex ltr:border-r rtl:border-l">
        <div className="mb-3 px-2">
          <div className="font-display text-lg leading-tight">{name({ en: app.salon?.name, ar: app.salon?.nameAr })}</div>
          <div className="truncate text-[13px] text-ink2">{app.me?.name}{app.role ? ` · ${t(`role.${app.role}`)}` : ''}</div>
        </div>
        <nav aria-label={t('nav.owner')} className="no-scrollbar -mx-1 flex-1 overflow-y-auto px-1">
          {groups.map((g) => (
            <div key={g.key} className="mb-3">
              <div className="px-3 pb-1 text-[13px] text-ink2">{t(g.key)}</div>
              <div className="flex flex-col gap-0.5">{g.items.map(side)}</div>
            </div>
          ))}
        </nav>
      </aside>

      <main className="screen min-w-0 flex-1 !pb-[calc(96px+env(safe-area-inset-bottom))] desk:!pb-10 desk:px-8">
        <TopBar title={title} back={back} onBack={goBack} right={actions} />
        <div className={`mx-auto ${wide ? 'max-w-[1440px]' : 'max-w-[1200px]'}`}>{children}</div>
      </main>

      <nav aria-label={t('nav.owner')} className="tabbar no-print fixed inset-x-0 bottom-0 z-30 flex border-t border-line bg-surface pb-[env(safe-area-inset-bottom)] desk:hidden">
        {inBar.map((n) => (
          <NavLink key={n.to} to={n.to} className={({ isActive }) => `${tab} ${isActive ? 'text-ink' : 'text-ink2'}`}>
            {({ isActive }) => (
              <>
                <span className={`relative grid h-8 w-14 place-items-center rounded-full ${isActive ? 'bg-plum text-onplum' : ''}`}>
                  <Icon name={n.icon} size={22} />
                  {n.badge ? <Badge n={salon[n.badge]} className="absolute -top-1 ltr:-right-0.5 rtl:-left-0.5" /> : null}
                </span>
                {t(n.key)}
              </>
            )}
          </NavLink>
        ))}
        <button type="button" onClick={() => setMore(true)} aria-expanded={more} className={`${tab} ${elsewhere ? 'text-ink' : 'text-ink2'}`}>
          <span className={`relative grid h-8 w-14 place-items-center rounded-full ${elsewhere ? 'bg-plum text-onplum' : ''}`}>
            <Icon name="more" size={22} />
            <Badge n={rest} className="absolute -top-1 ltr:-right-0.5 rtl:-left-0.5" />
          </span>
          {t('nav.more')}
        </button>
      </nav>

      <Sheet open={more} modal onClose={() => setMore(false)} title={t('nav.more')}>
        <div className="max-h-[70vh] overflow-y-auto pb-2">
          {groups.map((g) => {
            const items = g.items.filter((n) => !BAR.includes(n.to));
            return items.length ? (
              <div key={g.key} className="mb-4">
                <div className="mb-2 text-[13px] text-ink2">{t(g.key)}</div>
                <div className="grid grid-cols-3 gap-2">
                  {items.map((n) => (
                    <NavLink key={n.to} to={n.to} end={n.end} className={({ isActive }) => `press relative flex min-h-[84px] flex-col items-center justify-center gap-1.5 rounded-control border px-1 text-center text-[13px] font-medium leading-tight ${isActive ? 'border-plum bg-plum text-onplum' : 'border-line bg-surface text-ink'}`}>
                      <Icon name={n.icon} size={24} />
                      {t(n.key)}
                      {n.badge ? <Badge n={salon[n.badge]} className="absolute top-2 ltr:right-2 rtl:left-2" /> : null}
                    </NavLink>
                  ))}
                </div>
              </div>
            ) : null;
          })}
        </div>
      </Sheet>
    </div>
  );
}
