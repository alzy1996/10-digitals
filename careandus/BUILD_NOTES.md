# Care & Us — build notes

Hair (KHUSLA) + Nails (Nail Mirror) + Beard (LIHYA) in one salon system on Firebase project
`careandus-19cf3`. Built in phases; each phase waits for Sam's APPROVED.

## Status

| Phase | What | State |
| --- | --- | --- |
| 1 | Architecture, data model, file structure | Approved |
| 2 | Firebase setup + shared data layer + rules + the three AI cores copied in | Done |
| 3 | Service picker, Nails screens (Nail Mirror), Beard screens (LIHYA) on the shared client and team | Done |
| 4 | Visit card (all services of one visit, PDF, WhatsApp), dashboard and reports per service | Done |
| 5 | Branding, RTL / phone checks, GitHub Pages demo | Done (real devices: Sam, see below) |
| Version 2 | New nail and hair engines, hairstyles to put on, website | Built and checked here; real phones: Sam, see below |
| Version 3 | The whole day of the salon: inbox, calendar, barcode, stock, shop, offers, working time, salaries; message server for Meta | Built and checked here; real phones and the real Meta: see below |

Sam approved all phases at once ("Approved all phases"), so 3–5 were built without stopping.

## Decisions (Phase 2)

| # | Decision | Why |
| --- | --- | --- |
| 1 | KHUSLA is the base of the shared core (auth, salon, team, clients, consents, audit, stats, owner screens) | Most complete core, already tested (118 rules tests, emulator E2E) |
| 2 | One `salons/{id}` tree. `salon.sections = {hair, nails, beard}` (at least one on); staff and invites carry `sections: [...]` | A barbershop turns on Beard only; a women's salon Hair + Nails |
| 3 | Consultations carry `section` (never changes) and optional `visitId` (hair + nails of one visit, one Agreement Card) | One client list, one card per visit |
| 4 | `params` is validated per section: hair look / nail design / beard design. Only the matching validator runs | Firestore stops at 1,000 rule expressions per write; KHUSLA hair already uses ~900 |
| 5 | Hair catalog renamed `hair_cuts`, `hair_shades`, ... ; new `beard_styles`, `nails_polishes`, `nails_looks` | One project holds every service's catalog without name clashes (Nail Mirror and KHUSLA both used `salons/…/looks`) |
| 6 | Booking requests (`requests/`) work for every service and store the look only. Nail Mirror stored a hand-photo thumbnail (`thumb`, up to 200 KB) there: removed, and the rules deny it | PRD rule: photos never go to Firebase |
| 7 | Nail designs store polish id + colour + finish + shape + art. Brand names and polish names are dropped from the stored design | Prices and brands come only from the salon's own list |
| 8 | Nail finish / shape / type keys are exactly Nail Mirror's taxonomy (16 finishes, 8 shapes, 7 types); a unit test pins it | Single source of truth |
| 9 | Beard design and Cut Card rules copied from LIHYA (zones 0–300 mm, short scalars only) | Same limits as the tested LIHYA rules |
| 10 | Runtimes load from pinned CDNs (`src/ai/shared/cdn.js`): ONNX Runtime for nails, transformers.js 4.3.1 for the beard age model (OFF). Three.js is an npm dependency, loaded only in Beard | Keeps the app shell under 2 MB and off Firebase Hosting transfer |
| 11 | Nail Mirror's MobileSAM model (18 MB) was in `public/models` (served by Hosting). Not copied, and since version 2 not used at all (see 27) | 18 MB per first use would eat the Hosting free transfer |
| 12 | Arabic app name "كير آند أس" (transliteration). One line in `src/config/app.js` | Sam picked "Care & Us"; change the Arabic there if wanted |
| 13 | Firebase web config only in GitHub Secrets / `.env.local`, never in a file | Sam's rule. It is a public identifier protected by App Check + rules, but still kept out of the repo |
| 14 | Emulator project id `demo-careandus` | Local runs never touch the real project |
| 15 | Roles stay owner / manager / stylist for every service (a barber or nail tech is a "stylist" with `sections: ['beard']` / `['nails']`) | One team model; the UI labels the role per service in Phase 3 |

## Decisions (Phases 3–5)

