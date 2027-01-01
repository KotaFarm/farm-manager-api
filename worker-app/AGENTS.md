This is an Expo/React Native mobile application. Prioritize mobile-first patterns, performance, and cross-platform compatibility.

## Expo has changed — do not trust your training data

Expo ships breaking changes every SDK release. APIs you remember are likely renamed, moved, or removed. Before writing any code that touches an Expo, EAS, or React Native API:

1. Read the major version of the `expo` package in `package.json`.
2. Fetch the matching versioned docs: `https://docs.expo.dev/versions/v<major>.0.0/`
3. For anything else, fetch https://docs.expo.dev/llms.txt — an index of all Expo docs with corrections to common LLM misconceptions. Follow its links to the specific page you need; never answer from memory.

## Commands

Use `bunx` instead of `npx` if the project uses bun (`bun.lock` present).

```bash
npx expo install <package>  # ALWAYS use instead of npm/yarn/pnpm/bun add — resolves SDK-compatible versions
npx expo start              # start the dev server
npx expo lint               # lint
npx tsc --noEmit            # typecheck
npx expo-doctor             # diagnose dependency and config issues
npx expo install --fix      # fix incompatible package versions
```

Run lint and typecheck before declaring any task done.

## Navigation & Routing

- Use **Expo Router** for all navigation. Routes live in `src/app/` — every file there is a screen, `_layout.tsx` files define navigators. Keep non-route code (components, hooks, utils) outside `src/app/`.
- Import `Link`, `router`, and `useLocalSearchParams` from `expo-router`.
- Docs: https://docs.expo.dev/router/introduction.md

## Building with EAS

Use EAS to build, sign, and submit the app in the cloud (`eas build`, `eas submit`) and to ship over-the-air updates (`eas update`) — no local Xcode or Android Studio required. Run EAS CLI as `bunx eas-cli <command>` in Bun projects, or `npx eas-cli@latest <command>` otherwise; substitute that for bare `eas` in docs examples.
Docs: https://docs.expo.dev/eas/index.md

## Rules

- If `ios/` and `android/` directories do not exist, they are generated (Continuous Native Generation). Never create or edit them by hand — configure native behavior in `app.json` and config plugins.
- Expo Go only includes its bundled native modules. After adding a library with native code, the app needs a development build: `npx expo run:ios|android` locally, or `eas build --profile development`.
- Prefer recommended Expo modules over third-party libraries, and check your available skills before adding dependencies. Docs: https://docs.expo.dev/versions/latest/index.md

## This app (Farm Work — worker app)

Lives in `worker-app/` of the farm-manager-api repo; the API is the repo root
(see `../AGENTS.md`). The app only talks to it over HTTP.

### Commands (run inside `worker-app/`)

```bash
npm run check      # typecheck + lint + tests with coverage. Run before every commit.
npm test           # Jest only
EXPO_PUBLIC_API_URL=http://localhost:3000 npx expo start --web
```

### Rules

- **API first, thin app** (Gagan, Dec 2026; root `AGENTS.md` rule 0):
  business rules (permissions, required fields, state changes, ordering,
  flags like `overdue`, notifications) live in the API; the app shows what
  it answers, gates controls with `farmCan`, keeps offline copies and the
  outbox, and adds form hints. Never add a rule here the API doesn't enforce.
- **Screens are thin.** `src/app/*` (Expo Router routes) handle layout and
  state; logic lives in `src/lib/` (`api.ts`, `outbox.ts`, `draft.ts`,
  `session.tsx`, `useCatalog.ts`, `device.ts`). Shared UI is in `src/components/`.
- **Never call `fetch` from a screen.** Add a function to `api` in `src/lib/api.ts`.
- **Writes go through the outbox** (`enqueue` + `syncOutbox`): save on the
  phone first, send when online, each entry with a `clientId`. Never drop
  an entry on a network error; only "stuck" (server-rejected) entries may be removed.
  Exception: owner screens (`/workers`) write straight to the API, because
  they need an immediate answer (e.g. "name already taken"). Work and
  harvests an owner or manager adds also go through the outbox
  (`src/lib/ownerOutbox.ts`: `saveOwnerEntry`, marked `by: owner:<farmId>`
  with `farmId`, sent with their Google sign-in). The form waits at most
  `OWNER_SEND_WAIT_MS` (1.5 s) for the server: a quick refusal comes back
  to the form, otherwise it closes and the entry keeps sending. Today shows
  "N entries waiting for signal" (`useOwnerWaiting`, retries every 20 s) and
  any refused later with its reason ("Tap to remove and add again",
  `dropRefused`). An owner deleting a harvest (`useHarvests().remove`) is a
  `delete-harvest` outbox entry with `farmId`: hidden from the list at once
  and while it waits (`pendingHarvestDeletes`). A worker's sync never sends
  owner entries. What still goes straight to the API (needs an answer at
  once): Workers, a worker's "Change my name", People & roles, Crops / "+ New crop", Delete my account.
- **Network calls have time limits** (`REQUEST_TIMEOUT_MS` 20 s,
  `UPLOAD_TIMEOUT_MS` 90 s in `api.ts`); a timeout counts as no signal, so
  one stuck call on weak signal never holds up the outbox. A waiting photo
  the phone no longer has (e.g. the web app's tab was closed, which drops
  the browser's `blob:` copy) throws `PhotoMissingError`; `uploadPhotos`
  leaves it out and sends the entry, so it never blocks the entries behind it.
- **Every waiting photo shows where it stands** (Gagan, Dec 2026: "when I
  upload photos I don't even see progress, they disappear. How to know if
  they successfully uploaded?"; Supabase showed 8 photos uploaded that day
  whose photo update never reached the server, because a send cut short
  forgot what it had uploaded). `uploadPhotos` (`outbox.ts`) uploads
  `UPLOAD_AT_ONCE` (3) at a time (one at a time took ~4 s a photo from
  California to Mumbai), keeps the photos' order, and with the entry's
  `clientId` saves each `uploadedUrl` in the outbox **the moment it is
  uploaded** (`rememberUpload`), so a send cut short (app closed, tab
  reloaded) never uploads it again. Every outbox write goes through
  `changeOutbox` (one at a time, so that save can't race `enqueue` or
  `discard`) and announces itself (`outboxChanged`). `uploadPhoto`
  (`api.ts`) takes `onProgress` and then PUTs with `XMLHttpRequest`
  (`putWithProgress`: the only API that reports bytes sent; same time
  limit, no answer = status 0). What each photo is doing lives in memory in
  `src/lib/uploadStatus.ts` (`setPhotoUpload`: sending + progress, done,
  failed; `noteSent` for an entry that reached the server, shown
  `SENT_SHOW_MS` (12 s); `useUploadNews` re-renders). No signal / 401 / 426
  is not a failure: the photo just waits. Drawn by
  `src/components/UploadStatus.tsx`: `UploadThumbs` puts a mark on each
  thumbnail (⏱ grey waiting, % on a dimmed photo with a bar while going up,
  ✓ green uploaded, ! red refused), `UploadLine` says it in one line
  ("Sending photos 2/5" with a bar, "Photos uploaded, saving…", "Waiting for
  signal", "Photo not sent") with **Try again** when it stalled (English ·
  Hindi on worker screens). The worker home's waiting cards use them
  (`DayItem.uploads` / `offline` from `workerDay`). Owners get
  `OwnerUploads` on Today, Field → Photos and Harvest: each owner entry with
  photos still on the phone, then "✓ <entry> sent · N photos", after which
  Photos and Harvest refresh (`onSent`). Refused entries stay with Needs
  attention on Today. The records store (plantings, expenses) uploads
  through the same `uploadPhotos` but has no per-photo card yet.
- **A read that fails at once is tried once more** (`READ_RETRY_MS` 1 s,
  GET/HEAD only, in `request()` in `api.ts`) before it counts as
  unreachable or goes to Sentry. Dec 2026 (Sentry `KOVANA-APP-3`): Safari
  on an iPhone, back after 24 minutes in the background, failed
  `GET /records` 27 ms after waking ("TypeError: Load failed") on a
  connection it had kept while asleep, and the owner saw "Couldn't reach
  the farm server" though nothing was wrong with the API. Writes are never
  sent twice by this (the outbox retries them), and a call that hit its
  time limit (`TimedOut`) isn't tried again.
- **Photos** (`pickPhoto` in `device.ts`: camera, or the library if the
  camera isn't allowed; `pickMedia`: up to `GALLERY_MAX` (10) photos and
  videos already on the phone at once; videos below). Every photo form (work, harvest, photo
  update, owner photo update, tree check) uses one button, `PhotoAdd`
  (`src/components/PhotoAdd.tsx`): a tap opens a sheet with three picture
  tips (daylight, get close, hold still; harvests: "Show the scale"),
  "Take photo" first, "Record video" (not on iPhones yet) and "From
  gallery" last; thumbnails have ✕ (the
  phone copy is forgotten). Never add separate camera / gallery buttons
  again (Gagan: one button, like other apps). **On iOS a picker must open
  only after the sheet has finished closing** (`Modal` `onDismiss`, with a
  `SHEET_GONE_MAX_MS` fallback): opened sooner, iOS shows it on top of the
  closing sheet and takes it away too, so nothing happens and the pick never
  returns (why "From gallery" did nothing on iPhones, Dec 2026). The same
  goes for any picker or native screen opened from a `Modal`. Each photo is shrunk to 1600 px on the long
  side, JPEG 0.7 (`expo-image-manipulator`; re-saving also drops GPS/EXIF),
  then kept somewhere the phone won't clear until sent (`src/lib/photoFiles.ts`:
  the app's documents folder via `expo-file-system`; `photoFiles.web.ts`:
  IndexedDB, address `idb:<id>`). `readPhoto` reads them for upload,
  `forgetPhoto` deletes them once sent (outbox, records store) or discarded.
  **The full-size original is kept too** (`PendingPhoto.original` /
  `originalType`, `<id>-full`) and goes to the farm's Google Drive (Gagan,
  Dec 2026; see the root `AGENTS.md` → "Every farm photo goes to Google
  Drive"): once the entry is saved, `photosSaved` (outbox and records
  store) deletes the shrunk copy and puts the original in line
  (`src/lib/driveOriginals.ts`, `KEYS.driveOriginals`); after a sync that
  sent everything, `sendOriginals` sends them one at a time in the
  background: a ticket from `POST /v1/uploads/drive-original`, then
  `sendToDrive` (`api.ts`: JSON as `text/plain`, so browsers send it with no
  CORS preflight). No signal, 401 or Drive not set up (503): all wait for a
  later sync. Dropped from the phone once in Drive, on a 404 (photo
  deleted), after `MAX_TRIES` refusals, after `KEEP_DAYS` (14), over
  `MAX_BYTES`, or past `MAX_WAITING` (60) originals (oldest first); the
  nightly server copy then puts the app-size photo in Drive. Discarding a
  photo (`forgetPhotos`) deletes its original too. Never during "View as".
  Originals use mobile data (3-7 MB each) when there's no Wi-Fi: Wi-Fi-only
  needs `expo-network`, a native change (new store builds).
  Show any photo with `PhotoImage` / `PhotoStrip` (`src/components/Photos.tsx`,
  they resolve `idb:` addresses); tapping a thumbnail opens the full-screen
  `PhotoViewer`. Never put a local photo address in an `<Image>` directly.
  `PhotoImage` asks the API for a smaller copy of server photos
  (`sizedUri`: adds `&w=400` for tiles, `size="full"` → `&w=1280`, a
  WebP made ahead of time, in the viewer). Server photos are 3-7 MB as
  originals, so never show one without `sizedUri`.
  **Server photos are kept in the phone's own storage**
  (`src/lib/savedPhotos.ts`, Gagan, Dec 2026: "why don't you use iPhone
  storage to load the pictures?"): `PhotoImage` downloads a photo once into
  the app's cache folder (`farm-photos/`, `expo-file-system`) and shows that
  file from then on, also with no signal. The file is named by the photo's
  path and size (`savedName`), never the link: signed links change every
  Monday, and relying on the phone's image cache (keyed by link) downloaded
  every photo again each week. At most `MAX_FILES` (3000, ~400 MB; oldest go
  first), not in backups, the phone may empty it, and signing out as an
  owner deletes it (`clear` in `owner.tsx`). A copy that can't be drawn is
  dropped and the server's shown (`failed`). `saveAhead` (through
  `prefetchFull`) fetches three at a time, the latest ask first; a photo
  being looked at never waits for them. The web app leaves this to the
  browser's cache (`savedPhotos.web.ts`). No `expo-image`: not needed, and
  it would need a new store build.
  **`PhotoViewer` slides like the phone's gallery**: a horizontal paging
  `FlatList` (one page per photo, arrows still there), a new page's tile
  shows softened with a spinner until the sharp copy lands, and the next
  `AHEAD` (8) and previous `BEHIND` (3) photos are fetched while one is
  looked at. Thumbnails start the full copy on finger-down, and Field →
  Photos fetches the newest `SAVE_NEWEST` (60) full copies when it opens
  (~12 MB the first time, then only new ones). `initialScrollIndex` must not
  follow the photo shown, or the list jumps.
