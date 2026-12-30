# Care & Us

One salon system with three services: **Hair** (from KHUSLA), **Nails** (from Nail Mirror) and
**Beard** (from LIHYA). One login, one salon, one team, one client list, one dashboard.
The whole day of the salon is linked: inbox → booking → barcode → visit → stock → money → working time → salary.
Arabic first (RTL) + English. All AI runs on the device; photos never go to Firebase.
Visitors see the salon's **website** on `/`; the team taps **Staff sign in** at the bottom and works in the app.

Stack: React 18 + Vite + Tailwind CSS + Firebase (Firestore, Auth, Hosting, App Check) +
MediaPipe Tasks Vision + WebGL2 + Three.js (beard 3D, loaded only in Beard) + jsPDF + html2canvas.
Free tiers only. Firebase project: **careandus-19cf3**.

Read `BUILD_NOTES.md` for every decision and the build status. The original KHUSLA notes are in
`docs/hair-BUILD_NOTES.md`; Nail Mirror and LIHYA keep theirs on their own branches / folders.

**Live demo (no account, nothing saved):** https://alzy1996.github.io/10-digitals/careandus/

## How the one system works

- **One salon, three services.** The owner turns Hair, Nails and Beard on in Create salon or
  Settings → Services. Each staff member works in the services she is given (More → Staff).
- **Today** (`/today`) is the first page after sign-in: who comes, who is here, what is low, what waits for the owner.
- **One code runs through everything.** A booking gets a code of 8 characters. The same code is the website request, the
  booking, the customer's page with the barcode (`/b/<salon>/<code>`) and the extra-time record:
  1. **Booked** on the website, from the inbox or by the team → the customer gets the link with the barcode.
  2. **Arrival:** the team scans the barcode (**Scan**, camera or typed code) → the arrival time is saved by the server clock.
  3. **Finish visit:** what was done, which products were used, what was sold, how it was paid → the stock goes down, the
     day's money and the salary of this person go up, the customer's history gets a line.
  4. **The customer's page** then shows arrival, start, end and the work, and asks: is this right? The answer can be given
     once and nobody in the salon can change it.
- **Working time** (`/time`): clock in and out only at the salon. The server compares the position of the phone with the
  place in Settings. The owner can correct a day; who and when stays visible.
- **Extra time** counts only when a visit outside working hours proves it: the customer confirmed the work on their page,
  or the owner approves it by hand with a reason. **Salaries** (`/salaries`, owner only): salary, commission, extra time,
  corrections; PDF and CSV for each month.
- **Stock** (`/stock`): amounts, use per visit, how many visits are left counting the bookings to come, CSV import.
  **Shop** (`/shop`): products for sale with orders.
- **Inbox** (`/inbox`): WhatsApp, Instagram, Facebook and the website in one list; a booking is made inside the chat.
- **Offers** (`/offers`): one text and picture → the website, WhatsApp customers who said yes, Instagram and Facebook.
- **Meta:** messages arrive by themselves only with the small server in `meta-worker/`:
  **every click is in [`meta-worker/README.md`](meta-worker/README.md)**. Without it, WhatsApp opens on the phone with the
  text ready and offers go out one by one or through the share window.
- **Privacy:** `/privacy.html` (Arabic and English) is the page Meta asks for. **Settings → Delete the data of a customer**
  removes card, messages, requests, agreements and open bookings; finished visits stay for the accounts without name and number.
- **Chair:** Home → New client → pick the service (one tap; skipped when she does only one) →
  that service's flow → Agreement / Cut Card with two approvals → Done.
  "Add another service for her" keeps the same client and visit: hair + nails end on **one visit card**
  (`/visit/<id>`, PDF + WhatsApp). The visit is counted once.
- **Owner screens:** one dashboard and one report for every service, with a filter
  (All / Hair / Nails / Beard). Each service adds its own screens: hair catalog and Swatch Scan,
  nail polishes / nail looks / booking requests, beard styles / guard chart.
- **Try at home:** the salon link offers each service; customers send a booking request or bring a
  Look Code. Never a photo.
- **Live mirrors:** nails (polish on the real nail, in the camera picture or a photo) and hair
  (37 colours and 12 hairstyles). In the salon and at home, always on the phone itself.
- **Website:** booking calendar, services, looks. A booking lands in **More → Requests**, together with the
  requests of Try at home, and opens WhatsApp with the message ready. Arabic is the first language;
  `?lang=en` or `?lang=ar` at the end of a link chooses it (one link per language for Instagram).
- **Prices** come only from More → Products; a product can be tagged Hair, Nails or Beard
  (CSV column `section`, optional).

---

## Run it on your computer (no Firebase account needed)

You need Node.js 20+ and Java 21 (for the Firebase emulators).