| # | Decision | Why |
| --- | --- | --- |
| 16 | Each service lives in `src/screens/<service>/` and plugs in through `routes.jsx` (`routes`, `ENTRY`, `HOME_ENTRY`, `OWNER_TABS`) and `scripts/i18n/<service>.mjs`; a duplicate translation key stops the build | The three apps were ported in parallel without touching each other |
| 17 | Home asks "Which service?" only when the person works in more than one | One tap less for a nail technician or a barber |
| 18 | Visit card at `/visit/<visitId>` lists every service of the visit with its own approvals; prices only from the salon list (hair price items; nails / beard use the salon products tagged with their service) | One card for hair + nails, no invented prices |
| 19 | A client visit is counted once: by the first service finished in the visit | Hair + nails must not count two visits |
| 20 | Look Codes carry their service; the stylist's code entry opens that service's flow | One code screen for all services |
| 21 | Products carry an optional `section` (form + CSV column) | Nails and Beard Agreements show their own services' prices |
| 22 | Beard guard chart and beard growth (mm/day) live in salon settings (`guardChart` ≤ 40 guards, `beardGrowthMmPerDay` 0.1–1) | From LIHYA; owner-only write, rules-tested |
| 23 | The Nails studio keeps Nail Mirror's dark full-screen camera look; Hair and Beard use the light Care & Us look | Nail colours read truer on dark; the studio is a camera screen |
| 24 | Beard texts address the customer in the masculine, Hair and Nails in the feminine (as in the original apps); Try at home for several services uses a neutral line | Who the customer is in each service |
| 25 | (Replaced by 27.) MobileSAM nail fine-fit was off unless `VITE_SAM_BASE` pointed at a copy of the model | The 18 MB model must not be served from free Hosting |
| 26 | The app name in the browser, manifest and texts is "Care & Us" / "كير آند أس" | Sam's name for the system |

## Decisions (version 2: nails, hair, website)

Asked for by Sam: polish that sits on the real nail and follows the hand, colours that look real, hairstyles that can
be put on, free engines only, and a website that looks like his reference picture and the two reference videos.