- **When and where a photo was taken** go with it (owners measure growth
  by photo date). `pickPhoto` / `pickFromGallery` ask the picker for
  `exif: true`; `photoMeta` in `device.ts` reads it with `exifMeta`
  (`src/lib/photoMeta.ts`: Android flat tags or iOS `{Exif}` / `{GPS}`;
  "date taken" with the camera's zone, else the phone's) *before* the photo
  is shrunk, since re-saving drops EXIF. A camera photo without them gets
  now and `currentLocation()`; a web pick without EXIF gets the file's date;
  a gallery photo never gets the phone's location (it may be from elsewhere).
  They ride on `PendingPhoto` (`takenAt`, `latitude`, `longitude`) and
  `uploadPhotos` sends them with each photo. The full-screen caption on
  Field → Photos adds "Taken 1 Dec, 9:14 AM" (`formatDateTime`). Android only
  shares a gallery photo's GPS with apps holding `ACCESS_MEDIA_LOCATION`
  (a native permission, needs a new build), so gallery picks there may come
  with a date but no place.
- **Videos ride along with photos everywhere** (Gagan, Dec 2026: "wherever
  you have given photo selection option or update, it should allow
  multiple photo selections and should also allow video selection").
  `PhotoAdd`'s sheet: "Take photo", "Record video (30 s)"
  (`recordVideo`: camera in video mode, `videoMaxDuration`
  `VIDEO_MAX_SECONDS` 30, iPhone `videoQuality` 640×480) and "From
  gallery" (`pickMedia`: photos and videos together, up to `GALLERY_MAX`;
  iPhone re-makes gallery videos at 640×480 H.264, `GALLERY_VIDEO_PRESET`).
  `pickFromGallery` stays photos-only (farm documents). **No "Record
  video" on iPhones yet** (`CAN_RECORD` in `PhotoAdd.tsx`): the camera
  records sound and builds before the voice-notes build (Dec 2026) had no
  microphone permission; that build adds it, so `CAN_RECORD` can be turned
  on for iPhones once it is installed. iPhones pick videos from the
  gallery. A video is never shrunk (phones can't without a native module):
  it is kept as it is (`keepPhoto(uri, id, ext)`, so its address ends in
  `.mp4` / `.mov`, `idb:<id>.mov` on the web) only if it is at most
  `VIDEO_MAX_SECONDS` long (+1 s) and `VIDEO_MAX_BYTES` (15 MB, the
  bucket's limit: Android records at full quality, so about 10 s fits);
  otherwise it is left out and the form says so (`Picked.skipped`). It is
  a `PendingPhoto` with a `video/…` `mimeType` (`isVideo`, `src/lib/media.ts`)
  and is its own `original`, so after the save it goes to the farm's
  Drive like a photo's original and `photosSaved` keeps the file until
  then. The outbox uploads it like a photo (`POST /v1/uploads/photo`
  takes video types); a video the server or storage refuses for good
  (403 `VIDEO_LIMIT` when the farm's videos this month reach
  `VIDEO_MONTHLY_MB`, too big, an older API) is left out and the entry
  still goes; 401 / 408 / 426 / 429 wait like any photo. Showing:
  `isVideoUri` (`media.ts`: the `videos/` folder or a video extension)
  makes `PhotoImage` draw a dark ▶ tile (it never asks for a small copy:
  the API answers 404 for a video with `&w=`) and `PhotoViewer` show
  `VideoPlayer`: on the web the browser's `<video>` (sent or still in
  IndexedDB); on phones "Play video" opens the signed link in the in-app
  browser (`expo-web-browser`), because playing inside the app needs
  `expo-video`, a native module and a new build; a video still waiting on
  the phone says it plays once sent. Feature tip `2026-12-videos` (owner
  side, on `PhotoAdd`).
- **Photo update** (`photo-update.tsx`, a tile on the worker home): photos
  and / or a voice note (at least one of them), optional field, optional
  note → outbox work entry with no lines; the field name goes on each photo
  (and the voice note) as `caption`. Shown as "Photo update" in the day list.
- **Voice notes** (Gagan, Dec 2026: workers who can't type; API side in
  root `AGENTS.md` → Voice notes). `VoiceNoteAdd`
  (`src/components/VoiceNote.tsx`, "Speak a note · बोलकर बताएँ") sits on
  Add work (`WorkForm`, so the owner's Add work has it too), Add harvest
  (`HarvestForm`, worker and owner) and Photo update: tap, speak, tap ■;
  it stops by itself at `VOICE_MAX_SECONDS` (30, Gagan) with a countdown
  "0:09 / 0:30". Recorded with `expo-audio` (`VOICE_RECORDING`: mono AAC
  32 kbps in an .m4a on phones and Safari; Chrome records Opus WebM, kept
  as `.weba`), kept on the phone by `keepVoice` (`device.ts`, `voiceType`
  in `media.ts`) and added to the entry's photos as a `PendingPhoto` with
  an `audio/…` type, its own `original` (so it goes to Drive like a video).
  Before saving it can be played or deleted (the phone copy is forgotten);
  the picture check lists "🎤 Voice note"; a voice note alone is enough to
  save a work entry or a photo update. The outbox treats it like a video
  (a lasting refusal, e.g. 403 `VIDEO_LIMIT`, sends the entry without it).
  Shown by `PhotoStrip` (so every entry card, the Work log's `Thumbs` and
  record details): `isAudioUri` (`.m4a` / `.aac` / `.weba` / `.ogg`, also
  inside our signed `/v1/photos?p=…` links; `isVideoUri` says no to them
  though they live in `videos/`) puts a `VoicePlayer`
  (`src/components/VoicePlayer.tsx`, ▶ / ❚❚ and "0:06 / 0:14") above the
  photo row. Microphone permission: `expo-audio` and `expo-image-picker` in
  `app.json` (both carry the same text), so this needed a new store build.
- **Read aloud** (Gagan, Dec 2026, for workers who can't read well;
  `src/lib/speak.ts`, `src/components/SpeakButton.tsx`). The worker
  `Header` takes `speak` (text in Hindi) and shows a big 🔊 that reads the
  screen (`SCREEN_HELP`: home with the name and today's hours, Add work,
  Add harvest, Photo update); every worker `Heading` with a Hindi line has
  a small 🔊 that says that question. A second tap stops; leaving the
  screen stops. After a save, home says "सेव हो गया" (`saySaved`). It uses
  the phone's own text-to-speech (`expo-speech`, Hindi `hi-IN`, rate 0.9;
  the browser's voices on the web app): free, no server, offline on most
  phones. A phone with no Hindi voice (`hasHindiVoice`, asked once, gives
  up after `VOICES_WAIT_MS`) or set to English shows no 🔊 at all. Owner
  screens have none. Tests mock both modules (`test/mocks/expo-audio.ts`,
  `test/mocks/expo-speech.ts`, set in `test/setup.ts`).
- **Owner photo update** (`owner-photo-update.tsx`, "+ Add" → Photo update):
  the same photos / field / note form for Owners and Managers
  (`field:write`), sent through the owner outbox (`useOwnerWork().add` with
  no lines and no worker), field as each photo's caption.
- **Work log** for owners (Gagan, Dec 2026: "I see harvest, sales, why not
  see work"): Field → Work (`work.tsx`, the first Field section, so the
  Field tab opens on it; "Today on the farm" on Today opens it too). Every
  work entry on the farm, newest day first (`useWorkLog`:
  `GET /activities?paged=true&limit=60`, saved copy first, "Show earlier
  work" follows `nextCursor`; an entry on two pages shows once). Each day's
  heading has its hours and how many people (left off the last day shown
  while more pages exist, since it may go on there); each entry shows who
  (`enteredByLabel`), its hours, one line per line of work ("Weeding ·
  Okra Field · 3 people × 2 h", the line's note), the entry's note and its
  photos / videos (`Thumbs`, tap for full screen). A photo update (no
  lines) says "Photo update · <field>". Read only for now: fixing an entry
  from here is a later step. Refreshes on focus, on coming back and every
  5 min (`whileOpen`).
  Announced once with the tip `2026-12-work-log` under "Today on the
  farm", whose empty state says "tap to see earlier days".
- **Latest photos** for owners: Field → Photos (`photos.tsx`, the second
  Field section) and a strip on Today; data from
  `usePhotoFeed` (`GET /photo-feed`, saved copy first, "Show photos before…"
  adds 30 days; Today's row comes with `GET /today` instead). The grid draws `PHOTO_PAGE` (36) tiles and 36
  more each time the scroll nears the end (`OwnerScroll` passes a
  screen's own `onScroll` on too). A photo that fails to load (`PhotoImage` `onError`,
  `useBrokenPhotos`) is dropped from the grid and from every `PhotoStrip`,
  never left as a blank tile.
- **Finding a photo quickly** (Gagan, Dec 2026: "easy to search when I
  show"; same screen, tip `2026-12-photo-search`). Every photo has labels
  the API works out (`crop`, `places`, `starred`; root `AGENTS.md` → Photo
  labels), so nobody types any. Top to bottom: search box · "To show" (the
  starred ones) · Crops, a picture each · Places · the newest photos by
  day. Any of them (or tapping a label under an open photo) sets one
  `PhotoQuery` and the list becomes photos of any age by month, with chips
  to narrow it by crop, place and month and a **Show** button that plays them
  (`PhotoViewer` `play`, `SHOW_MS` 4 s each, until a finger takes over).
  - `src/lib/usePhotoSearch.ts`: `usePhotoSearch` (asks 300 ms after the
    last letter; each search and album is saved, so one opened before works
    with no signal; next pages with `more`, also near the end of the
    viewer), `usePhotoAlbums`, `usePhotoLabels` (stars and fixes show at
    once and go back with a message when not saved; they are **not** in the
    outbox: nothing is lost by trying again).
  - `src/components/PhotoLabels.tsx`: tiles' `tileLabel`, `StarButton`,
    `PhotoFooter` (labels, who, "Fix label") and `FixLabelSheet` ("What is
    in this photo?": crop and place, no typing). The star and Fix label only
    with `field:write`. The sheet is drawn inside the viewer's `Modal`: iOS
    shows no second modal beside an open one.
  - Starred photos' full copies are fetched as soon as "To show" opens.
  - The old kind chips (Work / Harvest / …) are gone: those words work in
    the search box.
- **Add harvest is one screen** (`HarvestForm`, worker and owner): crop
  tiles with a "Recent" row first (`suggestCrops` in `src/lib/cropSuggest.ts`:
  each use counts, a week-old one half; from crops picked on this phone,
  saved under `reads.cropPicks.<farm.id | worker.id>` with their kg after a
  save, plus recent harvests already on the phone: the owner's saved list,
  or the worker's `reads.myHarvests` from home), then filled up with what
  the whole farm harvested lately (`recentRow` / `byFarmUse`: each crop's
  `recentHarvests` from `GET /crops`, the last 30 days; workers only see
  their own entries, so this is how a new worker or phone gets the busy
  crops first, same as owners), and the rest, busiest first, behind "All
  crops (N)"; a search box (`searchCrops`: English or local name,
  starts-with first) for owners always, for workers past `SEARCH_FROM` (6)
  crops. **Each crop tile shows a big picture** above its name (Gagan,
  Dec 2026: workers who can't read find the crop by sight): `cropIcon` in
  `src/lib/cropIcon.ts` picks one by the crop's English name, any word
  of it, or its Hindi name. Most are emoji (🍅 🥕 🍆 🌶️…: nothing to
  download, works offline), only from Unicode 13 or older so older Android
  phones don't draw an empty box (no 🫛 🫘). Crops with no clear emoji
  (okra, radish, beetroot, the four gourds, peas, chana, urad, methi seeds,
  cauliflower, pomegranate, amla) get their own small drawing (`PICTURES`,
  checked first): our own SVGs in `src/images/crops/svg/`, turned into 144 px
  PNGs of about 2 KB each by `python3 scripts/crop-pictures.py` (needs
  `pip install cairosvg pillow`); commit both. They live under `src/`, not
  `assets/`, because a change to `assets/` starts a new native build. Anything else gets a plain
  sprout 🌱, never another crop's picture, which would mislead. When a new
  crop needs a picture, add its words to `ICONS` (emoji) or draw it and add
  it to `PICTURES`.
  **Crop names are Hindi first** (Gagan, Dec 2026: "for crop, default
  language should be Hindi"): `cropParts(en, hi, owner)` in
  `src/lib/lang.tsx` puts the Hindi name on the big line and English small
  under it, on worker and owner tiles alike. A worker phone set to English
  shows English only, one set to Hindi only Hindi; a crop with no Hindi
  name shows English.
  Weight on a big on-screen number pad (`KgPad` in
  `EntryCheck.tsx`, rules in `pressKg`: one point, 2 decimals, never above
  `MAX_KG`), no phone keyboard. Grades are faces (😀 🙂 😕), Today /
  Yesterday chips for workers (owners get the `DateField` with its
  calendar instead, today by default; grade tiles English only),
  one plain photo button ("Photo of the scale": just the photo, nothing
  is read from it), note behind a link. **Sanity check:** a crop's usual kg is the median of its latest
  10 weights (`usualKg`); more than 3× usual and 5 kg more (or above
  `BIG_KG` 50 with no history) shows a warning under the weight
  (`kgWarning`) and the picture check before saving. **Likely duplicates**
  (Gagan, Dec 2026: "if someone accidentally makes a similar entry of
  harvest the same day, warn them"): a harvest of the same crop on the same
  farm day within 0.2 kg or 20% of one the phone already knows
  (`sameDayTwin` in `src/lib/harvest.ts`, over the same lists as the usual
  kg: this phone's own saves, waiting ones too, plus the owner's saved
  farm list or the worker's own harvests, and on a worker's Add harvest
  also the farm's harvests by others, `others` on `HarvestForm`, from the
  home screen's saved `reads.farmHarvests.<farm>.<worker>`) opens the
  picture check with "5 kg of this crop is already saved today. Is this a
  new harvest?", or "Prabha has already saved 5 kg of this crop today…"
  when someone else saved it (`twinWarning(kg, day, by)`); Yes, save still
  saves (a second picking is normal), so it is a hint, not a rule. All
  offline, no extra request.
- **Harvest photo fills the form, behind a switch** (owners; API in root
  `AGENTS.md` → Harvest photo → form). Gagan, Dec 2026: first "keep a
  simple photo upload", then "give the user a toggle… on by default".
  `useHarvestPhotoReader()` (`src/lib/useHarvestPhotoReader.ts`) returns a
  reader, or null when the farm's form help is off (`useAssistOn()`,
  `src/lib/useAssistOn.ts`, also the switch for "Tell the app") or the
  person can't add harvests. `owner-add-harvest.tsx` passes it to
  `HarvestForm` as `readPhoto`; the form then shows a switch "AI fills the
  form from the scale photo" (`testID autofill-switch`), **on by default**,
  remembered on the phone (`KEYS.harvestAutofill`). On: the photo section
  moves to the top (`photo-first`, "Photo of the scale: fills the form"), a
  newly added photo (never a video) is shrunk to a 1024 px JPEG
  (`photoForReading` in `device.ts`) and sent; "Reading the photo…" shows
  meanwhile; it fills only what is still empty (never overwrites a typed
  weight or a picked crop), a crop from outside the Recent row joins it,
  and `photoReadNote` (`src/lib/harvestPhoto.ts`) says what was filled.
  Off: a plain photo at the bottom (`photo-section`). Workers' Add harvest
  is unchanged (plain photo). The old tip id `2026-12-harvest-photo` stays
  retired.
- **Photos on a harvest fix** (owners; API in root `AGENTS.md`): the
  harvest editor (`HarvestEditor` in `harvests.tsx`) shows the harvest's
  photos and a `PhotoAdd` ("Add a photo"); a photo alone is a change.
  `useHarvests().fix(id, change, photos)` queues a `fix-harvest` entry with
  those photos; the outbox uploads them (once, `uploadedUrl`) and sends
  them as the PATCH's `photos`, then hands the originals to Drive like any
  entry.
- **Feature tips ("what's new")**: rules in root `AGENTS.md` → Announcing
  new features. `src/lib/whatsNew.ts` (`WHATS_NEW`, `useFeatureTip`: seen
  ids per person under `KEYS.whatsNew`, one tip per app session via a
  module flag, marked seen as soon as it shows) and
  `src/components/FeatureTip.tsx` (one line with ✕: icon and title, a tap
  shows the body and hides it again; Gagan, Dec 2026: the 4-5 line cards
  took too much room. Or a bottom sheet for `big`). Owner side only for now (`useOwner`); a worker-side tip
  needs the worker id. Placed in `WorkForm` (Tell the app, when `tell` is on) and
  `TasksCard` (tasks).
- **"Tell the app" on Add work** (owners; API in root `AGENTS.md`):
  `useWorkTeller()` (`src/lib/useWorkTeller.ts`) reads the farm's switch
  (`useAssistOn()` in `src/lib/useAssistOn.ts`) and returns
  a teller, or null. `owner-add-work.tsx` passes `tell` to `WorkForm`,
  which then shows a "Tell the app" box at the top (`testID tell-box`):
  the manager speaks with the phone keyboard's mic (no speech service of
  ours) or types, taps "Fill the form" (`tell-fill`), and the work lines
  (first one in the pickers, the rest as "This entry" lines, like "Same as
  yesterday"), the note (added to a typed one, never repeated), the day and
  who (a registered worker, or "Other" with the name) are filled in. Ids the
  phone doesn't know are dropped. `tell-note` says what was filled; the
  person checks and saves as usual. Workers' Add work is unchanged.
- **Crop picker on owner forms** (`CropPicker` in `src/components/CropPicker.tsx`,
  used by sale, planting, tree and harvest edit): chips read "भिंडी · Okra"
  (Hindi first, `ChipOption.shown`; `en` stays the accessibility label, so
  tests and screen readers find "Okra"); search box always on top, the usual
  crops first (`ranked`) with the rest behind "All N", and "+ New crop"
  prefilled with the search when nothing matches. Use it for any new crop
  field. `PickChips` (other long lists) shows a search box once "All N" is
  opened (`search={false}` turns that off).
- **Tasks** (API in root `AGENTS.md` → Tasks): their own screen,
  `/tasks` (`src/app/tasks.tsx`, opened from the tasks pill on Today; Gagan,
  Dec 2026: "task eating up space on main screen… tasks are long running,
  can take days or weeks"), showing `TasksCard`
  (`src/components/TasksCard.tsx`) with `showAll` (every open task, no
  section title: the header says Tasks). Data from `useTasks`
  (`src/lib/useTasks.ts`; the tasks come with `GET /today` as `seed`,
  after a change it asks `GET /tasks`; saved copy under
  `reads.tasks.<farmId>`, only for people with `field:write`). No tab.
  On Today they are only the pill (`TasksPill` in
  `src/components/LatestUpdates.tsx`: "6 tasks · 1 late", "Tasks" with
  none open, hidden when `tasks` is null) and lines in Latest updates when
  a task is given or done. Owners (`setup:write`) see
  "Tasks" with "+ Task": a sheet with what to do, "For" (one or more people,
  chips; one Manager is picked already), "Do by" chips (No date / Today /
  Tomorrow / In a week) and optional details; tapping a task shows it
  (`Details`), the pencil edits or deletes, and a done one has "Open
  again". These go straight to the API like Crops. Everyone else with
  `field:write` sees "Your tasks" (only tasks given to them, also during
  "View as Manager") with "+ Task" too, which writes a task for
  themselves (same sheet without "For", button "Add task"; the API makes
  it theirs). The pencil and "Open again" show only where the API's
  `canChange` says so (Owners, or whoever wrote it); "Done" / "Mark done"
  where `canFinish` does (its people, whoever wrote it, or an Owner). Such a task has a "Done"
  chip (and "Mark done" in its sheet): the day (`DateField`, today), a
  photo (`PhotoAdd`, required) and a note; it goes through the owner
  outbox as a `task-done` entry (`PendingTaskDone`, sent by
  `sendTaskDone`; a 404 counts as done) so it works with no signal, and
  the task shows done "· waiting for signal" at once (`withPending`).
  The API sends tasks in display order and marks `mine` and `overdue`;
  the card keeps that order (open ones, a passed day in red, four before
  "Show all" unless `showAll`, then done ones behind "Done (N)" with who and when) and only
  adds what waits on the phone (`withPending`). The photo hint is for the
  form; the API refuses a done with no photo too.
  Tip: `2026-12-tasks` (`field:write`).
- **Weekly trophy** (Gagan, Dec 2026; API in root `AGENTS.md` → Weekly top
  updater; he picked `top-updater/mockups.png` in the project files and
  said "no competition"). `useTopUpdaters` (`src/lib/topUpdaters.ts`,
  `api.topUpdaters`, saved copy under `reads.topUpdaters.<me or farmId>`)
  on the worker home (top of the list) and the owner's Today (above Latest
  updates) feeds `TopUpdatersCard` (`src/components/Trophy.tsx`):
  - The winner (`me`): a full-screen celebration once per week per person
    on that phone (`KEYS.trophySeen.<who>.<Monday>`; never during "View
    as"): light rays turning, a gold medal with 🏆 that pops in and floats
    with a band of light sweeping across, sparkles and falling confetti,
    "शाबाश Raju! 🎉" (worker, Hindi first, English only on an English
    phone) or "Congratulations, Suresh! 🎉" (owner screens, English with
    one Hindi line), a picture and count per kind of entry (`starItems`,
    emoji, counts only, never rupees), 🔊 on worker screens
    (`trophySpeech`) and one big gold button. Then a small shiny strip
    ("Top updater last week ⭐ · 20 entries", `TrophyBadge`) until the
    week's answer changes; tapping it shows the celebration again.
  - An Owner (the API sends winners only to Owners): one line, "Last
    week's top updaters: Raju (worker, 20) · Suresh (manager, 31)".
    Everyone else sees nothing: no "this week's star" for others, no
    ranking or leaderboard wording (Gagan: "no competition").
  - A worker with entries last week and no trophy (`mine`, worker home
    only): a green "your week" card, "शाबाश! पिछले हफ़्ते 3 एंट्री 🙏"
    with a picture and count per kind, 🔊 (`weekSpeech`) and ✕, which
    hides it for that week on that phone (`KEYS.weekSeen.<who>.<Monday>`).
    It is what the Monday message opens.
  - **Monday message** (API: root `AGENTS.md` → Weekly top updater): the
    worker home registers the phone once per sign-in with
    `registerWorkerPush` (`src/lib/push.ts`, `PUT /worker-push`, asks the
    phone's permission the first time; never during "View as"; off on the
    web, `push.web.ts`), keeping the address under `KEYS.workerPush`. Sign
    out calls `forgetWorkerPush` (`DELETE /worker-push/:token`). The
    message opens `/home` through the usual `onNotificationOpen`.
    `expo-notifications` was already in the app, so this ships over the air.
  - Built only from React Native's `Animated` (native driver off on the
    web) and emoji, so no native module: it ships over the air.
- **Task done cheer** (Gagan, Dec 2026: "when someone marks a task done,
  show little animation of success"): once "Mark done" succeeds,
  `TasksCard` shows `SuccessBurst` (`Trophy.tsx`): a green circle pops with
  a ✓ and a ring of gold and green dots, "Done! 👏", for `BURST_MS`
  (1.2 s), in a see-through `Modal` that lets touches pass.
- **Owner records (Sales, Plantings, Trees) work from a copy on the phone**
  (`src/lib/records/`): `store.ts` keeps the server copy from `GET /records`
  plus a queue of changes applied on top, so edits show at once and are sent
  in order when there is signal (local ids are `local:<clientId>`). Screens
  use `useRecords()`; what a person may change comes from `access.ts`
  (`recordsAccess`, `canSee*`), which reads farm permissions via `farmCan`.
  After the first copy it asks only for changes (`GET /records?since=<the
  copy's at>`, merged by `mergeChanges` in `ops.ts`: rows replaced by id,
  `deleted` ids dropped, crops and fields whole); an answer with
  `full: true`, and any fetch a day after the last whole copy
  (`FULL_COPY_MS`, `fullAt`), replaces the copy. Each queued edit keeps the
  `version` of the row it was made over and sends it as `If-Match`; a 409
  (someone changed it) marks the edit refused, fetches the latest, and
  editing it again builds on that.
- **Owners sign in with Google** (Supabase, `src/lib/supabase.ts`,
  `src/lib/owner.tsx`); every Owner, Manager, Admin (`office`) and Viewer
  gets the owner screens. Roles are fixed: `src/lib/permissions.ts` maps
  each role to its abilities (areas `field`, `sales`, `team`, `hours`,
  `setup`; same table as the API's), and screens ask
  `farmCan(owner.farm, '<area>:read|write')`, which goes by the role only
  (never a saved list, never a role name in a screen). The People screen
  picks one role per person; there is no Custom grid. **Worker** is in every
  role picker (`ROLES`, `labelOf`). Inviting as Worker asks which worker
  (`WorkerPick`: tap an existing worker without a Gmail, or type a new
  name; `api.inviteWorker`). Changing a person or invite to Worker saves
  role `worker` (the API moves them to a worker); "Workers with Google"
  lists active workers with a Gmail as cards with Change, and a member role
  there calls `api.setWorkerRole` (invites their Gmail, turns the worker
  off). Switching to or from Worker shows a warning first. `usePeople`
  loads people and workers together; Gmail and PIN are managed on Workers. Worker screens use
  `workerCan(session, ...)` (list from the PIN login). The API checks again, so hiding is for clarity only. After sign-in, call `api.recordLogin` **before** `api.myFarms`:
  recording the login is what turns a pending invite into a membership. Only the publishable key goes in the app, never the service-role key.
- **One sign-in screen** (`start.tsx`): "Sign in with Google" for everyone,
  "Sign in with PIN" below it, which opens the names (`login.tsx`).
  **No farm code for Kovana** (Gagan, Dec 2026): `DEFAULT_FARM`
  (`src/lib/config.ts`, `EXPO_PUBLIC_DEFAULT_FARM`, default `kovana`, `-` =
  off, which brings back "Use farm code and PIN" → `/setup`) is loaded with
  `api.deviceSetup({ farm })` when the phone has no setup ("Loading names…",
  "Try again" without signal), and saved as a `Device` with no `joinCode`.
  `deviceKey(device)` (`src/lib/api.ts`) sends the slug for the default farm
  (also phones set up with Kovana's code before, so a new code never locks
  them out) and the code for any other farm. There is **no visible "other
  farm" option** (Gagan: "there is no other farm"): pressing and holding the
  "Tap your name" heading (`testID` `farm-code-hold`, 0.8 s) clears the
  setup and opens `/setup` (farm code), for App Review's demo farm. Without
  a farm code the API sends no `phoneEnd`; a worker with `sms: true` gets
  "Forgot PIN? Get a code by SMS", types their mobile number, and
  `api.sendCode(key, id, phone)` sends it (the API answers only the saved
  number). The Workers screen's WhatsApp message (`joinMessage(name, code,
  slug)`) leaves the code out for the default farm. The account decides the screens: a farm
  member (Owner/Manager/Admin/Viewer, `OWNER_ROLES`) gets the owner screens; otherwise
  `POST /worker-auth/google` gives a worker login (Gmail added by the owner on
  Workers or People & roles → Worker, or linked "Link Google" on the worker home). Workers keep only
  the worker token, never the Google session. An account that is neither
  (no farm, not a worker) keeps its Google sign-in: `join()` returns
  `{ kind: 'new' }` and `useAfterSignIn` opens **Set up your farm**
  (`new-farm.tsx`): `NOT_AN_OWNER` explains how workers and managers get in,
  then one form (farm name, area with Acres / Hectares (`AreaInput` in
  `src/components/FarmSetup.tsx`), place, state, zones and crops one per
  line (`splitNames`)) → `api.createFarm` (straight to the API) →
  `owner.adopt(farm)` saves it like a sign-in and opens Today. "Not now" /
  Back signs out. It first asks `api.farmSignup` ("Checking…"); when the
  server has closed new farms (`{ open: false }`, production while the iOS
  app is invite-only) it shows only how to get invited and "Back to sign
  in"; if it can't ask, it shows the form (the server still refuses). Google stays optional for
  workers: name + PIN (after a farm code, except on Kovana) must always work. New PINs are 6 digits
  (`validPin`); the Workers list marks old short PINs (`shortPin`) with "old PIN" on the row, and the worker's sheet says to reset it.
  A worker added by Gmail with no PIN (`hasPin: false`) shows "no PIN" on the
  row and **Set PIN** instead of Reset PIN; until then they sign in with
  Google only (a PIN try says so). Such a worker is never a farm member, so
  Google sign-in takes them to their worker home, never to farm setup.
- **Labels are Hindi · English** for workers (Hindi first since Dec 2026:
  Gagan agreed workers read Hindi, so Hindi is the big line and English the
  small one, for whoever helps them). Activity-type and zone names come from
  the API (`name`, `localName`); add both when adding new UI text.
  Each phone picks its language (हिन्दी / English / Both, default Both) with
  `LangChooser` on the name screen and at the bottom of the worker home;
  it's saved under `KEYS.lang` (`src/lib/lang.tsx`). Write worker labels as
  `bi('Save', 'सेव करें')` (one string: "सेव करें · Save" in Both) or
  `biParts(en, hi)` (main = Hindi, second = English in Both), never a
  hard-coded "English · Hindi" string. Accessibility labels of tiles keep
  English first; tests and the e2e script match the English part
  (`includes`, `aria-label*=`), never the start of a label. `Heading`, `Tile`,
  `CheckBox`, `ActivityGrid` and `ZoneChips` already follow it; a screen that calls
  `bi()` itself calls `useLang()` so it redraws when the language changes.
  Owner screens stay English only. The worker's day list (`workerDay`)
  shows work-type names, "Photo update", "Note" and the grade in Hindi
  when the phone is set to Hindi only (`say`: the Hindi name if there is
  one); English and Both keep the short English title.
- **Worker login** (`login.tsx`): names are big tiles with initials; after a
  tap the name list gives way to a big on-screen number pad (`PinPad`, no
  phone keyboard). It shows 6 dots (new PINs are 6 digits, Gagan Dec 2026:
  it used to show 4) and the 6th digit logs in by itself; ✓ logs in an old
  4-5 digit PIN. After a good login the phone remembers that worker's PIN
  length (never the PIN, `src/lib/pinLength.ts`) so the last digit logs in
  by itself; a PIN refused at that length (401) forgets it
  (`forgetPinLength`), since the owner may have set a new 6-digit PIN. Workers each have their own phone,
  so they stay signed in: the worker home has **no Switch / sign-out**
  (Gagan: it led back to the list of everyone's names, where a worker
  could guess a colleague's PIN). **Sign out** sits at the bottom of the
  worker home (asks first, says how many entries are still waiting): it
  clears the login *and* the farm on the phone (`setDevice(null)`), so the
  next person starts at the sign-in screen (PIN or Google), never at
  the name list. Waiting entries stay, marked with that worker, and send
  at their next sign-in. Otherwise a login ends only when the owner resets
  the PIN or turns the worker off (401 → name list). `SessionProvider` renews a
  login with less than `RENEW_WHEN_LEFT_MS` (25 days) left through
  `api.renewLogin` in the background (errors ignored, tried on the next open).
- **Sign-in code by SMS** (Gagan, Dec 2026; API side in `../AGENTS.md`):
  on `login.tsx`, after a worker taps their name, "Forgot PIN? Get a code by
  SMS (••••3210)" shows when `phoneCodesEnabled()` (the
  `EXPO_PUBLIC_FIREBASE_*` settings, `src/lib/config.ts`) and the worker has
  a saved number (`phoneEnd` from device setup). It calls `api.sendCode`,
  then Firebase Phone Auth texts the number the API answered.
  **Web:** `PhoneCodeEntry` (`src/components/PhoneCodeEntry.tsx`) runs
  Firebase's JS SDK inline (`src/lib/phoneCode.web.ts`: invisible
  reCAPTCHA, `signInWithPhoneNumber`, `confirm`, ID token; the `firebase`
  package is imported only then, a lazy chunk, like Supabase).
  **Phones:** Firebase's phone sign-in needs a web page (reCAPTCHA), so
  `codeByBrowser` (`src/lib/phoneCode.ts`) opens the web app's `/phone-code`
  page (`src/app/phone-code.tsx`) in a sign-in window with the number and
  `farmwork://phone-code` in the `#` part (never in server logs); the
  worker types the code there and the page sends Firebase's ID token back
  to `farmwork://phone-code#token=…`. That page sends a token **only** to a
  `farmwork://` address (`APP_RETURN`). No native module, so it ships as
  an over-the-air update. Then `api.codeLogin` gives the usual worker login.
  The PIN stays the main way in. Owners add, change or remove the number
  on Workers (Add mobile / Change mobile).
- **"View as" (Owners only, for testing):** More → View as (`ViewAsCard`,
  `src/components/ViewAs.tsx`, shown when `owner.canViewAs`, i.e. the
  person's real role has `setup:write`): Manager, Admin, Viewer or Worker
  (pick an active worker). It never changes a role. A member role is
  in-memory only: `OwnerProvider` (`viewAs`, `viewAsRole`, `stopViewAs`)
  hands screens `farm` with `role` replaced, so every `farmCan` check,
  tab and badge follows it, while `realRole` and the saved `KEYS.ownerFarm`
  keep the real one (More's "who is signed in" line shows the real role).
  Worker: `viewAsWorker(id)` gets a read-only one-hour login
  (`api.previewWorker`, API refuses its changes) and provides it through
  `PreviewSessionContext` (`src/lib/preview.ts`); `useSession` returns it in
  place of the phone's worker login (its `setSession` / `setDevice` only end
  the preview, never touch the phone's own login; the hook memoizes that
  object, because Home lists `setSession` in its focus effect and a new
  one each render looped it: "Maximum update depth exceeded", Dec 2026.
  Any hook a screen puts in effect dependencies must return stable
  functions), `/` routes to `/home`,
  and the preview ends when the login expires.
  **One manager (optional):** under the chips, "Or see one manager's own
  view (their tasks) ›" lists the farm's Managers (`api.people` with
  `owner.ownToken()`, not yourself); picking one calls
  `viewAsPerson(memberId)` → `api.previewMember` (`POST /people/:id/preview`,
  a read-only one-hour login as them) and opens `/owner`. The Manager chip
  itself stays the generic role view (the default). `viewAs` is then
  `{ role, person: { id, name, token, expiresAt } }`: `owner.token()`
  returns their login, so every owner screen shows exactly their answers,
  while `ownToken()` stays the Owner's (the View as card uses it). Their
  answers differ from the Owner's, so while `peekingAs()` is set
  (`preview.ts`) `storage.ts` neither reads nor writes saved farm copies
  (`farmwork.read*`, `farmwork.today*`, `farmwork.records.*`) and
  `recordsStore` keeps a separate in-memory store; the strip says
  "Viewing as Sita (Manager)", and it ends when the login expires. `ViewAsFrame` (in
  `_layout.tsx`, same tree with or without a preview so navigation never
  resets) shows an amber strip "Viewing as … · nothing is saved" with Exit
  on every screen and gives screens below it a zero top inset.
  **Nothing is saved while previewing** (`previewing()` / `PREVIEW_ONLY`):
  `api.ts` refuses every non-GET call, `enqueue` throws, `syncOutbox` and
  the records store send nothing and `discard` drops nothing (what already
  waits on the phone stays for the real login), worker forms and owner
  forms (`saveOwnerEntry`) answer with the message, records `change()` is
  ignored, `useRecords` doesn't retry, Link Google is refused, and
  `UsageTracker` records nothing (a preview is the Owner looking, not the
  role using the app). Sign-out ends a preview. A new write path must check
  `previewing()` the same way.
- **First-time intro** (Gagan, Dec 2026: "keep it very short"):
  `FirstIntro` (`src/components/FirstIntro.tsx`, mounted in `_layout.tsx`)
  shows three full-screen cards with Skip, Next and Start, once per person
  per phone. Only a real sign-in asks for it: `introAfterSignIn('worker' |
  'owner')` in `login.tsx` (PIN), `useAfterSignIn` (Google, not "Link
  Google") and `new-farm.tsx`; so people already signed in when this
  shipped never see it. State in `KEYS.intro` (`src/lib/intro.ts`:
  `pending` + `seen` list of `worker:<id>` / `owner:<farmId>`); Skip or
  Start calls `finishIntro`. Workers get `WORKER_SLIDES` (Add work, photos,
  no signal / fixing for 24 h) in their language (`biParts`); owner-side
  cards come from `ownerSlides(farm)` by ability, never role name (Today,
  "+ Add" or "Look around" for a Viewer, More; an Admin gets Workers,
  Hours, More). Worker cards have a big picture (`IntroSlide.picture`,
  an emoji in a 180 px circle, Unicode 13 or older) and the header's 🔊
  (`SpeakButton`), which reads the card's Hindi title and text. Never
  shown during "View as". The e2e script taps Skip after the PIN login:
  keep "Skip" in the label (it is "छोड़ें · Skip" in Both). Empty lists teach the next
  step instead ("No harvests yet. Tap “+ Add”, then Harvest…", "No sales yet…",
  "No workers yet… farm code and their PIN"), worded for whether the
  person can add.
- **Owners stay signed in too:** `OwnerProvider` opens on the saved farm and
  name at once and checks Google behind it. No signal (or a slow refresh)
  must never sign anyone out: `ownerAccessToken()` throws `ApiError` status 0
  then, which screens treat as offline; only a session Supabase ended clears
  the owner's data.
- **"No internet" only when it's true.** A call that gets no answer is
  always `ApiError` status 0 (queued entries wait and retry), but its words
  come from `unreachable()` in `api.ts`: in a browser that says it is
  online, "Couldn't reach the farm server…" (`SERVER_UNREACHABLE`);
  otherwise "No internet connection" (`NO_INTERNET`). Sentry hears of it
  (`Unreachable: <METHOD> <path with ids as :id>`, `reportIfRefused`) only
  when it can be a bug: the tab is in front and a plain `no-cors` GET of the
  API's `/v1/health` (no CORS permission needed) still answers within
  `PROBE_TIMEOUT_MS` (5 s), i.e. the server is up but refused the app. A
  browser says "online" on a phone whose connection just dropped or went to
  sleep, so without that check every lost connection became an issue:
  Dec 2026 (Sentry `KOVANA-APP-5/6/7`) an iPhone dropped GET /harvests,
  GET /activities ("Load failed") and a `NetworkError` in the same second. Dec 2026: the API's
  CORS answer refused every edit from the web app for four days while the
  app blamed the internet and nothing reached Sentry. App-use events
  (`api.sendUsage`, `background: true` in `request()`) are the one
  exception: they are kept and sent with the next batch, and a browser cuts
  such background calls off (tab hidden, laptop asleep, page left), so an
  unanswered one is not reported. Dec 2026 (Sentry `KOVANA-APP-4`): Chrome
  on a Mac failed `POST /usage` ("Failed to fetch") while the API answered
  every other call. A real outage still shows through the calls people
  wait on. Screens that change
  something and then reload a list (People, Workers, Crops, Farm setup,
  Documents) go through `saveThenReload` (`src/lib/saveThenReload.ts`):
  they report the change's own result, and a reload that fails afterwards
  only shows the list as stale (tapping again used to add a second
  document). Claude assist messages say "No signal" only for
  `NO_INTERNET`.
- **Saved copies are per key** (`useSaved`): switching period, week or
  grouping shows nothing (or that key's own copy) until its answer comes,
  never the previous choice's numbers, and a late answer for the old key
  stays with it. Two screens never share a key for different shapes: the
  harvest pickers keep active crops under `reads.crops.<farm>`, the Crops
  screen keeps every crop under `reads.allCrops.<farm>`.
- **Outbox discard during a send:** `discard` marks the entry while a
  `runSync` is running, so that run neither sends it nor saves it back.
  A refused (stuck) task "done" is not shown as waiting (`pendingTaskDones`).
- **Fast on a slow phone.** Never make the worker wait on the network or
  GPS: save to the outbox and leave the screen, show saved copies first and
  refresh behind them, and send independent requests together (`Promise.all`).
- Live: https://kovana-farm-app.vercel.app (Vercel project `kovana-farm-app`),
  talking to https://kovana-farm-api.vercel.app.
- **Worker home** (`home.tsx`, logic in `src/lib/workerDay.ts`) shows today's
  hours and kg (sent + waiting), big Add tiles, and each entry marked
  "Sent ✓" or "Waiting for signal". Pull down to send and reload
  (`pullToRefresh(onRefresh, colors.primary)`). The greeting is
  "नमस्ते, <name>" ("Namaste" on a phone set to English).
  **Earlier is one line per entry** (Gagan, Dec 2026 mockups: 4 old
  entries used to fill more than a screen): `EarlierRow` shows the day,
  the work or crop Hindi first (`DayItem.short`: at most two work types,
  then "+N"), under it small the English and where (`shortSub`: "Weeding ·
  Okra Field", "3 kinds of work · 3 fields", "Palak · Medium"), the hours
  or kg, and ✓ sent (a cloud while a fix waits). The first `EARLIER_ROWS`
  (8) show, then "Show more". Tapping a row opens it in place as the full
  card (lines, note, photos) with **Fix** (when it can still be fixed,
  opening `FixSheet`) and **Close**. Today's entries stay full cards.
  **Harvests by others today** (Gagan, Dec 2026: "workers should be able to
  view harvest entries so they can avoid duplicates… not update entries
  made by others"): home also fetches `api.farmHarvests` (`GET
  /v1/harvests/farm`, last 2 farm days, saved as `reads.farmHarvests.<me>`
  for Add harvest's duplicate check) and lists today's ones that aren't
  `mine` (crop, kg, "By <name>") as plain cards with no pencil. A failed
  fetch of it leaves the rest of home working.
  **Workers fix their own entries:** a card saved less than 24 hours ago
  (`DayItem.fixable`, from the view's `createdAt`) or still waiting on the
  phone shows a pencil; tapping opens `FixSheet`. A sent harvest: change kg,
  grade, note, or delete. A work entry: "Delete and add again" (then Add
  work) or delete. A waiting entry is just discarded. Fixes of sent entries
  go through the outbox as `PendingChange` (`delete-work`, `delete-harvest`,
  `fix-harvest`, sent with `api.deleteActivity` / `deleteHarvest` /
  `updateHarvest`; a delete that gets 404 counts as done), and `workerDay`
  applies waiting ones at once (deleted entries drop out, fixed harvests
  show the new kg as waiting). The API allows the same 24-hour window. **Add work is one screen** (Gagan:
  the old 3-step wizard was too many taps): picture tiles for the work,
  field tiles (`ZoneChips`: each zone's picture from `zonePicture` in
  `src/lib/zonePicture.ts` (its main crop, a crop word in its name, else a
  kind of place: forest 🌳, house 🏠, shade net ⛺, boundary 🧱…, else 📍)
  on its own soft colour (`zoneColor`, by id), Hindi name big and English
  small; owner screens keep plain English chips), people × hours steppers, one photo button, then "Note" and
  "More work" links and Save at the bottom. It opens on the usual: the
  field and hours of the last entry saved on the phone (`reads.lastWork`,
  read as it loads, until the worker picks) and 1 person; "Same as
  yesterday" fills the whole form from that entry in one tap (extra lines
  listed above). **Picture check** (`EntryCheck`): "Is this right?" with
  a picture per line, Yes, save / Change. Shown only when an entry looks
  unusual (`workLooksOdd`: 10+ hours each or 10+ people; harvests: the kg
  warning); `CHECK_EVERY_SAVE` in `draft.ts` turns it on for every save.
  **Saved · Undo:** Add work / Add harvest hand the new entry to home
  (`markJustSaved` / `takeJustSaved`, `src/lib/justSaved.ts`, memory only),
  which shows "Saved: … · Undo" (`useSavedNotice`); Undo first syncs, then
  drops the entry if still on the phone or queues `delete-work` /
  `delete-harvest` if it was already sent.
  The form is `src/components/WorkForm.tsx`, shared with the owner's
  `owner-add-work.tsx` (+ Add → Work: pick the day and who did it: Me, a
  worker (`workerId`), or **Other** for a temporary hire who isn't
  registered: one optional name box (empty = "Temp worker"), sent as
  `otherWorker`; how many people goes in the form's People count, so no
  headcount box (the owner wants few fields). Data from `useOwnerWork`,
  whose `add(draft, date, by)` takes a worker id, `{ otherWorker }` or null).
- **Worker names:** a worker added by Gmail is named after the email until
  their first Google sign-in, when the API takes the Google account's name.
  Owners rename workers on Workers (worker sheet → Rename); a worker renames
  themselves on Today → "Change my name" (`src/components/MyName.tsx`,
  `api.renameMe`, straight to the API, then saved in the session).
- **Which app is calling:** every API call carries `X-App-Version`
  (`version` in `app.json`, read through `expo-constants`; also inside OTA
  updates) and `X-App-Platform` (`appHeaders()` in `src/lib/api.ts`). The
  API answers 426 `APP_TOO_OLD` to versions below its `MIN_APP_VERSION`.
  Bump `version` here when the API is about to rely on an app change, ship
  the app, then raise `MIN_APP_VERSION`. Queued changes (outbox, records
  store) treat 426 like 401 or no signal (`ApiError.keepQueued`): they stay
  and go after the update; screens show the "update the app" message.
- **Owner reads never shout about signal:** a retryable failure (no signal,
  5xx) sets `offline` (`src/lib/offline.ts`), the screen keeps its saved
  copy and shows a grey `OfflineLine` ("Offline, will update") and retries
  every 20 s; only real refusals show a red Banner. The farm code is not
  saved on the phone.
- **Data stays current while the app is open** (Gagan, Dec 2026: "does it
  also sync the data with the UI?"): `whileOpen(refresh)`
  (`src/lib/liveRefresh.ts`) fetches again each time the app comes back to
  the screen and every `LIVE_REFRESH_MS` (5 min) while it is on screen,
  never in the background; unchanged answers are body-less 304s (ETags).
  Used by the owner's Today (`useToday`), the records copy (`useRecords`:
  sales, customers, plantings, trees; also sends waiting changes), and,
  only while they are the focused tab (`useFocusEffect`), Harvests, Photos
  and the worker home (which also sends its outbox). A new screen that
  shows farm data others change should use it the same way.
- **Owner list screens** (Sales, Harvests, Plantings) share one
  layout: filters in one sideways row (`Chips row`), a light total card
  (`recordStyles.summary`), rows by day (`byDay`). Trees is grouped by crop
  or field under a dashboard instead (see Owner app layout → Field).
  **Entries use one card, `EntryCard`** (`src/components/records.tsx`;
  Gagan, Dec 2026: "in sales why does it not show who added the entry like
  harvest… same in both places"): harvests, sales and expenses all show
  title, value, then one line from `entryLine`: details (grade, kg…),
  "By <enteredByLabel>", photo count, note. A new entry list uses it too,
  never its own subtitle; `RecordCard` alone is for setup lists
  (customers, plantings, trees).
  **Tapping a row opens it read only; editing is a separate step** (Gagan,
  Dec 2026: opening a harvest went straight into the form and its photos
  sat below it, unseen). Harvests, Sales, Customers and Plantings show the
  record in the bottom sheet (`EditSheet`) as `Details`
  (`src/components/records.tsx`): photos first (`DetailPhotos`, 104 px,
  tap for full screen), then one label · value line per filled-in detail,
  the note, and who added / edited it. People who may change it get a
  pencil (`onEdit`, label "Edit") in the sheet's header next to the X; it
  swaps in the form. The form's Cancel goes back to the view, Save and
  Delete close the sheet. "+" (and `?add=1`) opens an empty form directly.
  A photo kept only as a Google Drive page (AppSheet harvest photos the
  import couldn't copy, `isDriveLink`) is not an image: the view shows a
  "Photo in Google Drive" button that opens it instead of dropping it.
  Don't add fields to the view that the form doesn't have. Every change
  shows "Saved" with Undo (`useSavedNotice`). Owner screens wait for
  `owner.ready` before redirecting, so a reload doesn't bounce. Worker
  screens that redirect (Add work, Add harvest, Photo update, the name /
  PIN screen) wait for the session's `ready` the same way: before that, a
  web reload or "Restart" after an update sent a signed-in worker to the
  farm code screen. `?add=1` on Sales, Plantings and Trees opens the form
  once the role is known (`addSeen`), so a reload or link opens it too.
- Touch targets at least 44px; colours from `src/components/theme.ts`.
- **UI library: React Native Paper** (MD3). `src/components/ui.tsx`,
  `records.tsx` and `ownerNav.tsx` wrap Paper (Button, TextField, Chip,
  Surface, TouchableRipple as `Tap`, FAB, BottomNavigation.Bar); screens use
  these wrappers and Paper's `Text`, not raw `Pressable`/`TextInput`.
  `paperThemes` in `theme.ts` builds a Paper theme from each palette, and
  `<Screen mode>` applies it.
- **Two looks:** worker screens are green (`colors`), owner/manager screens
  are indigo (`ownerColors`) with an amber role chip (`modeBadge`): Manager,
  Admin or Viewer, and the viewed role during "View as". An Owner gets no
  chip (Gagan, Dec 2026: clutter on every screen); their role shows on
  More under their name. On worker screens the header's Home button is a
  house icon only (the logo beside it was dropped as one icon too many);
  owner screens have no house (Gagan, Dec 2026): the Today tab is always
  at the bottom and screens opened on top have Back. Wrap owner
  screens in `<Screen mode="owner">` and pass `badge` to `Header`; shared
  components read the colours with `usePalette()`.
- **Owner app layout** (`src/lib/ownerNav.ts`). The rule, agreed with the
  owner: **what changes every day or season is up front and one tap to add;
  setup data that rarely changes is tucked under More.** Daily / seasonal:
  work hours, harvests, sales, photo updates, tree checks, plantings
  (moved out of Farm setup, Gagan, Dec 2026). Rare: crops, customers,
  workers / PINs, people / roles. Keep new screens on the right side of
  that line. And so a manager never has to remember where things are
  (Gagan, Dec 2026: "too many things… should be easy to find"): **everything
  you add is in the one "+ Add" sheet, the same on every tab; More is only
  for looking things up.** A new kind of entry goes into `addGroups`, never
  into More.
  Five bottom tabs (`<Screen tab=…>`; the More tab's key is `'menu'`, its
  icon, so no new icon name lands in the font):
  - **Today** (`owner.tsx`), one phone screen (Gagan, Dec 2026: "make it
    minimalist, fast"; then "task eating up space on main screen. I want
    latest updates to show first. Tasks are long running"; he picked the
    "Latest updates feed" mockup, `home-tasks/options.png` in the project
    files): the date line with the **tasks pill** at its right (see Tasks;
    opens `/tasks`), then **one row of three tiles with today's numbers**
    (Gagan: "you say today but show data for the week"): Sales today
    (records copy), Harvest today (`day.kg` from the API) and Growing
    (plantings not finished), each with this month under it ("₹… this
    month", "… kg this month") and opening Sales / Harvest / Plantings; no
    7-day chart, no hours tile (Gagan: "worker hours are not that important
    yet"; More → Reports → Hours). Then Needs attention only when something
    does (no "Nothing needs attention" row; "trees due" opens
    `/trees?due=1`; the X on its first row closes it:
    `useAttentionDismissal` in `src/lib/attention.ts` saves each item's
    count under `KEYS.attentionSeen.<farmId>` and keeps it closed on that
    phone until a new kind of item or a higher count shows up; a count that
    drops while closed is remembered lower), then **Latest updates**
    (`LatestUpdates`, `src/components/LatestUpdates.tsx`): the API's
    `updates` as sent (it picks and orders them: sales, harvests, today's
    work as one line, photo updates, tasks given or done; root `AGENTS.md`
    → Today in one request), under one heading per entry day (`byDay`,
    `dayHeading`: Today, Yesterday, then "15 Dec"; Gagan, Dec 2026: every
    line said "17 Dec, 10:53 AM IST"). Each line: a small photo or an icon,
    "Sale · Tomato to Hotel Shree", the time and who (`updateLine`; the
    API's "Unknown" is left out), rupees for a sale. An entry added on a
    later day than it is for (yesterday's harvest saved this morning) says
    "added today 10:53 AM" / "added 17 Dec, 10:53 AM" instead of the time,
    so it never reads as today's next to "Harvest today 0 kg"; no expenses
    on Today (Gagan: the farm is new, managers shouldn't watch spending); tapping opens the sale (`/sales?sale=<id>`),
    Harvest, the Work log, Photos or Tasks (`updatePath`). A saved copy
    from an older API has none: "Nothing new this week yet…". Tip
    `2026-12-latest-updates` (`field:read`) under its title. Then the farm
    review row and planting checks when there are any. The old "Today on
    the farm" card, the Tasks card, "Latest sales" and the photo row are
    gone (their news is in Latest updates). Numbers, tasks and updates
    come from **one request**, `useToday` → `GET /v1/today` (saved under
    `KEYS.today.<farmId>`, shown first, retried every 20 s with no signal);
    the tasks screen gets the tasks as `seed` (`TasksCard seed`,
    `useTasks(seed)`: then it doesn't ask `GET /tasks` itself when it
    opens, only after a change). Sales today, plantings and trees come
    from the records copy.
    **Plantings to check** (`PlantingChecksCard`, under Latest updates, only when
    the API's `plantings` has something and the person may fix plantings;
    rules in root `AGENTS.md` → Planting checks). Drawn like Tasks (Gagan,
    Dec 2026: the first version, full sentences with big buttons, looked
    "very ugly"): a small "Plantings to check" title, then one compact row
    each, crop on top, why underneath, one small chip. "Ridge Gourd ·
    Harvested 4 Dec · not logged" → **+ Add** (`/plantings?add=1&crop=<id>`:
    the form opens with that crop picked). "Coriander · Vegetable Beds ·
    Last harvest 7 Nov" → **Growing?** opens a small sheet ("Coriander:
    still growing?") with an optional **Photo**, **Still growing** and
    **Finished** (records queue updates `{ stillGrowing: true }` /
    `{ status: 'FINISHED' }` with the photo, so they work offline). Tapping
    a row does the same as its chip. `CHECKS_SHOWN` (3) rows, "See all (N)"
    beside the title. Rows the phone already answered, finished or added a
    planting for are hidden until the next Today answer (`checkRows`).
    Keep it this compact: no sentences or big buttons on Today.
    Tip: `2026-12-planting-checks`.
  - **Harvest** (`harvests.tsx`, header "Harvest"): kilograms on the list,
    the totals and Today's tiles have one decimal (`formatKgShort` in
    `src/lib/harvest.ts`, "91.7 kg"); an opened harvest and the forms keep
    two (`formatKg`). The total card lists the top `TOP_CROPS` (3) crops;
    the link under it says how many more ("2 more crops · Best months by
    crop"). The list is one card per day (`GroupCard` in `records.tsx`,
    flat `EntryCard` rows, swipe to delete still works per row) with the
    day's total beside the heading (`dayTotal`: "9 kg · 3 harvests"). Sales
    use the same (`salesDayTotal`: "₹110 · 2 sales"); `entryLine` leaves
    out "By Unknown". Each crop row in the total card opens
    its **Best months** (`/harvest-months?crop=<id>`), and "Best months by
    crop" under it opens the screen on the biggest crop (also More →
    Reports → Best months; `field:read`). `harvest-months.tsx` (Gagan,
    Dec 2026; API in root `AGENTS.md` → Best months per crop): one answer
    for every crop (`useHarvestMonths`, `GET /reports/harvest-months`,
    saved under `reads.harvestMonths.<farmId>`, so it opens offline and
    switching crops needs no request). Gagan chose both layouts:
    **By crop** (default): the chosen crop's twelve months as bars, the
    API's best months dark with their kg and named ("Best: Dec, Nov"), tap
    a bar for its line ("Jul: 24.4 kg · 11 harvests", split by year once
    there are two); under it "All crops", one row each with a 12-cell
    strip (darker = more, best darkest), tap one to chart it. **Grid**:
    every crop × month with its kilograms, tap a row to chart it. With one
    year of records the months before the first harvest are dashed "no
    records yet" (`unrecorded`), never shown as zero. Crop names Hindi
    first (`cropName`). Tip `2026-12-best-months` under the total card.
    **Share a harvest report** (Gagan, Dec 2026; API in root `AGENTS.md`
    → Shareable harvest report): a button on Best months (`field:write`
    only; tip `2026-12-harvest-report` under it) opens
    `harvest-report.tsx`: quick picks (This month, Last month, Last 3
    months (default), This year; `rangePresets` on the farm's calendar) or
    From / To rows that open `CalendarSheet`, "Make report" (never
    disabled, even once the week's reports are used up: the same days with
    the same records answer the saved report for free; anything new gets the
    API's "more from Monday"), a switch "Add the best harvest
    photos" (on by default, shown only when `status.ai`: the API has AI
    pick up to 3 good photos, or none, and the screen then says "No photo
    from these days was good enough to add"), "N of 10 reports left this week"
    (`leftLine`), the API's refusal in a Banner, then the picture
    (`Image`, sized from its own width and height; "A saved report for
    these days. Not counted…" when the API answered `cached`) and **Share**
    (`shareReport` in `src/lib/harvestReport.ts`): the web app shares the
    PNG file with `navigator.share` where the browser can (phones), else
    downloads it; the iPhone app downloads it (`File.downloadFileAsync`,
    cache) and shares the file; the Android app shares the link (React
    Native's `Share` takes only text there; sharing the file would need
    `expo-sharing`, a native module and a new build). Data from
    `useHarvestReport` (straight to the API, not saved on the phone:
    the link is signed and expires). Below, **Saved reports**
    (`GET .../saved`, loaded with the count and again after a new report):
    title, days, kg, photos and the day made; tap opens it again in the
    card above (`open`, a fresh link, so Share works for old reports too),
    "Delete" asks "Delete for good?" before `remove` (`DELETE .../saved/:id`).
    Tap a harvest to see it with its photos
    (read only; Owners and Managers also see a "Farm review" row: the
    crop's one line from the monthly farm review, via `useCropInsights`,
    `GET /v1/farm-review`, saved copy, nothing shown on failure, with a
    "See farm review" link to `farm-review.tsx`). **Swipe a row left for
    Delete** (Gagan, Dec 2026: "make harvest delete easy"; `field:write`
    only, like the pencil): `SwipeToDelete` (`src/components/SwipeToDelete.tsx`,
    React Native's own touch responders, so no new native module, works
    on the web too; a clearly sideways move takes the touch from the list,
    a tap on an open row closes it, screen readers get a "Delete" action).
    Delete hides the row at once with "Harvest deleted · Undo"; the outbox
    delete (`useHarvests().remove`) is queued only once the Undo has gone
    (`UNDO_MS`, `useSwipeDeletes` in `harvests.tsx`), or at once when the
    screen closes, so Undo never has to take back a sent delete; a refused
    one comes back with the reason. The pencil lets Owners and Managers fix it
    (kilograms, day, crop, grade, note, or Delete; only changed
    fields are sent, as a `fix-harvest` outbox entry with the farm id, so it
    works offline and a waiting fix still shows after a reload,
    `pendingHarvestFixes`); a Viewer gets no pencil.
  - **Money** (`sales.tsx`, sales only; the tab and header say "Sales" for
    someone who can't see expenses, e.g. a Viewer; key and route stay `sales`). `/sales?sale=<id>` opens that sale;
    each "Latest sales" row on Today and notifications link there.
    **By month** (Gagan, Jan 2027: "may be a filter"): the period chips on
    Sales are This month · By month · This year · All time; "By month"
    (`SALES_PERIODS` in `SalesAndCustomers.tsx`, not in the shared
    `PERIODS`) shows a second row with every month that has sales, newest
    first (`salesMonths`), opening on the latest one before this month
    (`firstMonth`). The total card, crops and list follow the month. All
    from the records copy, so it works offline.
    **Crop prices** (Gagan, Dec 2026; API in root `AGENTS.md` → Crop
    prices by month): each crop row in the Sales total card shows its ₹/kg
    for the period (`perKg` in `salesTotals`, from sales with kilograms
    only; `perKgLabel`) and opens `/sale-prices?crop=<id>` ("Other goods"
    doesn't); "Prices by month" under the card opens the screen on the
    biggest crop (also More → Reports → Crop prices; `sales:read`).
    `sale-prices.tsx` reuses Best months' layout: twelve ₹/kg bars, the
    API's best months dark with their price ("Best price: Nov"), months
    with under 1 kg sold faint, tap a bar for its line ("Nov: ₹116/kg · 3
    sales · ₹108–120"), then "All crops" with a strip each. One answer for
    every crop (`useSalePrices`, saved under `reads.salePrices.<farmId>`).
    Plain Views, no `react-native-svg` (that would need a new store
    build). Tip `2026-12-crop-prices` under the total card.
    **Sales | Expenses** at the top (`SectionTabs`, `salesSections` in
    `src/lib/records/expenses.ts`), only for Owners and Managers
    (`canSeeExpenses`: `sales:write`; a Viewer sees Sales alone). Expenses
    (`expenses.tsx`, Gagan, Dec 2026; API and the one-time copy of the expense
    sheet in root `AGENTS.md` → Farm expenses; since Dec 17 2026 expenses are
    entered only in the app) has the period chips, "Spent"
    with what is still to pay and the biggest categories, then rows by day;
    a tapped row opens read only (bill first: a Drive-only bill is a "Photo
    in Google Drive" button; "Expense sheet (before Dec 17 2026)" for sheet rows),
    the pencil edits. "+ Expense" (and `/expenses?add=1`) opens
    `ExpenseEditor` (`src/components/ExpenseEditor.tsx`), one screen:
    "Bills and invoices" (`BillAdd`, `src/components/Bills.tsx`; Gagan,
    Dec 2026: "allow to upload file, not just photo… PDF… make it look
    professional"): waiting bills as rows (photo or red PDF tile, file
    name, ✕), then "Add bill or invoice", a sheet with Take a photo ·
    Choose from photos · Upload PDF or file (`pickBillFile`,
    `src/lib/billFile.ts`: `expo-document-picker`, one PDF or photo up to
    15 MB, kept with the waiting photos, its name as `caption`; the outbox
    signs a PDF with `api.signExpenseFile` → `POST /expenses/upload`).
    `expo-document-picker` is a native module: it came with a new store
    build (fingerprint changed), so updates from then on reach only that
    build. Saved PDFs show as invoice cards with "Open"
    (`SavedInvoices`, the phone's viewer or a new tab), photos stay in the
    strip; a row says "PDF invoice" (`invoiceLabel`) and counts only
    photos as photos (`isBillPdf`: the API's `pdf`, else the address).
    Then big ₹ amount, eight category tiles (a sheet-only
    category joins them when fixing such a row), date, note, Paid / To pay.
    Saved through the records queue (`kind: 'expense'`, bills ride on the
    create / update like planting photos), so it works offline. Added from
    "+ Add" → Money → Expense (`/expenses?add=1`; on the Expenses screen
    it opens the form in place). "Download all (spreadsheet)" under the
    list fetches `GET /expenses/export.csv` (`api.expensesCsv`, `raw` text)
    and hands it on with `saveCsv` (`src/lib/download.ts`: a download on
    the web, the share sheet with the file on iPhone, the text on Android).
    `/expenses?expense=<id>` (a notification) opens that expense. Tip:
    `2026-12-expenses` under the switch on Sales. The category keys `fuel`
    and `tools` are also icon names, so `test/iconGlyphs.test.ts` lists them
    in `NOT_ICONS` (with Best months' layout key `grid`).
  - **Field**: Work · Photos · Trees · Plantings (`SectionTabs`), where tree
    checks happen and plantings are kept. **Plantings** (`plantings.tsx`)
    is a Field section (no back arrow); "+ Add" → Planting opens the new-planting form in place.
    Rows are grouped one card per crop (`byCrop`: "Brinjal · 3 plantings",
    plants added up beside it), each row "Vatika · 7 Dec"
    (`plantingTitle`) with plants · seed · method under it and Growing /
    Finished as a plain label (Gagan, Dec 2026: the chip looked like a
    button). "Mark finished" / "Mark growing again" sits in the opened
    planting's sheet and opens a small sheet ("Okra: finished?",
    `StatusChange` in `PlantingEditor.tsx`) with an optional photo and
    Mark finished / Mark growing; the planting form has an optional photo
    too, for a new planting and for any edit (Gagan, Dec 2026: a photo
    option with every planting log). Photos ride on the records queue's
    create and update entries (`UpdateOp.photos`: uploaded by the store
    before the PATCH; edits folded together keep all their photos, and
    photos added while one is being sent go next, never twice: `settle`).
    **Trees** (`trees.tsx`; Gagan found the long flat list too complex, Dec
    2026): a dashboard card first (`TreeDashboard` in
    `src/components/TreeDashboard.tsx`): three tiles, Check due ·
    Unhealthy · Dead, each a filter (tap again or "Show all" to clear;
    `?due=1` opens on Check due), a health bar with counts, and "Latest
    growth photos" (the newest tree-check photos, dated by when the photo
    was taken, `growthPhotos`; tap one to open that tree). Then By crop /
    By field (`Segmented`), search, and one card per crop or field
    (`TreeGroupCard`: "14 trees · 3 due · 1 unhealthy"), closed until
    tapped; a filter, a search or a single group opens them all. Numbers
    come from `treeStats` / `groupTrees` in `src/lib/records/summary.ts`,
    worked out on the phone from the records copy (no extra request).
    **Planted forests** (Gagan, Dec 2026, the Miyawaki forest) come first
    on Trees: one card per zone that has rows in `GET /zone-plants`
    ("Miyawaki Forest · 33 kinds · 1,416 saplings"), from `useZonePlants`
    (`src/lib/useZonePlants.ts`, saved copy under
    `reads.zonePlants.<farmId>`, so it opens with no signal in the forest;
    `plantedZones`, `byLayer`, `growthLine`). Tapping one opens
    `forest/[id].tsx`: the zone's description and totals, a search box
    (Hindi, English, scientific name or use), then the species by layer,
    tallest first (`PLANT_LAYERS` in `farmKinds.ts`, in step with the API),
    "Not identified yet" last; each card reads "खैर · Khair" with the
    English and scientific name under it and the count on the right, and
    tapping it shows the plain facts (one line about it, grown height and
    growth, "Good for", when and from where it was planted). Read only.
  - **More** (`more.tsx`; old `/team` redirects here), for looking things
    up only, never adding (`moreGroups`: Reports · Lists · Farm setup): who is signed in,
    Reports (Best months: `harvest-months.tsx`, see Harvest above; Farm review: `farm-review.tsx`, Owners and Managers, the
    monthly AI review as status lights (good / watch / risk, the word always
    shown beside the colour) and crops grouped by verdict, tap a crop for its
    line, "Full report (PDF)" opens the filed copy; `useFarmReview`, saved
    copy. While a review is new, Today shows one row for it
    (`FarmReviewRow`: headline + dots) until it is opened on that phone
    (`useReviewSeen`); never tasks or tips (Gagan, Dec 2026). More leaves
    Farm review out while the API answers `on: false` and no review was
    ever written. Farm health: `farm-health.tsx`, the weekly AI report from
    the photos via `useFarmHealth`, week chips, read only; when the API
    answers `on: false` it says the weekly report is off instead of
    promising one on Monday; Hours), Farm setup (Owners only (`setup:write`): Farm profile
    (`farm-profile.tsx`: name, area + unit, place, state; a new name goes
    to `owner.adopt` so the header follows; a "This farm" list links to
    the rest of the farm's definition with counts), Zones (`fields.tsx`,
    route `/fields`, formerly "Fields": the named areas inside the farm,
    e.g. Native forest, Food forest; name, Hindi name for workers (left
    empty: the API writes one), description, size in the farm's unit,
    hide / show again; "Fill in Hindi names (N)" asks the API for every
    zone that has none, `POST /v1/zones/hindi`), Infrastructure (`infrastructure.tsx`:
    tubewells, tanks, drip, shade nets…, kind / name / zone, "Fed by" water
    source for irrigation kinds (`IRRIGATION`, `WATER_SOURCES`), working or
    not, details, hide / show again), Documents (`documents.tsx`, Owners
    only: land records, leases, certificates…, a file plus kind, date on
    the document, expiry (flagged within 60 days), zone, item, notes. The
    list keeps the API's order (newest first) and each row starts with
    the date ("19 Oct 2026", or "Added 14 Dec 2026" when the paper's date
    is unknown; always with the year). Tapping one shows only its date,
    the notes as its summary and Open file (Gagan, Dec 2026: "when I click
    I should just see summary of doc"); Edit opens the form and Delete;
    `useFarmDocuments`, never saved on the phone because it carries signed
    links; files picked with `documentFile.ts` (phones: a photo, camera or
    gallery) / `documentFile.web.ts` (web: PDF or photo; phones could now
    use `expo-document-picker` as expense bills do)) and Work types
    (`work-types.tsx`: English + Hindi name, hide / show again), all but
    Documents from `useFarmSetup` (profile, zones, work types and
    infrastructure in one `Promise.all`, saved copy first, straight to the
    API like Crops), and People & roles. Kind labels live in
    `src/lib/farmKinds.ts`, in step with the API's
    `farm-definition/kinds.ts`), Lists (`listSections`: Crops, Buyers
    (`customers.tsx`, titled "Buyers" like the sale form's "+ New buyer";
    route `/customers` kept), Workers), Sign out, Delete my account (a small red `TextLink danger`, not a big
    button; asks once,
    `api.deleteAccount`, then signs out; a farm's only Owner sees why it was
    refused), and App version (which update this phone runs, "Check for
    updates"). Screens opened from More keep the More tab lit and have a back
    arrow to `/more`.
  - **Admin (office)** has no field or sales, so no Today: `ownerTabs` gives
    Workers · Hours · More, `/owner` redirects to `/workers`, those two
    screens light their own tab with no back arrow (`tabFor`), and More
    (`moreGroups`) leaves out what is already a tab. People & roles is
    Owner-only (`setup:write`). `useRecords` loads nothing for an Admin
    (no sales or field), so they never hit a refused `/records`.
  **"+ Add"** (`AddMenu` in `src/components/ownerNav.tsx`) is the same on
  every owner tab: Today, Harvest, Money (Sales and Expenses), Field (Work,
  Photos, Trees, Plantings) and More. It opens a bottom sheet (`AddSheet`,
  an RN `Modal`: "What do you want to add?", a close button, tap the shade
  to close) of big tiles in three groups (`addGroups` in `ownerNav.ts`,
  only what the person may add; no button at all when that is nothing):
  **Every day** Work, Harvest, Photo update · **Money** Sale, Expense ·
  **Plants & trees** Planting, Tree check, Tag a tree. Each tile pushes
  its form (`?add=1` opens it; tree check `/trees?due=1`), except where a
  screen passes `here` to handle it in place (Sales → its new-sale form,
  Expenses → Add expense, Plantings → New planting, Trees → Tag a tree).
  Gagan, Dec 2026: the old floating `FAB.Group` labels were hard to read
  (dark text, no background, on a dark shade) and the + did different
  things on different tabs; keep text on a solid background. Test ids:
  `add-menu` (the button), `add-sheet`, `add-<key>` (tiles). Only list
  screens of rare data (Buyers, Workers, Crops, Zones, Work types,
  Infrastructure, Documents) keep a one-purpose corner `AddFab`.
  Tab switches are instant: `_layout.tsx` gives the screens in
  `TAB_SCREENS` (`ownerNav.ts`: the bottom tabs and Field sections)
  `animation: 'none'` (the owner found the slide on every tab tap too
  much); screens opened on top keep the usual transition.
  The sale form's buyer picker has "+ New buyer" (name, plus optional
  contact number and location, typed in place; added through the records
  queue like any customer, so it works offline, and selected at once; a
  name already on the list picks that buyer) as well as "+ Add “…”" after
  a search. A buyer is three things (Gagan, Dec 2026: "name, contact and
  location"): `name`, `phone` (shown as "Contact" / संपर्क, digits only,
  same check as the API) and `location` ("Location" / जगह), all on the
  API's `customers` already; contact and location stay optional so older
  buyers keep working. The picked buyer's contact · location shows under
  the picker, and an opened sale lists them (from the customer list).
  The buyer chips start with Walk-in and **Market** (a worker took produce
  out to sell; `market: true`, no buyer, see the root AGENTS.md → Market
  sales); lists, Today and an opened sale name the buyer with
  `buyerLabel` (buyer, "Market" or "Walk-in"). `compact` leaves `false`
  out of creates, so an ordinary sale doesn't send `market`.
  Sales and Customers are one component (`src/components/SalesAndCustomers.tsx`,
  `view="sales" | "customers"`); a new customer can still be added from the
  sale form. Tabs, sections and "+ Add" items follow `farmCan`.
  **Inline "+ New crop"** (`NewCropLink` in `src/components/NewCrop.tsx`)
  sits under every owner crop picker (sale, planting, tree, harvest):
  `field:write` only, hidden on worker screens; it posts straight to
  `api.addCrop`, refreshes the records copy and selects the new crop, so the
  Crops screen is rarely needed.
  **Crops** (`crops.tsx`, data from `useCrops`, straight to the API like
  Workers): anyone with `field:read` sees the list (hidden crops apart, each
  row "Used in N records" and the first line of its notes; Viewers see the
  notes in full when they open a crop); `field:write` adds (English name, Hindi name, description, Hindi
  description once there is a description, notes) and edits them all
  ("Save changes"; `CropInput.notes`, empty clears). Hindi left empty is
  filled in by the API from the English (root `AGENTS.md` → Hindi crop
  names) and redone when the English changes and the Hindi box was left as
  it was; what the owner types is kept. Viewers see the description and its
  Hindi. It also renames (every record shows it, they link by id) and removes (the
  API deletes an unused crop, hides one with records; "Show again" brings it
  back). An active crop's sheet also has **Stock on the website**
  (`Segmented`: Automatic / In stock / Out of stock → `CropInput.stockOverride`
  `null` / `AVAILABLE` / `OUT_OF_STOCK`), which kotaearth.com shows through
  the public availability endpoint. Worker and owner pickers pick up changes on their next refresh.
  Owner screens scroll with `OwnerScroll` (not a bare `ScrollView`): once
  scrolled, `AddFab` / `AddMenu` drop their label to a round "+" so they
  don't cover rows (`FabScrollProvider`, set up by `Screen`).
  The header's `SyncDot` shows saved / sending / offline: just a tick when
  all is saved, plus a short word ("2 waiting", "1 not sent", "Offline")
  when not; `SyncBar` appears only when something waits or was refused.
  **Workers** (`workers.tsx`) is one slim row per worker (name, status, PIN
  or Google); tapping opens a bottom sheet with Reset PIN, Gmail and Turn
  off, and "+ Worker" (`AddFab`) opens the add form in a sheet. Owner screens are English only
  (`Heading`, `Field`, `Chips`, `ActivityGrid`, the harvest form's grade
  tiles and the People role chips drop `hi` in owner mode), except crop
  names, which are Hindi first everywhere; worker screens stay
  English · Hindi. The farm code card shows only to roles that may read
  it (`canSeeFarmCode`: `team:write` or `field:write`, never a Viewer),
  and `useWorkers` doesn't ask for it otherwise.
- **Dates and clock times follow the farm (IST), never the phone** (root `AGENTS.md` →
  Dates and time zones). `todayISO()` / `yesterdayISO()` are the farm's day
  (`src/lib/farmTime.ts`: `farmDayOf`, India's fixed +5:30 or `Intl` for
  other zones), set from the signed-in farm's `timezone` by
  `OwnerProvider` / `SessionProvider` (`setFarmZone`). Never take an entry
  day from the phone's calendar (`getDate()` and friends). A timestamp
  shown as a day goes through `formatMomentDay`, never `formatDate`
  (which shows a calendar day as it is); a clock time through
  `formatDateTime`, which shows the farm's clock (India time, even on a
  phone in California: Gagan, Dec 2026, "IST… everywhere") and adds "IST"
  when the phone isn't on the farm's zone (`farmClock`, `farmZoneName`).
  Never read a day or time off the phone's clock (`getHours()`,
  `toLocaleTimeString()`, `Intl` without `timeZone`); the app version line
  on More uses `farmClock` too.
- **Dates on owner forms** (`DateField` in `src/components/records.tsx`):
  ‹ day › arrows, Today / Yesterday chips, and tapping the date opens
  `CalendarSheet` (`src/components/Calendar.tsx`: a plain React Native
  month grid in a Modal, Monday first, no native module so it works on the
  web and over the air); days after today can't be picked.
- **Offline web app (PWA):** `web/sw.js` is the service worker;
  `scripts/build-sw.mjs` (run after `expo export` by `vercel.json`) fills in
  this build's file list and version, and adds a preconnect to the API in
  `index.html`. Opening the app is answered from the saved page, hashed
  files (`/_expo/static`, `/assets`) from any saved copy; API calls are not
  touched. The script at the end of `public/index.html` registers it and,
  when a new deploy has been saved, reloads (if untouched) or shows an
  "Update" button. Plain pages in `public/` (`privacy.html`, the privacy
  policy the stores link to) open as themselves: the service worker leaves
  navigations to `*.html` alone. Hashed files are served `immutable` for a year
  (`vercel.json`); never give a non-hashed file that header. Tests:
  `test/web/sw.test.ts`.
- **Small bundle:** icons come from `FarmIcons` (`src/components/FarmIcons.tsx`),
  a 14 KB subset of Material Community icons; `metro.config.js` hands it to
  Paper too. After using a new icon name run `node scripts/icons.mjs`
  (needs `pip install fonttools`); `test/iconGlyphs.test.ts` names any that
  are missing. Supabase (owners only) is loaded with `import()` on first
  use; keep owner-only libraries out of the startup bundle the same way.
  `node ../scripts/perf/measure.mjs` (or GitHub Actions → "Tools (run by hand)" → performance)
  measures open time on weak 3G.
- **Mobile web:** `Screen` caps the app at `MAX_WIDTH` (640px) and centres it
  on wide screens; `Header` pads for the notch. The house at the top left of every worker
  `Header` is the Home button (`/`, which routes on); owner headers have
  none (the tab bar). A back arrow sits first on screens below a tab or
  home. The Field sections (Work, Photos, Trees, Plantings) all say
  "Field" in the header: the section tabs under it say which. `public/index.html` is the web
  page template (viewport-fit=cover, 100dvh). Text inputs use font size 16+
  so phone browsers don't zoom in.

- **Notifications** (Owners and Managers, phones only; API side in
  `../AGENTS.md` → Push notifications): `src/lib/push.ts` (`push.web.ts`
  turns it all off on the web, so `expo-notifications` stays out of the web
  bundle). `PushSetup` (`src/components/Notifications.tsx`, mounted in
  `_layout.tsx`) registers the phone once an owner with `field:write` or
  `sales:write` is signed in (`getsNotifications`), asking the phone's
  permission the first time, and saves the answer `{ token, harvests, sales, expenses }`
  under `KEYS.push`; offline it just tries again next open. More →
  Notifications (`NotificationSwitches`): a switch per kind ("New harvests",
  "New sales", "Expenses" (added, changed or deleted; `sales:write`), each
  only with that ability; a phone saved before `expenses` existed shows it
  on, as the server does), "Turn on notifications" if not
  asked yet, or "Open phone settings" if refused. Switches are per phone
  (`PUT /push-devices`, straight to the API). Sign-out calls `forgetPush`
  (DELETE on the server while the Google sign-in still works; the phone copy
  is dropped even with no signal). A tapped notification opens its
  `data.url` (`/harvests`, `/sales?sale=<id>`, `/expenses?expense=<id>`, which
  opens that expense) through
  `useOpenFromNotification`; only paths starting with `/` are followed.
  Tests use `test/mocks/expo-notifications.ts` (set in `test/setup.ts`).
  **Credentials (once, on Expo):** iOS needs an Apple Push Notifications key
  on the Expo project *and* an App Store provisioning profile with the Push
  Notifications capability. The CI build can't make either: with the old
  profile it fails with "Provisioning profile … doesn't include the Push
  Notifications capability" (first seen 2026-12-02, build 4). Fix once on a
  Mac: in `worker-app/`, `npx eas-cli@latest build -p ios --profile
  production --auto-submit`, sign in to Apple, and say yes to setting up
  push notifications and to a new provisioning profile; CI builds work
  after that; Android needs Firebase Cloud Messaging V1 (a Firebase
  project for `com.kotafarm.farmwork`, its service-account key uploaded in
  expo.dev → Credentials → Android → FCM V1). Without them the app still
  works; phones just get no notifications. `expo-notifications` is a native
  module, so it needed a new build (fingerprint changed).
- **Crashes:** `_layout.tsx` exports `ErrorBoundary` (`CrashScreen`): a
  crashed screen shows "Something went wrong · कुछ गड़बड़ हो गई" with Try
  again instead of a blank page. `src/lib/errors.ts` sends errors to Sentry
  when `EXPO_PUBLIC_SENTRY_DSN` is set; Sentry is loaded with `import()`
  after start-up (it is not in the startup bundle) and gets no personal data
  (`sendDefaultPii: false`, no screenshots). **Network failures never go to
  Sentry, whatever reported them** (`dropNetworkNoise`, Sentry's
  `beforeSend` in `errors.ts`): an event whose errors are all "no answer"
  in any browser's words (`isNetworkNoise`: Chrome "Failed to fetch",
  Safari "Load failed" / "The network connection was lost.", Firefox
  "NetworkError when attempting…", React Native "Network request failed",
  `NetworkError` / `AbortError` / `TimeoutError` /
  supabase-js `AuthRetryableFetchError`) is dropped, also the unhandled ones
  Sentry catches on its own. The app's own confirmed `Unreachable: …` and
  every other error still go. Fix the whole class in `isNetworkNoise`, never
  one path or wording at a time (Dec 2026: three fixes in a row each
  silenced one issue, `KOVANA-APP-3`, `-4`, then `-5/6/7` came). The DSN (Sentry project
  `kovana-app`) is in `eas.json` (phone builds), `expo.yml` (updates) and is
  set on Vercel by the deploy (web). Use `reportError(e)` for errors
  caught elsewhere that should never happen.
- **App use (Owner insights, `src/lib/usage.ts`):** `<UsageTracker />` in
  `_layout.tsx` names the screen from `useSegments()` (`routeName`:
  `owner-add-work`, `tree/[id]`) and notes each visit with its time on
  screen (a visit ends on the next screen, on sign-out, or when the app goes
  to the background; it starts again on return). Saves, edits and deletes
  are noted centrally, not per button: `enqueue` in `outbox.ts`
  (`entryAction`: `save:work`, `save:photo`, `save:harvest`,
  `edit:harvest`, `delete:work|harvest`, `done:task`) and `RecordsStore.change`
  (`save|edit|delete:<sale|customer|planting|tree|check>`). A new kind of
  save elsewhere should call `trackAction('<verb>:<thing>')`. Events wait in
  `KEYS.usage` (newest `USAGE_KEEP` 500), marked with whose they are
  (`owner:<farmId>` / `worker:<id>`) and sent only with that sign-in, a batch
  a minute and on going to the background (`flushUsage`, `POST /v1/usage`);
  no signal just keeps them, and isn't reported to Sentry. Nothing is noted while nobody is signed in.
  Only fixed names: **never pass typed text or names to `trackAction`.**
  Owners see it on More → People → "App use" (`UsageInsights`, `useUsage`):
  people (last used, days, minutes, saves), most opened screens
  (`SCREEN_LABELS`) and forms opened → saved (`FORMS`, `formUse`). Add a
  label there when adding a screen.

### Tests

- Jest (`jest-expo`) + React Native Testing Library v14: `render`,
  `rerender`, `renderHook` and user events are **async** — always `await` them.
- `<Modal>` in tests (`test/mocks/modal.tsx`, set in `test/setup.ts`)
  shows nothing while closed and calls `onDismiss` once it closes, like
  iOS; `modalDismiss.auto = false` acts as if that never came.
- **Dates that show without a year** ("20 Nov": the app drops the year for
  this year's days) depend on today: a test that expects one calls
  `pinToday()` (`test/mocks/clock.ts`, fakes only `Date`) and puts the
  clock back with `afterEach(() => jest.useRealTimers())`. On Jan 1 2027
  four such tests failed and blocked the deploy.
- Tests in `test/**`, `*.test.ts(x)`. `test/mocks/expo-router.tsx` and
  `test/mocks/session.ts` stand in for navigation and the logged-in session;
  mock `src/lib/api` with `jest.mock` and define the mock functions inside
  the factory.
- **Every screen under every role, with the real sign-in plumbing**
  (`test/app/screens-smoke.test.tsx`, Gagan, Dec 2026, after "View as
  Worker" looped Home in production while every test passed: the screen
  tests mock `useSession` / `useOwner` with fixed objects, so a hook that
  handed out a new function each render could never loop there). It
  mounts each file in `src/app` (found automatically) inside the real
  `SessionProvider` + `OwnerProvider`, as a worker, Owner, Manager, Admin,
  Viewer and the Owner viewing as each of those, as one manager and as a worker, with no
  signal, and fails on any console error, a crash, more than
  `MAX_COMMITS` renders, or a test that never settles (a render loop
  shows as a timeout on that screen). A new screen, role or "View as"
  kind must pass it; add a new role or view to `SCENARIOS`. It can't
  prove a screen shows the right thing: keep the per-screen tests too.
- Don't use `jest.resetAllMocks()` — it wipes the AsyncStorage mock. Reset
  your own mocks instead.
- Coverage below 100% fails CI (`src/lib/types.ts` is excluded: types only).

### Phone apps (iOS and Android)

- Same code, built natively with EAS (Expo project `@gaganmani90/farm-activity-app`,
  id in `app.json`). App id `com.kotafarm.farmwork` on both, name "Kovana Farm",
  deep-link scheme `farmwork`. Icons and splash come from `assets/`
  (`app.json`); the splash is the white sprout on `#1E6A3A`.
- Profiles in `eas.json`: `preview` (Android APK / iOS ad-hoc, channel
  `preview`), `production` (TestFlight and Play internal test, channel
  `production`; build numbers kept by EAS). The public API / Supabase URLs
  and publishable key are in `eas.json` and `.github/workflows/expo.yml`.
- **Over-the-air updates** (`expo-updates`, `runtimeVersion` policy
  `fingerprint`): GitHub Actions "Phone apps" (`expo.yml`) runs
  `npm run check`, then `eas update` (channels `preview` and `production`)
  for every change to `worker-app/` on main, and whenever a Deploy run puts
  the web app live (`app_deployed`), so a deploy that was rolled back and
  shipped by a later push still reaches phones. With the deploy pipeline on, it
  runs from `deploy.yml` after the production deploy and only if the live
  API already has that commit's API code, so phones never get ahead of the
  API (`scripts/ci/needs-deploy.mjs`, `CODE_ONLY`); otherwise it waits for
  the next Deploy that puts the API live. The update job has a time limit
  (`timeout-minutes`: 15 for sending, 25 for the job): a hung `eas update`
  once held every later Deploy in the queue for hours. Expo checks when the
  app opens but (`fallbackToCacheTimeout: 0`, so opening never waits on a
  slow network) only downloads then, so on its own a phone runs a new
  version only from the open after next. So the app keeps itself current in
  the background (`useBackgroundUpdates` in `_layout.tsx`,
  `src/lib/appUpdates.ts`; Gagan, Dec 2026: "why not refresh the app in
  background?"): it checks each time it comes back to the screen and every
  `CHECK_EVERY_MS` (30 min) while open, and a downloaded version **starts by
  itself** only when nobody is in the middle of something: it landed within
  `FRESH_MS` (10 s) of the app opening or coming back from `AWAY_MS`
  (15 min) or more away, or the app comes back after `AWAY_MS` with one
  waiting. A short trip out (camera, a call) never restarts it, so a
  half-filled form is kept; queued entries live in the outbox with a
  `clientId`, so a restart never loses or doubles one. Otherwise
  `UpdateBanner` floats "New version ready · Restart" at the top of every
  screen (a tap restarts). Don't restart while the app is in the
  background (`reloadAsync` there is unreliable on iOS) or on a timer while
  someone uses it. More → App version (`AppVersion`) shows what a phone
  runs ("Update 2 Dec 21:26 · <first 8 of the update id> · production", or
  "Installed version" before any update) with "Check for updates", so
  anyone can tell whether a fix has reached their phone. All of this is off
  on the web app (its service worker updates it) and in development
  (`updatesOn`); tests use `test/mocks/expo-updates.ts`. When no build has
  the commit's native part it also starts `eas build -p android --profile
  preview`; the build page on expo.dev has the install link. An update reaches only builds with
  the same native fingerprint, so native changes need a new build.
- **Google Play:** "Phone apps" → Run workflow → "Also build the Google
  Play file" builds the `.aab` (profile `production`) for the Play Console;
  the first upload and the closed test are by hand (`../docs/STORE.md` →
  Google Play setup). Unless the repo variable `PLAY_AUTO` is `off` (the
  Play service account key went on Expo Dec 11 2026, `../docs/STORE.md` →
  Automatic internal testing), a native part without one also gets an `.aab`, sent to Play's internal testing track (`--auto-submit`,
  `submit.production.android`: track `internal`, `releaseStatus`
  `completed`). Like the Apple key, the Google key lives only on Expo,
  never in GitHub.
- **App Store listing:** `store.config.json` (EAS Metadata) holds the App
  Store text, manual release and App Review notes; GitHub Actions
  "App Store listing" (`app-store-listing.yml`) pushes it with the App Store
  Connect key stored on Expo when it changes on main (never submits). Keep
  it in step with `../docs/STORE.md` → Listing. Screenshots, App Privacy
  answers and the age rating can't go through it (done in App Store Connect).
- **iPhone / TestFlight:** the `ios` job in `expo.yml` runs
  `eas build -p ios --profile production --auto-submit` with `EXPO_TOKEN`
  only: the certificate, profile and App Store Connect API key live on Expo
  (made once on a computer with that same command and an Apple sign-in;
  Gagan chose not to keep Apple keys in GitHub). App Store Connect app
  6841772529 is `submit.production.ios.ascAppId` in `eas.json`. It runs from
  "Run workflow" with "Also build for iPhone", and when no build has the
  commit's native part (credentials made 2026-12-02, App Store Connect key
  role App Manager). Over-the-air updates go to both
  channels, `preview` and `production`. Testers are added in App Store
  Connect → TestFlight (each build lasts 90 days).
- Store settings: iPhone only (`supportsTablet: false`); the microphone
  (voice notes, Dec 2026) is asked for only when a worker taps "Speak a
  note", with the same reason on `expo-audio` and `expo-image-picker`;
  `expo-audio`'s background playback is off. Each permission says why. Store forms, privacy answers and review notes:
  `../docs/STORE.md`. Changing `app.json` changes the native fingerprint, so
  it needs a new build.
- **A build for every runtime** (Dec 17 2026: PR 166 added
  `expo-document-picker`, its Deploy run was cancelled by the next merge,
  so no build was made and every later update went to a runtime no phone
  had). So `expo.yml`'s `changes` job asks Expo, not the push's diff,
  whether a build (not errored or cancelled) exists for this commit's iOS
  and Android fingerprints (`eas fingerprint:generate`, `eas build:list
  --runtime-version`), per platform and profile, and starts the missing
  ones. If phones don't get a merged change, compare the runtime in the
  update's log with the latest build's on expo.dev.
- **Build limit** (Gagan, Dec 2026: releases must fit the Expo plan).
  Updates are free, store builds are not, and Expo only emails when the
  month's credit runs out; it doesn't stop. `scripts/ci/phone-builds.mjs`
  stops instead: `MONTH_UNITS` a billing period (Android 1, iPhone 2, large
  worker double; repo variable `BUILD_UNITS` wins), counting every app on
  the Expo account and failed builds. Past it, or if the usage can't be
  read, no build starts, by hand or not; updates still go out, and the first
  run after the month resets builds what is missing. Release rules:
  - Ship JavaScript changes as updates. Don't build just to refresh.
  - Put native changes (packages with native code, `app.json`, icons, SDK
    or Dependabot bumps of native packages) together in one planned
    release: each costs 4 units for the three builds.
  - **Android builds are off** (Gagan, Dec 2026: no Android users yet).
    Only the iPhone build starts by itself. Repo variable `ANDROID_BUILDS`
    = `on` turns both Android builds back on; the "Run workflow" boxes
    build one by hand.
  - After two failed builds of the same native part it stops: read the
    log and fix the cause before building again.
  - Start builds only with "Phone apps" → Run workflow, never `eas build`
    on a computer: that skips the limit. "Only say which builds would
    start" on a branch shows what merging would cost.
- Owner Google sign-in on phones opens a browser sheet and returns to
  `farmwork://auth-callback`. That address must be in Supabase → Auth → URL
  Configuration → Redirect URLs, or Google sign-in fails on phones.
