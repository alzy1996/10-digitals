// The whole salon day against the Firebase Emulator Suite, with the real security rules and three separate phones:
// the owner, one member of the team and a customer who has no account.
// Needs: `npm run emulators` and the dev server with VITE_USE_EMULATORS=true.
// Usage: E2E_OUT=/tmp/shots node scripts/e2e-salon.cjs   (E2E_BASE, E2E_AUTH when other ports are used)
const { chromium } = require('playwright');
const fs = require('node:fs');
const path = require('node:path');
const T = require('../src/lib/i18n/en.json');

const BASE = process.env.E2E_BASE || 'http://127.0.0.1:5173';
const AUTH = process.env.E2E_AUTH || 'http://127.0.0.1:9099';
const PROJECT = 'demo-careandus';
const OUT = process.env.E2E_OUT || path.join(process.cwd(), 'e2e-shots');
fs.mkdirSync(OUT, { recursive: true });

const SALON = { latitude: 23.61, longitude: 58.41, accuracy: 12 };
const AWAY = { latitude: 23.65, longitude: 58.41, accuracy: 12 };
const results = [];
const errors = [];
const phones = {};
function check(name, ok, detail = '') {
  results.push({ name, ok });
  console.log('[salon]', ok ? 'PASS' : 'FAIL', name, detail);
}

async function oobLink(email) {
  for (let i = 0; i < 20; i += 1) {
    const j = await (await fetch(`${AUTH}/emulator/v1/projects/${PROJECT}/oobCodes`)).json();
    const code = (j.oobCodes || []).filter((c) => c.email === email && c.requestType === 'EMAIL_SIGNIN').at(-1);
    if (code) return code.oobLink.replace('http://localhost', 'http://127.0.0.1');
    await new Promise((ok) => setTimeout(ok, 400));
  }
  throw new Error('no sign-in link');
}