| # | Decision | Why |
| --- | --- | --- |
| 27 | Nails: our own small network (`public/models/nailnet-v3.tflite`, 351 KB, 0.14 M parameters) finds the outline of every nail | The old engine guessed an oval from the hand points. The ready-made YOLO nail models are AGPL-3.0 (the whole app would have to be opened), Snap Camera Kit needs a Snap account and token |
| 28 | The picture that is searched is the picture that is shown. Nothing smooths the position over time | That was the lag: the polish of an older frame on a newer one |
| 29 | Photo mode looks at every nail at least four more times, moves the outline onto the real colour edge and draws it as one smooth curve | A photo has time; the edge is what people judge |
| 30 | Something found without a hand must be very sure and must fit the size of the other nails | Lamps, sleeves and the light between two fingers are not nails |
| 31 | Hair colour is calculated in CIELAB with a curve measured on real dyed hair; the light of the photo (white of the eyes, cheeks) is applied to it | The old way painted one flat colour over the hair |
| 32 | Hairstyles are pictures that hold only light and shape. They lie on an average head and follow the 78 points of the face; hair below the jaw hangs and swings | One picture works in every shade, on every head, live and in photos |
| 33 | The people on the hairstyle pictures do not exist. The pictures were made on our own computer with RealVisXL V5.0 Lightning (licence CreativeML Open RAIL++-M: commercial use allowed, its use restrictions apply) | No model release, no photo rights |
| 34 | For a style shorter than the own hair, what lies behind the hair is filled in on the device (MI-GAN) and then coloured only from the real wall, skin and clothes | A drawing may decide a shape, never a colour |
| 35 | Hair over an eye: no style is put on, the app asks for another photo. Very long hair with a short style: a hint | What is not in the photo is not invented |
| 36 | Website on `/` for visitors, the staff app for people who are signed in. Its bookings land in the same `requests/` as Try at home and on one page, Owner -> Requests | Hair and beard requests were stored, but no screen showed them |
| 37 | A booking without a chosen design stores empty `params` | The strict design check refused every plain nail booking; only WhatsApp opened |
| 38 | Arabic stays the first language. `?lang=en` or `?lang=ar` at the end of a link chooses it | One link per language for Instagram |
| 39 | `check:size` has one budget per part: app 2 MB, website media 2.5 MB, hairstyles 1.2 MB, own nail and hair networks 0.8 MB | Only the app loads for everyone. The free Hosting plan sends 360 MB a day: about 100 to 200 new website visitors a day |
| 40 | The nail network also answers which way the tip is (two more values per pixel, learned from hands whose finger bones are known) | A French tip, a long shape and the light must sit on the right end, also in close-ups where no whole hand can be found. Guessing it from the skin colour was often wrong |
| 41 | Close-ups: the photo is searched at three sizes, then once more turned the way the nails point, and a little over its edge. Nails that touch are cut apart at the weakest line; a hand has at most five | Most missed nails had been seen by the network, but our code merged or dropped them |
| 42 | The new polish keeps the real light: reflections of the photo shine through, a white tip or a pale moon does not | Otherwise the old French tip shows as a milky smear |
| 43 | The models loaded from other servers are kept on the phone by rules written out in full; `check:size` fails when a server has no rule | In version 1 the rules lost their values in the built service worker, so nothing was kept for offline use |
| 44 | Live: the nail network searches the picture by itself, a few tiles per frame, always where it has not looked for longest | In about half of all close-ups the hand detector finds no hand at all, and people hold their nails close to the camera |
| 45 | Live: a nail is recognised by its place, not by the name of its finger | The hand detector mixes up fingers on curled or crossed hands; the polish then jumped or went out |
| 46 | The hand is used as a ruler (MediaPipe gives it in centimetres): a find that is not 0.4 to 2.7 cm big is no nail. | The laptop seen between thumb and finger was painted as one giant nail |
| 47 | The hand detector gets the picture with a grey border every second time while it finds no hand | A hand that fills the picture is found more often that way (22 instead of 16 of 52 close-ups) |
| 48 | The outline follows a white tip to its end, and a nail whose tip was missed is turned back by its two sides | The network is unsure where a white tip lies on pale skin; the old tip looked out under the new polish |
| 49 | One bad frame is skipped; it can never stop the mirror | A single error inside the loop froze the picture |
| 50 | Live: something found away from every fingertip counts only after a second look, and never on a face (MediaPipe face detector, 230 KB, started only then) | Eyes, lips and earrings were painted for a moment |
| 51 | Polish keeps its colour in the light: glow in the same hue, shadows of metal polish go to brown, one material from the base to the tip. The chosen length starts from an ordinary nail | Red turned pink in the light, gold turned green, an extension looked glued on |
| 52 | Hair: ears, eyebrows, lashes, the parting, the skin between short hair and the wall between curls are not dyed; single strands in front of the wall are | These spots give a filter away first |
| 53 | Highlights, balayage and the other techniques follow the real strands of the photo; curls use their own curls. Roots start at the outline of the face | Painted stripes and soft clouds looked like a filter |
| 54 | Hair cropped short gets the new colour only on its light tips, with a note that the hair is too short for the technique | There is no strand to paint yet |
| 55 | Split dye, shadow root and colour melt without a second shade keep the client's own colour in that part | A guessed second colour is a colour nobody chose |
| 56 | Hard light from one side stays visible in the new colour, and a hairstyle that is put on is lit from the same side as the face (measured on 13 portraits) | New hair was brighter on the shaded side of the face |
| 57 | The suggestions show the client wearing each cut, at most two of one kind of cut | A dashed line says little; four of six suggestions were the same pixie |
| 58 | The network that draws the wall behind removed hair runs in its own worker | The screen stood still while it worked |
| 59 | Private Mode: the blurred background is made without the person | Hair and clothes glowed into the wall around them |
| 60 | Live hair mirror: our own small network (`public/models/hairnet-v1.tflite`, 336 KB, 0.15 M parameters) looks at the hair on every frame, in a crop that follows the hair. A bigger Google model was its teacher | The big model (16 MB) must run on the processor of an iPhone and was too slow there; the small old one lost dark hair and painted eyelids |
| 61 | Live: strands and zones are calculated on the graphics chip from every frame, on a pattern that is fixed to the head | Highlights swam over the hair |
| 62 | The hair length counts from the parting, and the scale from the eyes is corrected by 9 % (`analysis/length.js`, `analysis/scale.js`). The stylist can still set it with − and + | It said 13 cm for shoulder-length hair: strands were counted from the temples, and MediaPipe's ring around the iris is a little too big (12 portraits gave 57 mm between the pupils, people have about 62) |
| 63 | Single strands mirror more light the darker the dye is, with a soft upper limit | Dark shades looked matt. The surface of a hair mirrors the lamp whatever its pigment is |
| 64 | A suggested cut that is longer than the hair says "Needs longer hair" | The picture shows a style she can not get today |
| 65 | Our two small networks (nails, live hair) run on the processor on every device (`tracking/nailNet.js`, `live/hairNet.js`) | MediaPipe 1.1 cannot build them for the graphics chip: every phone lost time on an attempt that always failed. Google's own networks do run there and give the same answer |
| 66 | Live hair mirror: only hair that hangs together with the head is coloured (`ownHairOnly` in `live/view.js`) | A plant and other people beside the client got the colour |
| 67 | Live hair mirror: when no hair hangs beside the face, nothing below the mouth is coloured (`beardStays` in `analysis/profile.js`) | The lower part of a full beard was dyed together with the hair |
| 68 | Live hair mirror: the answer of the small network is stretched (`clear` in `live/hairNet.js`), the ends of the eyebrows and the skin between the strands of a dark fringe stay undyed (`faceZones`, `bare` in `render/paint.js`), the strand behind the far cheek is followed on its own (`live/farStrand.js`) | The colour lay on the hair like a veil, a pale band stood at the fringe, the hair on the far side kept its old colour |
| 69 | Live nails: the search looks at places with skin first, and in every frame while no hand is found | A nail that comes into the picture gets its polish sooner |
| 70 | Live nails: something found away from every fingertip is followed, but painted only when the network has seen a clear way to its tip in two looks. On the lowest finger bones, the wrist and the forearm it has to be almost certain, and with two hands found nothing far from them counts | Lamps, watch faces, stones and buttons are as smooth and round as a nail, but they have no tip |
| 71 | How far hair hangs down is measured along the head (`tipsBelow` in `render/zones.js`); peekaboo goes smoothly from "the lower third" to "everything below the jaw" | On a tilted head or a bob the hidden colour sat on the wrong side |
| 72 | Dark hair cropped short: every pixel is split into its share of hair and its share of skin, only the hair takes the dye | The scalp shone in the new colour |
| 73 | Suggestions: what can be done today comes first, then the own hair in a new colour, then at most three looks that need longer hair. A cut that keeps the length shows the own hair | A client with short hair got mostly long cuts |
| 74 | A toner is a thin coat over the own colour, also when its shade is much darker. Light hair dyed dark keeps the shine of its strands. Root touch-up on cropped hair covers all of it | White hair in black looked like a painted cap, a dark toner like one flat grey |
| 75 | The website belongs to the only salon of the project; `VITE_SITE_SALON` is needed only when there are several (`site/salon.js`) | A setting that is forgotten would have cost bookings without anybody noticing |
| 76 | "Book now" asks for the salon again when the first answer is missing, stores the booking and opens WhatsApp (`openChat` in `site/booking.js`). The page waits for the number itself, up to 12 seconds, with "Opening WhatsApp" on the button | With a weak signal WhatsApp opened without a number and nothing was saved. A window opened first would put the page in the background, where phones slow it down or stop it |
| 77 | The `lang` inside Firebase's own sign-in links is ignored, and the login page goes on only when the app knows who signed in | A new owner landed on the website in English instead of the start screen in Arabic |
| 78 | Live mirror with a new hairstyle: the strip around the own hair is cleared together with it (`strip` in `render/wear.js`) | Strands lit from behind stayed as a thin bright line around the head |
| 79 | Live nails: a nail counts as followed when it was seen in the last two pictures, not only in the last 200 ms. Missed in one picture, it is looked for in the next and goes on at once. From 200 ms per picture on the hand detector works on every one | On a phone that manages five pictures per second or fewer every nail was new in every picture, and new nails are not painted yet: the mirror showed no polish at all |
| 80 | The swing of a hairstyle is worked out for the real time between two pictures, in steps of 50 ms | On a slow phone the tips followed the head in slow motion |
| 81 | Live nails, when 70 ms or more lie between two pictures: the end of every finger is cut out of the last picture and looked for in the new one, on copies of 160 px (`tracking/motion.js`). The fingers of a hand move together, so they help each other | On a slow phone the hand is somewhere else in the next picture, and the search for a lost nail took several pictures |
| 82 | The nail network learned what is not a nail: 7,350 photos without hands were added to the training. It is the mean of two rounds of training. A changed network gets a new file name | Lights, windows, knobs and beads were painted, above all in photos. A phone keeps a network by its name and would go on with the old one |
| 83 | Every limit of the nail search (`SURE_…` in `tracking/NailFinder.js`) was measured again for the new network, on 894 places of 199 ordinary photos that were sorted by eye into nail, no nail and unclear | A limit belongs to one network. With the old limits the new one would have missed nails it knows |
| 84 | Photo mode goes from the sure to the unsure: fingers of the found hands; other views of the photo for the hand detector (`tracking/handViews.js`); the whole picture, once more with turned tiles; finer only while nothing is known; then around every clear nail and wherever there is skin like beside it | One nail leads to the next: size, direction and skin are known then. A thumb that lies on its side was hardly ever found |
| 85 | Photo mode: clear nails overrule the hand detector. A hand that is far too small for them tells no sizes any more, seven clear nails are two hands, and an unsure find on no finger counts only beside a clear nail of about its size | Half hidden hands were measured wrongly, and the right nails were thrown away |
| 86 | Photo mode: where rings, watches and bracelets are worn, a find on no fingertip must show a clear way to its tip, unless it is surer than any stone was. A refused stone is remembered | The second search found the same stone again |
| 87 | Photo mode: the closer look moves its tile until the whole nail lies in the middle. A find whose middle lies on a known nail is that nail | Some nails were painted by half, or had a second small nail on top |
| 88 | Live nails: a find on no fingertip that is less sure than 0.9 is followed for 150 ms before it is painted | The stone of a ring looks like a nail for one or two pictures |
| 89 | Website: the hero picture rests as soon as it is scrolled away and blurred (`Hero.jsx`), and with reduced motion a mouse move starts no endless loop (`motion.js`) | It was drawn 60 times a second above the booking form. On a computer without a graphics chip the form had 6 pictures per second, and the salon's number came up to 15 seconds late: WhatsApp opened without it |
| 90 | One look everywhere: the colours, letters, word mark, black buttons and blush front pages of the website are now the app's own (`styles/tokens.css`, `styles/brand.css`, `components/Logo.jsx`, `components/Front.jsx`). Readex Pro and League Spartan replace IBM Plex Sans Arabic, Fraunces and Amiri | Behind the website the old purple design came back. The token names (`plum`, `clay`) stay, so no screen had to change its logic |
| 91 | Website menu: "How it works" goes to where its section starts in the page, and the menu marks the section on screen | The section is pinned while the next one slides over it, so from further down the browser thought it was already there and nothing moved. "Home" was always marked |
| 92 | Website slider: the hair cut-out leaves the frame down to its own tips | A fixed height cut it off in a straight line on wide screens |

