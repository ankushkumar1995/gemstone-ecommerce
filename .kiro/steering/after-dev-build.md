# Pending: work that waits for the app development build

The AstroUnkle app (`d:\PrepMasterProject\astrounkle-app`, Expo SDK 58) runs in Expo Go today, so nothing with custom native code is built yet. The user plans to make the development build (EAS) soon. When the build is ready, or when the user says "build ban gaya", bring this list up and start from it. Keep this file updated: tick items off when done, add new build-only items when they come up.

## Build-only features (cannot work in Expo Go)

1. **Push notifications**: CODE DONE (backend `src/modules/push`, app `services/push`, `components/push/PushHost.tsx`, `notification-settings.tsx`, real inbox `notifications.tsx`). Firebase project `astrounkle` (3 Android apps), `GOOGLE_SERVICES_JSON` file variable in Expo (all 3 environments), FCM V1 key uploaded for `.dev` and `.preview`.
   - Needs the next build (google-services.json goes into the binary). Then test on a phone: permission sheet, token registers, admin → Push notifications → Send a test, tap opens the right screen, chat alert hidden while that chat is open, sign-out stops alerts.
   - When the first production build makes `com.astrounkle.app` in Expo credentials, upload the same FCM V1 key there.
   - Optional hardening: create an Expo access token, set `EXPO_ACCESS_TOKEN` on both Vercel projects, then turn on "Enhanced push security" in Expo.
   - Daily live cap is per server (soft) when several servers send at once.
2. **Native Razorpay**: CODE DONE (`react-native-razorpay@3.0.0`, autolinked, no config plugin needed: its `standard-core` AAR already declares the UPI `<queries>`). `src/services/payments/checkout.ts` calls the native module `RNRazorpayCheckout` directly on Android and falls back to the WebView `CheckoutHost` (Expo Go, older builds, iOS, or sheet not opened in 8 s). Every native failure goes back as `dismissed`, so callers ask the server. Server verify and webhooks unchanged.
   - Needs the next build. Then test on a phone (test keys): wallet recharge and pooja booking pay with UPI app, card, netbanking; cancel with back; fail a payment then retry; press Home during the sheet and reopen from the icon; pay in the UPI app and kill our app, reopen (pending list should credit).
7. **Real-time live viewing (WebRTC)**: CODE DONE. App `services/live/rtc.ts` (loads the LiveKit SDK only when its native modules exist), `components/live/LiveRtcVideo.tsx`, `LiveFeed` picks WebRTC and falls back to HLS. Backend `POST /api/v1/live/:id/watch` (seat token, watch-only, cap = admin "Real-time seats per live", default 200), long-poll `rt=1` skips the HLS recorder, room closed on live end. Panel publishes 720p with simulcast. HLS copy now records the astrologer directly (participant egress, 720p).
   - Needs the next build. Then test: delay under 1 s, sound in sync, mute, lock screen and come back, weak network (quality drops, no freeze), seats 1 in admin → second phone gets HLS.