(async () => {
  const browser = await chromium.launch();
  const sent = []; // WhatsApp windows
  const phone = async (name, geolocation) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, locale: 'en-GB', timezoneId: 'Asia/Muscat', geolocation, permissions: geolocation ? ['geolocation'] : [], serviceWorkers: 'block' });
    await ctx.addInitScript(() => localStorage.setItem('khusla.lang', 'en'));
    await ctx.route('https://wa.me/**', (r) => { sent.push(decodeURIComponent(r.request().url())); return r.fulfill({ contentType: 'text/html', body: 'WhatsApp' }); });
    const page = await ctx.newPage();
    page.setDefaultTimeout(9000);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(`${name}: ${m.text().slice(0, 220)}`); });
    const btn = (label, root = page) => root.getByRole('button', { name: label, exact: true }).first();
    const sheet = () => page.locator('[role=dialog]').last();
    const shot = (n) => page.screenshot({ path: path.join(OUT, `${n}.png`), fullPage: true });
    const signIn = async (email) => {
      await page.locator('#email').fill(email);
      await btn(T['login.sendLink']).click();
      await page.getByText(T['login.sent']).waitFor();
      await page.goto(await oobLink(email));
    };
    phones[name] = page;
    return { ctx, page, btn, sheet, shot, signIn };
  };

  // 1. the owner opens the salon, sets its place and loads the sample day (services, stock, team)
  const owner = await phone('owner', SALON);
  const stamp = Date.now();
  await owner.page.goto(`${BASE}/login`);
  await owner.signIn(`owner${stamp}@example.com`);
  await owner.btn(T['splash.createSalon']).click();
  await owner.page.locator('#nameAr').fill('صالون الاختبار');
  await owner.page.locator('#name').fill('Test Salon');
  await owner.page.locator('#owner').fill('Olga');
  await owner.page.locator('#wa').fill('91234567');
  await owner.btn(T['create.submit']).click();
  await owner.page.waitForURL('**/today', { timeout: 30000 });
  check('owner creates the salon and lands on Today', true);
  const salonId = await owner.page.evaluate(() => localStorage.getItem('khusla.salonId'));

  await owner.page.goto(`${BASE}/owner/settings`);
  await owner.btn(T['settings.placeNow']).click();
  await owner.btn(T['settings.placeAgain']).waitFor();
  check('owner sets the place of the salon', true);
  await owner.btn(T['settings.sample']).click();
  await owner.page.getByText(T['settings.sampleOk']).waitFor({ timeout: 40000 });
  check('owner loads the sample day through the real rules', true);
  await owner.page.goto(`${BASE}/today`);
  await owner.page.getByTestId('visits').locator('li').first().waitFor();
  await owner.shot('s01-today-owner');

  // 2. somebody new joins the team by invite
  const mail = `stylist${stamp}@example.com`;
  const me = 'Dana';
  await owner.page.goto(`${BASE}/owner/staff`);
  await owner.page.locator('#inv-name').fill(me);
  await owner.page.locator('#inv-email').fill(mail);
  await owner.btn(T['staff.sendInvite']).click();
  await owner.page.getByText(T['staff.inviteReady'].replace('{email}', mail)).waitFor();
  const stylist = await phone('stylist', AWAY);
  await stylist.page.goto(`${BASE}/join?salon=${salonId}`);
  await stylist.page.waitForURL('**/login**');
  await stylist.signIn(mail);
  await stylist.page.waitForURL('**/today', { timeout: 30000 });
  check('stylist joins by invite', true);

  // 3. attendance: refused away from the salon, accepted in it
  await stylist.btn(T['salon.clock_in']).click();
  await stylist.page.getByText(/m away from the salon/).waitFor();
  check('clock-in is refused away from the salon', true);
  await stylist.ctx.setGeolocation(SALON);
  await stylist.btn(T['salon.clock_in']).click();
  await stylist.btn(T['salon.clock_out']).waitFor();
  check('clock-in works at the salon', true);
  await stylist.page.goto(`${BASE}/salaries`);
  await stylist.page.waitForURL('**/today');
  check('the team cannot open salaries', true);

  // 4. a customer books on the website and gets the barcode
  const customer = await phone('customer');
  await customer.ctx.addInitScript((id) => localStorage.setItem('khusla.salonId', id), salonId); // stands for VITE_SITE_SALON
  await customer.page.goto(BASE);
  await customer.page.locator('#bk-name').fill('Muna');
  await customer.page.locator('#bk-phone').fill('90001234');
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Muscat' }).format(new Date());
  await customer.page.locator('#bk-day').fill(day);
  await customer.page.locator('#bk-time').selectOption({ index: (await customer.page.locator('#bk-time option').count()) - 1 });
  await customer.page.locator('.cu-yes').click();
  await customer.page.locator('.cu-card button[type=submit]').click();
  await customer.page.locator('.cu-pass svg').waitFor();
  const code = (await customer.page.locator('.cu-pass strong').innerText()).replace(/\s/g, '');
  check('website booking gives the customer a barcode', /^[A-Z2-9]{8}$/.test(code), code);
  await customer.page.waitForTimeout(500);
  check('WhatsApp opens with the link of the booking page', sent.some((u) => u.startsWith('https://wa.me/96891234567') && u.includes(`/b/${salonId}/${code}`)));

  // 5. the owner books it with the new member of the team
  await owner.page.goto(`${BASE}/booking/${code}`);
  await owner.btn(T['salon.book']).click();
  await owner.sheet().getByRole('button', { name: new RegExp(me) }).first().click();
  const free = owner.sheet().locator('button').filter({ hasText: /^\d\d:\d\d$/ });
  await free.first().waitFor();
  await free.last().click();
  await owner.btn(T['salon.book'], owner.sheet()).click();
  await owner.btn(T['salon.arrive']).waitFor();
  check('the request becomes a booking with the same code', true);
  await owner.shot('s02-visit-booked');

  // 6. the stylist scans it: arrival, work, finish with stock and money
  await stylist.page.goto(`${BASE}/scan`);
  await stylist.page.locator('main input').first().click();
  await stylist.page.keyboard.type(code);
  const hit = stylist.page.getByTestId('scan-hit');
  await hit.waitFor();
  await hit.getByText(/Arrived at/).waitFor();
  check('scanning saves the arrival time', true, (await hit.innerText()).split('\n').slice(0, 2).join(' · '));
  await stylist.btn(T['salon.start']).click();
  await stylist.btn(T['salon.finish']).click();
  const s = stylist.sheet();
  await s.getByRole('button', { name: /Gel nails/ }).first().click();
  await s.getByRole('button', { name: /Classic red/ }).first().click();
  await s.getByRole('button', { name: T['salon.pay_cash'], exact: true }).or(s.getByRole('radio', { name: T['salon.pay_cash'], exact: true })).first().click();
  await stylist.shot('s03-finish');
  await s.getByRole('button', { name: new RegExp(`^${T['salon.finish']}`) }).last().click();
  await stylist.page.getByText(T['salon.finished_ok']).first().waitFor();
  await stylist.page.waitForTimeout(800);
  check('the stylist finishes the visit', true);

  // 7. the customer sees what was done and confirms it, once
  await customer.page.goto(`${BASE}/b/${salonId}/${code}`);
  await customer.page.getByTestId('pass-work').waitFor();
  check('the customer page shows the work', (await customer.page.getByTestId('pass-work').innerText()).includes('Gel nails'));
  await customer.page.getByRole('button', { name: /^5/ }).or(customer.page.getByRole('radio', { name: /^5/ })).first().click();
  await customer.btn(T['salon.p_yes']).click();
  await customer.page.getByText(T['salon.p_yes']).waitFor({ state: 'detached' });
  await customer.page.reload();
  await customer.page.getByTestId('pass-work').waitFor();
  await customer.page.waitForTimeout(500);
  check('the answer is saved and cannot be given twice', !(await customer.btn(T['salon.p_yes']).count()));
  await customer.shot('s04-customer-page');

  // 8. everything is linked: visit, salary, stock
  await owner.page.goto(`${BASE}/booking/${code}`);
  await owner.page.getByText(T['salon.l_yes']).first().waitFor();
  await owner.shot('s05-visit-confirmed');
  const visit = await owner.page.locator('main').innerText();
  check('the visit shows what was done, the money and the stock', visit.includes('Gel nails') && visit.includes('OMR 12') && /Classic red 1\.5 ml/.test(visit));
  await owner.page.goto(`${BASE}/salaries`);
  const row = owner.page.getByTestId('salaries').locator('li, button').filter({ hasText: me }).first();
  await row.waitFor();
  check('the visit counts for the salary page', true, (await row.innerText()).replace(/\n/g, ' · '));
  await owner.shot('s06-salaries');
  await owner.page.goto(`${BASE}/time`);
  await owner.page.getByTestId('board').getByText(me).waitFor();
  check('the owner sees who is in the salon', (await owner.page.getByTestId('board').innerText()).includes(me));
  await owner.shot('s07-time');

  // 9. the sample day goes away again, the real visit stays
  await owner.page.goto(`${BASE}/owner/settings`);
  await owner.btn(T['dash.deleteDemo']).click();
  await owner.page.getByText(T['dash.demoDeleted'].split('{n}')[0].trim() || T['dash.demoDeleted'].split('{n}')[1].trim()).waitFor({ timeout: 40000 });
  await owner.page.goto(`${BASE}/today`);
  await owner.page.getByTestId('visits').locator('li').first().waitFor();
  const left = await owner.page.getByTestId('visits').innerText();
  check('deleting the sample keeps the real visit', left.includes('Muna') && !left.includes('Aisha'), left.replace(/\n/g, ' ').slice(0, 80));
  await owner.shot('s08-today-after');

  check('no errors on any phone', errors.length === 0, errors.slice(0, 6).join(' | '));
  await browser.close();
  process.exit(results.every((r) => r.ok) ? 0 : 1);
})().catch(async (e) => {
  console.error('[salon] STOPPED', e.message.split('\n').slice(0, 8).join('\n'));
  errors.slice(0, 10).forEach((x) => console.error('  ', x));
  for (const [name, page] of Object.entries(phones)) await page.screenshot({ path: path.join(OUT, `stopped-${name}.png`) }).catch(() => {});
  process.exit(1);
});