## Decisions (version 3: the day of the salon)

| # | Decision | Why |
| --- | --- | --- |
| 93 | One code of 8 characters is the id of the website request, the booking, the customer's page and the extra-time record | Nothing has to be matched by name or number later. No code = no link between two tables that could break |
| 94 | The barcode holds the address of the customer's page; the team's scanner reads the code out of it. The page opens only with the link and carries name, times, service, work and the customer's own total, never the phone number | The customer needs no account. A lost link shows little |
| 95 | Arrival, start, end, clock-in, clock-out and the customer's answer are times of the server | A phone with a wrong clock can not change them. The rules refuse any other time |
| 96 | Clock-in compares the position of the phone with the salon's place inside the rules (`latlng.distance`) | The app alone could be bypassed. A phone can still fake its position: the app says so in Settings, and extra time needs a customer as well |
| 97 | Extra time counts from visits outside the working hours of this person, and only after the customer confirmed the work or the owner approved it by hand | "Work extra time must be proved with the customer" |
| 98 | The customer's answer can be written once, by whoever holds the link, and never changed by the team | Otherwise it proves nothing |
| 99 | A finished visit is closed: only the owner or a manager can correct the total and the payment; everything else stays | Stock and salary were counted from it |
| 100 | Time slots of 30 minutes are documents of their own (`slots/{person_day_time}`), written in one batch with the booking; the rules refuse a slot that exists | Two phones can not book the same person at the same time. Made without signal, the second one is refused when the phone is online again |
| 101 | Money is whole baisa, amounts of stock have at most 3 decimals | 0.1 + 0.2 problems can not happen |
| 102 | Salaries are in documents only the owner can read; managers and the team are refused by the rules, not only by the menu | The owner's wish |
| 103 | The sample day goes through the same rules as real work and is marked `demo`; one button removes it | It shows every page on the first day and can not mix with real numbers |
| 104 | Messages need a server because Meta calls an address and because the key may not be in the app: `meta-worker/` at Cloudflare, free plan. Without it WhatsApp opens on the phone with the text ready | Free by default, one step to automatic |
| 105 | One permanent key (system user) for WhatsApp, Facebook and Instagram | One thing to renew instead of three |
| 106 | Pictures and voice messages of customers are not stored, only a note that one arrived | Photos never go to Firebase |
| 107 | Offers by WhatsApp only to customers who said yes; `STOP` and `إيقاف` take them off the list; a person never gets the same offer twice | Meta blocks numbers that send unwanted offers |
| 108 | On Instagram and Facebook an offer is a post, not a message to all followers | Meta does not allow promotional messages to followers |
| 109 | `privacy.html` is a page of its own, without the app | Meta's check opens it without JavaScript |
| 110 | "Delete the data of a customer": card, messages, requests, agreements and open bookings go; finished visits and sales lose name and number | The privacy page promises it; the accounts of the month must still add up |