1. Open a terminal in the `careandus` folder.
2. `npm install`
3. Terminal 1: `npm run emulators` (Auth + Firestore emulators, project `demo-careandus`; UI at http://localhost:4000)
4. Terminal 2: `npm run dev` → open http://localhost:5173
5. Tap **Staff sign in** → type any email → **Send sign-in link**. The emulator prints the link in
   Terminal 1. Open it in the same browser.
6. **Create your salon** → you land on **Today**. **More → Settings → Load a sample day** fills every page; **Delete demo data** removes it again.

With an empty `.env.local` the app always uses the emulators.

## Tests

| Command | What it checks |
| --- | --- |
| `npm run lint` | ESLint, 0 warnings allowed |
| `npm test` | Unit tests: color science, lift rules, recommendation, Muscat day, CSV, i18n, the three services' data rules, nail tracking (outline, tip, search), hair (strands, zones, live mirror, hairstyle fit and light), website calendar and booking |
| `npm run test:rules` | Firestore rules on the emulator: one allow and one deny per rule, all three services; the salon day (stock, visits, working time, pay, offers, inbox); the message server against the same rules |
| `npm run test:e2e:salon` | Three phones at once (owner, stylist, customer) in a real browser: invite, clock in at and away from the salon, website booking, barcode, scan, finish, the customer's answer, salary. Needs `npm run emulators` and `VITE_USE_EMULATORS=true npm run dev` |
| `npm run test:e2e` | The chair: consultation, looks, agreement, reports (see the top of `scripts/e2e.cjs`) |
| `npm test` in `meta-worker/` and `worker/` | The two small Cloudflare servers |
| `npm run build && npm run check:size` | Production build; one size limit per part (app 2 MB, website pictures and video 2.5 MB, hairstyles 1.2 MB, own nail and hair networks 0.8 MB); offline rules present; no tracked secrets |

---

## Deploy — every click

### 0 · GitHub Pages demo (no Firebase)

`npm run build:pages` builds the demo (base `/10-digitals/careandus/`, Firestore in memory, one-tap demo
sign-in, banner on every screen). Every merge to `main` that touches `careandus/` republishes it
(`.github/workflows/careandus-pages.yml`, only the `careandus/` folder of `gh-pages`).

### A1 · Firebase project careandus-19cf3 (browser clicks, once)

1. https://console.firebase.google.com → open **careandus-19cf3**.
2. Left menu **Build → Authentication** → **Get started** → tab **Sign-in method**:
   - **Email/Password** → turn on **Email/Password** AND **Email link (passwordless sign-in)** → **Save**.
   - **Add new provider → Google** → turn on → choose your support email → **Save**.
   - **Add new provider → Anonymous** → turn on → **Save**.
3. Left menu **Build → Firestore Database** → **Create database** → location **me-central1 (Doha)**
   (it cannot change later) → **Start in production mode** → **Create**.
4. Left menu **Build → Hosting** → **Get started** → **Next** → **Next** → **Continue to console**.
5. App Check: left menu **Build → App Check** → **Apps** → your web app → **reCAPTCHA v3** → the link
   opens https://www.google.com/recaptcha/admin/create → label `careandus`, type **Score based (v3)**,
   domains `careandus-19cf3.web.app` and `careandus-19cf3.firebaseapp.com` → **Submit** → keep the
   **site key**, paste the **secret key** into the Firebase dialog → **Save**. Do **not** press Enforce yet.
6. Not used (leave off): Storage, Analytics. Photos never go to Firebase, so there is no Storage.

### A2 · Deploy from GitHub (no terminal)

1. Deploy key:
   - Firebase console → **⚙ → Project settings** → tab **Service accounts** → **Manage service account permissions**.
   - **+ Create service account** → name `github-deploy` → **Create and continue**.
   - **Select a role** → `Firebase Hosting Admin` → **+ Add another role** → `Firebase Rules Admin` →
     **+ Add another role** → `Cloud Datastore Index Admin` → **+ Add another role** → `Service Usage Consumer`
     → **Continue** → **Done**.
   - Click `github-deploy@careandus-19cf3...` → tab **Keys** → **Add key → Create new key** → **JSON** → **Create**.
2. https://github.com/alzy1996/10-digitals → **Settings** → **Secrets and variables → Actions** →
   **New repository secret**, one per row (name exactly as written → paste → **Add secret**):

   | Name | Value |
   | --- | --- |
   | `FIREBASE_SERVICE_ACCOUNT_CAREANDUS` | the whole downloaded `.json` file |
   | `VITE_FB_API_KEY` | `apiKey` from your Firebase config |
   | `VITE_FB_AUTH_DOMAIN` | `careandus-19cf3.firebaseapp.com` |
   | `VITE_FB_PROJECT_ID` | `careandus-19cf3` |
   | `VITE_FB_APP_ID` | `appId` from your Firebase config |
   | `VITE_RECAPTCHA_SITE_KEY` | the reCAPTCHA **site** key from A1 step 5 |

   Then delete the `.json` file from Downloads and empty the bin. `storageBucket`, `messagingSenderId`
   and `measurementId` are not needed.
3. Merge the Care & Us pull request → tab **Actions** → **Care & Us deploy** → green tick →
   open https://careandus-19cf3.web.app
   - Red cross: click it, the red step names the exact problem → fix the secret → **Re-run all jobs**.
   - "403 / permission denied": Google Cloud → **IAM** → pencil on `github-deploy@...` →
     **+ Add another role** → `Firebase Admin` → **Save** → re-run.
4. Create your salon (once, after the first deploy): open https://careandus-19cf3.web.app → scroll to the
   bottom → **Staff sign in** → sign in → **Create your salon** → fill in the WhatsApp number → create it.
   - That is all: the website finds the salon by itself. **Book now** gives the customer the barcode, opens WhatsApp
     with your number, and the booking appears under **Today** and **More → Requests**.
   - Then once: **More → Settings → Place and hours → Set this place as the salon** (standing in the middle of the salon, for clocking in) and
     **More → Staff → Invite** (name, e-mail, services) for each person. Each person opens the link on their own phone.
   - Only with **more than one** salon in this Firebase project the website has to be told which one it belongs to.
     **More → Settings → Try at home**: the link there ends with `/t/` and the salon id, copy only the id →
     https://github.com/alzy1996/10-digitals → **Settings → Secrets and variables → Actions** → tab **Variables** →
     **New repository variable** → name `VITE_SITE_SALON` → value: the id → **Add variable** → tab
     **Actions → Care & Us deploy → Run workflow → Run workflow**.
5. After one week of normal use: **App Check → APIs → Cloud Firestore → Enforce**.

### A4 · WhatsApp, Instagram and Facebook

[`meta-worker/README.md`](meta-worker/README.md): cost, every click, and what to do when something is wrong.

### A3 · Or from your computer

1. In `careandus/` copy `.env.example` to `.env.local` and fill the four `VITE_FB_*` values and
   `VITE_RECAPTCHA_SITE_KEY` (never commit `.env.local`; it is git-ignored).
2. `npm i -g firebase-tools` → `firebase login` → `npm run build` →
   `firebase deploy --project careandus-19cf3 --only hosting,firestore:rules,firestore:indexes`

---

## File tree

```
careandus/
├─ firestore.rules (one ruleset, 3 services) · firestore.indexes.json · firebase.json · .env.example
├─ README.md · BUILD_NOTES.md · docs/ (original KHUSLA notes)
├─ index.html (website and app) · privacy.html (privacy, data deletion, terms)
├─ scripts/  check-size.js · e2e.cjs · e2e-salon.cjs · i18n-source.mjs · i18n/ (texts per part) · build-i18n.mjs
├─ public/   site/ (website pictures and video) · hair/ (hairstyles: light and shape) · models/ (nail and hair network)
├─ tests/    unit/ · rules/ (firestore, salon, sample, meta)
├─ worker/   Cloudflare Worker (optional AI preview)
├─ meta-worker/  Cloudflare Worker: WhatsApp, Instagram, Facebook (webhook, answers, offers, posts)
└─ src/
   ├─ config/app.js          name "Care & Us", the three services, feature flags
   ├─ lib/                   firebase.js (live / emulator / demo), time.js (Muscat), i18n, url
   ├─ salon/                 the arithmetic of the day: slots, hours, extra time, pay, stock (no database, all tested)
   ├─ services/              shared: salons, staff, invites, clients, consents, audit, stats,
   │  │                      products, lookCodes, requests, consultations (section-aware)
   │  ├─ salon/              bookings · stock · orders · attendance · pay · offers · chats · meta · sample · forget
   │  └─ sections/           nails.js · beard.js
   ├─ ai/
   │  ├─ shared/cdn.js       pinned model and runtime CDNs for all three services
   │  ├─ hair/index.js       KHUSLA; live/ (mirror) · style/ (hairstyle fit, hair-free photo) · render/
   │  ├─ nails/index.js      Nail Mirror; tracking/ (network, search, outline) · render/ (polish)
   │  └─ beard/index.js      LIHYA
   ├─ site/                  the website: Hero, Booking, About, Plane, Looks (slider), motion.js, site.css
   ├─ data/                  hair JSON · nails/ · beard/
   ├─ components/ · hooks/ · screens/ (salon/: Today, Inbox, Calendar, Scan, Visit, Stock, Shop, Offers, Time, Salaries) · reports/
```
