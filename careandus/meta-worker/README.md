# Meta: WhatsApp, Instagram and Facebook in the one inbox

A small server at Cloudflare (free plan). It receives the messages of customers, puts them into the inbox of the app,
sends the answers of the team, sends an offer to every customer who said yes, and posts it on Facebook and Instagram.
It is the only place that holds the keys of Meta. **Without it everything else works**: WhatsApp then opens on the phone
with the text ready, and offers go out through the share window.

**Do the salon first** (`../README.md`, A1 and A2). Everything below is done in the browser, once. Meta changes the names
of its buttons now and then; the order stays the same.

## What it costs

| | |
| --- | --- |
| Cloudflare server, Instagram and Facebook messages, posts | free |
| Answers on WhatsApp inside 24 hours | the first 1,000 a month per number are free, then Meta charges for each |
| Offers on WhatsApp to customers who did not write in the last 24 hours | **always paid**, per message; the price for Oman is in Meta's [rate card](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) |

## 1 · Before you start

1. The salon has a **Facebook Page**, and you are its admin.
2. The Instagram account is a **professional account** and linked to this Page: Instagram app → **Settings → Business
   tools and controls → Connect a Facebook Page**. (Not linked = no Instagram in the inbox.)
3. A **phone number for WhatsApp**. Take a **new SIM** for this. A number that is moved here leaves the WhatsApp Business
   app on the phone. Keep the number customers know in the app until everything works with the new one.

## 2 · The Meta app

1. https://developers.facebook.com/apps → **Create app** → name `Care and Us` → your e-mail → **Next**.
2. Choose these use cases → **Next**:
   - **Connect with customers through WhatsApp**
   - **Engage with customers on Messenger from Meta**
   - **Manage messaging & content on Instagram**
   - **Manage everything on your Page**
3. Choose your **business portfolio** (or create one) → **Next** → **Create app**.
4. **Use cases → Connect with customers through WhatsApp → Customize → API Setup** → **Add phone number** → name,
   number, code by SMS. Write down **Phone number ID** and **WhatsApp Business Account ID**.
5. **App settings → Basic**:
   - **App secret → Show** → keep it for step 5.
   - **Privacy Policy URL**: `https://careandus-19cf3.web.app/privacy.html#en`
   - **Terms of Service URL**: `https://careandus-19cf3.web.app/privacy.html#terms`
   - **User data deletion → Data deletion instructions URL**: `https://careandus-19cf3.web.app/privacy.html#delete`
   - App icon, category **Business and pages** → **Save changes**.

## 3 · One permanent key for all three

1. https://business.facebook.com/settings → **Users → System users → Add** → name `careandus` → role **Admin** → **Create**.
2. **Assign assets** → give full control of: the **app**, the **Page**, the **Instagram account**, the **WhatsApp account** → **Assign**.
3. **Generate token** → choose the app → expiry **Never** → tick these → **Generate** → keep it for step 5 (it is shown once):
   `whatsapp_business_messaging` `whatsapp_business_management` `business_management` `pages_show_list`
   `pages_messaging` `pages_manage_metadata` `pages_manage_posts` `pages_read_engagement` `instagram_basic`
   `instagram_manage_messages` `instagram_content_publish`
4. Page number: open the Page on Facebook → **About → Page transparency → Page ID**.

## 4 · Cloudflare and the key of the database

1. https://dash.cloudflare.com/sign-up → free account → left menu **Workers & Pages** → open it once (this creates your
   `….workers.dev` address) and copy the **Account ID** on the right.
2. **My profile → API Tokens → Create Token → Edit Cloudflare Workers → Use template** → Account resources: your account,
   Zone resources: **All zones** → **Continue to summary → Create Token** → copy it.
3. https://console.firebase.google.com → **careandus-19cf3** → **⚙ → Project settings → Service accounts → Manage service
   account permissions → + Create service account** → name `messages` → **Create and continue** → role **Cloud Datastore
   User** → **Continue → Done** → click `messages@…` → **Keys → Add key → Create new key → JSON → Create**.
4. The number of the salon: in the app **More → Settings → WhatsApp, Instagram, Facebook → Salon ID → copy**.

## 5 · Put everything into GitHub

https://github.com/alzy1996/10-digitals → **Settings → Secrets and variables → Actions**.

Tab **Secrets → New repository secret**:

| Name | Value |
| --- | --- |
| `CLOUDFLARE_API_TOKEN` | from 4.2 |
| `CLOUDFLARE_ACCOUNT_ID` | from 4.1 |
| `META_TOKEN` | from 3.3 |
| `META_APP_SECRET` | from 2.5 |
| `META_VERIFY_TOKEN` | a long word you make up, letters and numbers. You need it again in step 6 |
| `FIREBASE_SERVICE_ACCOUNT_MESSAGES` | the whole `.json` file from 4.3. Then delete the file |

Tab **Variables → New repository variable**:

| Name | Value |
| --- | --- |
| `META_SALON_ID` | from 4.4 |
| `META_WA_PHONE_ID` | Phone number ID, from 2.4 |
| `META_WA_ACCOUNT_ID` | WhatsApp Business Account ID, from 2.4 |
| `META_FB_PAGE_ID` | from 3.4 |

Then **Actions → Care & Us message server → Run workflow → Run workflow** → green tick → open the run: the last step shows
the address, for example `https://careandus-meta.yourname.workers.dev`. Add it as the variable `VITE_META_WORKER_URL`
and run **Actions → Care & Us deploy → Run workflow**.

## 6 · Tell Meta the address

1. App → **Use cases → Connect with customers through WhatsApp → Customize → Configuration → Edit**:
   Callback URL `https://careandus-meta.yourname.workers.dev/webhook`, Verify token = `META_VERIFY_TOKEN` →
   **Verify and save** → **Manage** → tick **messages**.
2. App → **Webhooks** → choose **Page** → the same two values → tick `messages`, `messaging_postbacks`, `message_echoes`.
3. App → **Webhooks** → choose **Instagram** → the same two values → tick `messages`.
4. App → **Publish** → **Publish**. Before this, Meta delivers only messages of people who have a role in the app.
5. In Care & Us: **More → Settings → WhatsApp, Instagram, Facebook → Check the connection**. Three times **Connected**.
   A red line says in Meta's own words what is missing.
6. Test: write to the salon from another phone on all three. Each message is in the inbox after a few seconds. Answer it.

**Instagram, honestly:** Meta can ask for an **App Review** before it delivers Instagram messages of everybody. Then: app →
**App Review → Permissions and features → `instagram_manage_messages` → Request advanced access** (a short screen
recording of the inbox is enough; Meta takes some days). WhatsApp and the salon's own Facebook Page do not need it.

## 7 · The offer message on WhatsApp

Meta must read the text once before it may go to customers.

1. https://business.facebook.com/wa/manage/message-templates → **Create template** → **Marketing → Custom** → name
   `care_offer` (exactly) → languages **Arabic** and **English**.
2. Body Arabic:
   ```
   مرحباً {{1}}، عرض جديد من {{2}}:
   {{3}}
   العرض حتى {{4}}.
   لإيقاف العروض أرسل: إيقاف
   ```
   Body English:
   ```
   Hello {{1}}, a new offer from {{2}}:
   {{3}}
   Valid until {{4}}.
   To stop offers, send: STOP
   ```
   Examples Meta asks for: `Muna` · `Care & Us` · `Gel nails 20% off` · `31 December` → **Submit**. Usually approved the same day.
3. WhatsApp Manager → **Overview → Add payment method**. Without it no offer goes out.
4. In the app: **More → Offers → Send the offer → Send everywhere now**. Only customers who said yes get it, each one once. Who answers
   `STOP` or `إيقاف` is taken off the list automatically.

Instagram and Facebook do not allow offers as private messages to all followers. There the offer is a **post** with the picture.

## If something is wrong

| You see | Do |
| --- | --- |
| "Verify and save" fails | the verify token is not the same word as in GitHub, or the workflow has not run after you added it |
| Settings: `Invalid OAuth access token` | make a new key (3.3) → replace `META_TOKEN` → run the workflow |
| Messages do not arrive | step 6.4 (published?), then **Check the connection** once more: it switches the delivery on |
| "Meta has not approved the offer message yet" | step 7.1; the name must be `care_offer`, both languages |
| An answer is refused after a day | Meta allows free answers for 24 hours after the last message of the customer. The app then opens WhatsApp on the phone |

## For developers

`npm test` here tests signatures, formats and access. `npm run test:rules` in `careandus/` runs this server against the
Firestore emulator with a stand-in for Meta (`tests/rules/meta.rules.test.js`). By hand: fill `[vars]` in `wrangler.toml`,
`npx wrangler login`, `npx wrangler deploy`, then `npx wrangler secret put` for the four secrets named in that file.
`npx wrangler tail` shows the log: error codes only, never messages, names, numbers or keys.