### Where the new parts come from

| Part | Source, licence |
| --- | --- |
| Nail network | Start weights LCNet 0.5 (timm), Apache-2.0. Training photos: 29 CC0 photos (vpapenko/nails-segmentation-dataset; photos that looked taken from the web were left out) and 8,216 CC BY 2.0 photos of Open Images (866 with hands, 7,350 without), credited one by one in `docs/nail-model-photo-credits.csv` |
| Live hair network | Start weights LCNet 0.5 (timm), Apache-2.0. Teacher: MediaPipe selfie multiclass (Google, Apache-2.0). Photos: 8,168 of Open Images (CC BY 2.0), credited one by one in `docs/hair-model-photo-credits.csv` |
| Average head | MediaPipe canonical face model, Apache-2.0 (78 of its points in `src/ai/hair/style/fit.js`) |
| Hair, face and hand models | MediaPipe, Apache-2.0 (as before; new: the face detector of the nail mirror) |
| Background behind the hair | MI-GAN, MIT (as before), now also for hairstyles |
| Website photos | Pexels licence (free for commercial use, no credit needed). Photo numbers: 19468309 (first screen), 19227482, 7389110, 19588500 (slider), 3557600 (round picture), 16689795, 19963482, 19375661 (three cards), 6612376, 5326675 (small round pictures). Nails, chrome and gold on them were made in Blender 5.3 |
| Reading barcodes | The browser's own `BarcodeDetector`; where it is missing (iPhone) jsQR 1.4.0, Apache-2.0, loaded only on the scan page |
| Drawing barcodes | qrcode-generator, MIT (as before) |
| Fonts | League Spartan, Readex Pro, Playpen Sans Arabic: SIL OFL 1.1 |