8. **Palm reading camera**: CAMERA is unblocked in `app.json` (image-picker `cameraPermission` text set). In the current build "Take photo" falls back to the gallery. After the next build test: Take photo, permission prompt, crop, read. Needs `GEMINI_API_KEY` (paid tier) in `.env` and both Vercel projects, else the screen shows "Coming soon".
3. **Voice and video consultation calls**: CODE DONE (LiveKit, room `call-<sessionId>`, on the chat engine: same wallet minute keys, commission, first-chat offer only if admin turns it on).
   - Backend: `src/modules/consultations/consult.calls.ts` (server asks LiveKit who is in the room every 4 s: meter starts when both are in, a drop opens a gap that is never billed, gap > reconnectSec ends at the gap start), `POST /consult/sessions/:id/call` (join token), webhook pokes call rooms, recording (sound only, private bucket `calls/`, admin-only 5-minute link, audited, auto delete after `calls.recordDays` unless reported). Admin: Program settings → Voice and video calls; Consultations → call badge + "Play recording".
   - Partner panel: requests show Voice/Video, session page shows the real call (`_components/call-stage.tsx`, livekit-client in the browser).
   - App: profile Call/Video buttons, `session/[id]?channel=call|video` (mic/camera permission first), `app/call/[id].tsx` (ringing, connect, mute, speaker, camera, flip, low balance recharge, rating), push channel `calls` (rings) when the astrologer answers. RECORD_AUDIO unblocked in `app.json`.
   - Needs the next build. Test on a phone: voice call, video call, mute/speaker/camera, airplane mode for 20 s then back (billing pauses), stay away 70 s (call ends, gap not billed), low balance warning and recharge mid-call, astrologer ends, customer ends, push "answered" when the app is closed, admin plays a recording.
   - Known gap (v2): Android may silence the mic when the app goes to the background during a call. Fix with `react-native-callkeep` (native incoming-call screen + foreground service), which also gives the lock-screen ringing UI.4. **Call-on-live**: a viewer joins the astrologer's live as a guest (audio or video). Needs the LiveKit RN SDK. Do it after live video is on.
5. **Mantra / aarti audio in the background and on the lock screen**: CODE DONE, works in the current dev build (no new build needed). App-wide player `services/audio/player.ts` (repeat counting also from the lock screen, sleep timer, retry), `MiniPlayer`, shared jaap queue `services/devotional/jaapQueue.ts`. Daily mantra reminders + sadhana reminders as local notifications (`services/reminders/reminders.ts`, `ReminderSheet`, Notification settings → Daily reminders). Test on the phone: play a mantra, lock the phone, count continues; reminder at a time 2 minutes ahead; tap opens the mantra.
6. **(Optional) Astrologer goes live from the phone**: today the astrologer publishes the camera from the browser panel (`CameraCard`). Only needed if a partner app is planned.

## Build setup checklist

- [x] Expo project linked: `@ankushkumarnoida/astrounkle-app` (projectId in `app.json`).
- [x] `eas.json`: development (dev client APK), preview (tester APK), production (AAB, versionCode auto-increment on Expo servers), submit to the Play internal track as a draft.
- [x] `app.config.js`: three variants side by side (`com.astrounkle.app.dev`, `.preview`, `com.astrounkle.app`), own scheme each, `google-services.json` from the Expo file variable `GOOGLE_SERVICES_JSON`.
- [x] Native modules in the first build: `expo-dev-client`, `expo-notifications` (+ `expo-device`, `expo-application`), `expo-updates` (OTA, runtime = app version), `expo-system-ui`, `expo-asset`, background playback in `expo-audio`.
- [x] Icons: logo inside the adaptive-icon safe zone, real AstroUnkle monochrome (themed) icon and notification icon (the old ones were Expo template images).
- [x] Permissions: camera, microphone, storage / media read and (store builds) "display over other apps" are blocked. Left: internet, vibrate, notifications, media-playback foreground service.
- [x] Razorpay native SDK added (`react-native-razorpay` 3.0.0 supports the New Architecture). Goes into the next build.
- [ ] LiveKit RN is NOT in a build yet (added together with the call feature code).
- [ ] Set `EXPO_PUBLIC_API_URL` (live backend) in the Expo `preview` and `production` environments.
- [ ] Play Console: foreground service declaration for media playback (mantra audio), Data safety form, content rating, privacy policy URL, in-app account deletion (store rule).
- Credentials and keys:
  - Firebase `google-services.json` (FCM).
  - APNs key.
  - Razorpay live keys.
- After the build, test everything again on a real device. Include:
  - Keyboard behaviour on the live screen.
  - Gifts and Super Chat.
  - The 1-to-1 chat line from a live.
  - Topic chips.
  - The blocked-viewer view.

## Pending but NOT build-dependent (can be done any time)