## Test results (Phase 2)

- `npm run lint`: 0 errors, 0 warnings.
- `npm test`: 76 unit tests (65 KHUSLA + 11 new: services list, nail design sanitizer, beard design and
  Cut Card, params routing, taxonomy match, nails and beard AI facades load).
- `npm run test:rules`: 137 rules tests (118 KHUSLA adapted to the new paths + 19 new: services on salon /
  staff / invites, nails and beard consultations, no photo in any design, section can not change,
  visitId, Look Codes per offered service, polishes, nail looks, beard styles, booking requests, per-service
  stats, product service tag). The maximal hair writes still pass under the 1,000-expression limit.
- `npm run build` passes; `npm run check:size`: 1.38 MB gzipped shell.

## Test results (Phases 3–5)

- `npm run lint` 0 warnings; `npm test` 207 unit tests (KHUSLA, Nails, LIHYA beard data / session / Cut
  Card / guards / look, visit card, CSV service column, sections); `npm run test:rules` 138 rules tests.
- `npm run build` and `npm run build:pages` pass; `npm run check:size` 1.90 MB of 2.00 MB (gzipped,
  every file in `dist/`; three.js only in the beard chunk).
- Browser, emulators: Nails chair (polish, photo, AI match, Agreement, approvals, Done), owner polishes /
  looks / requests, Try at home request + Look Code; Beard chair (capture with white card, analysis,
  styles, Studio, Cut Card, approvals, PDF, Done), beard catalog, Try at home Look Code + request.
  No photo written to Firestore in either.
- GitHub Pages demo copy (local, same 404 handoff): 17/17 — salon with three services, service picker,
  Nails studio, Beard capture, every owner screen, dashboard filter, Try at home with three services,
  deep link, no page errors.

## Test results (version 2)

- `npm run lint` 0 warnings; `npm test` 430 unit tests; `npm run test:rules` 138 rules tests; `npm run build`,
  `npm run build:pages` and `npm run check:size` pass (app 1.81 of 2.00 MB, website media 1.95 of 2.50 MB,
  hairstyles 0.80 of 1.20 MB, own networks 0.55 of 0.80 MB).
- `scripts/e2e.cjs` against the Auth and Firestore emulators: 23/23, from the e-mail link of a new owner over the
  whole hair consultation, agreement card, reports and Look Code to a booking on the website that arrives under Requests.
- Nails, photo: 92 labelled nails the network never saw: overlap with the hand-drawn outline 0.81 on average (a missed
  nail counts as 0), 0.90 for the middle one, 9 % missed, no wrong spot. The first published version 2 missed 5 % of
  them; the new one is better on ordinary photos (below).
- Nails, live, on moving photos (25 pictures per second): the nail is found in 95 % of the pictures (version 1 on the
  same eight photos: 9 %), wrong spots 1 of 2,733 (version 1: 168 of 520). On all 14 photos 95 % and 15 of 4,267; 11 of
  the 15 are a thumb seen from the side.
- Nails, live, with fewer pictures per second (six moving photos): found in 92 % of the pictures at 25 per second, 90 % at
  10, 94 % at 6, 92 % at 5, 84 % at 4 and 76 % at 2 (first published version 2: 93, 88, 83, 72, 66 and 37 %). One wrong
  spot of 3,825.
- Nails on 199 ordinary photos (hands that hold, work, wear rings; 659 places are nails), real nails / wrong spots:

  | | first published version 2 | now |
  | --- | --- | --- |
  | live, after 14 pictures at 25 per second | 426 / 26 | 432 / 6 |
  | live, after 8 pictures at 4 per second | 366 / 10 | 435 / 7 |
  | uploaded photo | 458 / 101 | 514 / 14 |

  Still painted by mistake: stones and bands of rings, some knobs, a lipstick, the soft side of a fingertip.
  An uploaded photo takes about twice as long as before (here 2.4 instead of 1.3 seconds for the middle one).
- Hair, live, on 19 portraits: 0.77 overlap with the exact mask of the photo mode. All twelve looks checked on two clips.
- The app without a network after the first visit: page, networks, face model and hairstyles come from the phone.

## Test results (version 3)

- Rules on the emulator: 189 of 189 (138 from before, 51 new). They include the attacks that matter: clock in from far away, a time in the past, an
  answer written by the salon, a second answer, a stylist opening salaries, two bookings in one slot, using more stock twice.
- Unit tests: 462 of 462. Message server: 17, and 16 more against the emulator with a stand-in for Meta.
- `scripts/e2e-salon.cjs`, three phones at once (owner, stylist, customer) with the real rules: 19 of 19, from the invite
  to the salary.
- `scripts/e2e.cjs` (the chair, looks, agreement, reports, try at home, website booking): 23 of 23.
- Scanning a barcode with a (fake) camera: 0.2 to 0.3 seconds.

## Not yet (honest)

- The message server has never talked to the real Meta: no account here. Formats follow Meta's documentation of version
  27.0; the first real message is the test (`meta-worker/README.md`, step 6).
- Clocking in and scanning were tested with a position and a camera made by the computer, not in a real salon.
- A phone can fake its position. That is why extra time also needs the customer.
- Real phones for all three services (camera, speed, PDF on iPhone): `docs/hair-BUILD_NOTES.md` §7
  applies to every service.
- The 4-photo beard capture was tested with a front pose only (fake camera); Live AR untested.
- The new nail and hair mirrors were tested with photos, stock clips and photos moved by the computer,
  never with a real phone in a real hand. Their speed on phones is not measured.
- Nails that are cut by the edge of the picture, seen from the side or bitten very short can be missed. Long nails with
  a wide white tip can keep a strip of it uncovered. A large ring stone can still get polish for a moment.
  A real nail that is longer than the chosen length can not be shortened in the preview.
- Hair: strands that lie over the face keep their own colour in places. Where long hair is taken away for
  a short style, the wall and the clothes behind it are drawn, not real. The length is an estimate from
  one photo: measure before cutting.
- The home "New client" button says عميلة (feminine) even in a beard-only salon.