- **Live video**: code done, with cost control (recorder only while someone watches, idle stop, 540p, portrait/landscape canvas, audio-only lives, webhook `/api/v1/webhooks/livekit`, orphan sweep, `videoSeconds` per live; admin → Astrologer settings → Live video). LiveKit project `astrounkle-1f2giqrb.livekit.cloud`. Still needed:
  - `LIVEKIT_URL` (`wss://astrounkle-1f2giqrb.livekit.cloud`), `LIVEKIT_API_KEY`, `LIVEKIT_API_SECRET` in `.env` and both Vercel projects.
  - LiveKit dashboard → Webhooks: `https://www.astrounkle.com/api/v1/webhooks/livekit` (staging: its own project or the staging URL).
  - Optional, before launch: Cloudflare R2 for HLS (no download fees) via `LIVE_S3_BUCKET`, `LIVE_S3_ENDPOINT`, `LIVE_S3_REGION=auto`, `LIVE_PUBLIC_URL`, `LIVE_S3_ACCESS_KEY_ID`, `LIVE_S3_SECRET_ACCESS_KEY`.
  - S3 lifecycle rule on `live/` (delete after 30 days). CORS only if the website plays HLS later.
  - Viewers play it with `expo-video`, which works in Expo Go.
- **Ask AstroUnkle** (AI question from the customer's chart): CODE DONE. Backend `src/modules/ask`, admin `/admin/ask` (all rules), app `components/ask/AskScreen.tsx` (also the AI tab; `/ai-chat` and `/ai-analysis/*` redirect to it). Needs `GEMINI_API_KEY` on both Vercel projects. Test on a phone: free question, refused topic, report, astrologer tap prefills the chat. Website version not built yet.
- **Daily rashifal ("Aaj ka din")**: CODE DONE. Backend `src/modules/rashifal` (score, areas and factors from Moon sign, nakshatra, dasha and gochar; AI words shared per chart and day, written texts as fallback), admin `/admin/rashifal`, app `my-day.tsx`, `horoscope.tsx` (12 signs, real), home `MyDayCard`, `components/myday/DailyAlert.tsx` (morning push on/off and time). The morning job runs inside the 5-minute sweep from 03:00 IST, so `CRON_SECRET` and the scheduler must be live. Needs `GEMINI_API_KEY` for AI words. The push itself needs the next build (push item 1). Test on a phone: push at the chosen time, tap opens My Day, time change moves today's push, alert off stops it. Website version not built yet.
- **Dream meaning (Sapno ka matlab)**: CODE DONE. Backend `src/modules/dreams` (Swapna Shastra + mind + the customer's chart, fixed prahar timing and after-dream rules in `dream.shastra.ts`, dream-specific safety, diary with repeating symbols), admin `/admin/dreams`, app `src/app/dream.tsx`. Works in the current build. Needs `GEMINI_API_KEY`.
- **Face reading (Samudrik Shastra)**: CODE DONE. Backend `src/modules/face` (marking model finds points, code measures the three zones and ratios, 4 parts in parallel; never comments on looks), settings in Program settings next to palm, app `face-reading.tsx`, `components/face/FaceMap.tsx`. Gallery works now; "Take selfie" needs the next build (camera), like palm. Test on a phone: selfie, consent box, zones drawn, tap a zone, child or covered face refused and not counted.
- **Booked appointments (scheduled consultations)**: CODE DONE, works in the current build (no new native code). Backend `src/modules/appointments` (15-minute slot locks in `appointment_locks` so double booking is impossible, wallet payment on booking, waiting room, booked session = normal consult session with `prepaidMinutes`, slot over / extend / unused-minute refund in `consult.service.ts`, no-show + settlement in the sweep). Rules: admin Program settings → Booked appointments. Astrologer: Schedule page (turn on, channels, lengths) + Appointments page. Admin `/admin/appointments`. App: profile "Book a fixed time", `book/[slug].tsx`, `appointments.tsx`, `appointment/[id].tsx`, Home card, banner in chat/call. Note: every astrologer must add weekly hours and turn bookings on first (all hours are empty in the dev DB). Not built yet: astrologer push reminder before a booking (panel only shows it), website booking, "add to calendar".
- **Load for big lives**: long-poll does a DB read about every second per viewer. Add Redis or another shared cache before lives with hundreds of viewers.
- **"Report live"** for viewers, with an admin review list.
- **Remedy commission and part returns**: commission is reversed on a full cancel or refund of an order, and lowered on a part refund of a pooja booking. A part return of one shop item does not lower it yet, because the Returns module is still mock-only. Fix this when Returns moves to Mongo.
- **Follower attribution in the live report**: store `liveId` on follows made from a live (today the report counts follows by time window).
- **Admin dashboard of live totals**: revenue, top astrologers, lives per day.
- **Money features turned to "coming soon"** (demo removed from the app; each needs a business decision, then a server-side build):
  - Coins: redeem on consultations, server-side, with a cap.
  - Membership plans: what they include and their prices.
  - Paid reports: these need the calculation engine first.
- **Still demo, not money**: the side-menu feedback form, pooja livestream, mantra audio, the notifications screen, and the astrology calculations (sample data). The partner panel also has `demo-store.ts` stores.
- **Servers today (all testing, no real customers yet)**:
  - Live site `www.astrounkle.com` (Vercel project 1) and staging `astrounkle-staging.vercel.app` (Vercel project 2) deploy the same `main` branch and both read the same DB (`astro_unkle_dev`).
  - App variants: Dev app → laptop `next dev`; Preview app → staging (set via an OTA update on channel `preview`, Expo env `preview`); Play Store build → live (Expo env `production`).
  - Before the public launch: give the live Vercel project its own DB (e.g. `astro_unkle_prod`) and live Razorpay keys; keep staging on the dev DB with test keys.
  - Expo free plan: Android builds for the month were used up on 19 Nov 2026 (reset 1 Dec). JS-only changes reach the Preview app with `eas update --channel preview --environment preview` (run with `APP_VARIANT=preview`).
- **Deploy reminders**:
  - `OTP_DEMO_MODE=true` is for testing only. Remove it before the public launch.
  - Run `scripts/optimize-astro-photos.ts` once on the live DB: first without `--apply` to see the list, then with `--apply`.

## Play Store launch (organization account ready)

Done in code (6 Nov 2026):
- SMS: `src/core/sms.ts` has MSG91 (Flow API). Env `SMS_PROVIDER=msg91`, `SMS_API_KEY`, `SMS_SENDER_ID`, `SMS_OTP_TEMPLATE_ID`, `SMS_OTP_VAR` (default `OTP`).
- Reviewer login: `OTP_TEST_PHONES` + `OTP_TEST_CODE` (no SMS, code never returned).
- Account deletion: `DELETE` flow at `/api/v1/account/delete` (blocks on open consult, booked appointment, pooja in progress, undelivered order; wallet loss must be accepted), app `delete-account.tsx` (Settings), web `/delete-account`.
- Legal pages: `/privacy-policy`, `/terms` (with `#community`), `/refund-policy` (`src/lib/legal.ts`), linked in app Settings and the sign-in screen.
- Reports: `src/modules/content-reports` (live, live comment, AI palm/face/rashifal; 3 reports auto-hide a comment), `POST /api/v1/content-reports`, admin `/admin/moderation`. App `components/report/ReportSheet.tsx` (live rail "Report", long-press a comment, under palm/face/rashifal).
- Sample screens hidden: `astrounkle-app/src/config/hiddenRoutes.ts` (+ `hideable()` in `components/common/ComingSoon.tsx`). My Astro now uses the real chart from the rashifal API.

Still open:
- [ ] Billing decision: Play Billing or India alternative billing for wallet-based digital services.
- [ ] MSG91 account + DLT template, then remove `OTP_DEMO_MODE` on the live project.
- [ ] Company legal name, address, Grievance Officer in `src/lib/legal.ts` / `BRAND.legalName`.
- [ ] Play Console forms (answers in the session artifact "Play Console answers").
- [ ] Production AAB: `eas build --profile production --platform android`, submit to internal track.
