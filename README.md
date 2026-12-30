# greencharge

An electric vehicle charging platform with a web application, backend API, and mobile app.

- `backend/` — .NET API and charging services.
- `web/` — Next.js web application.
- `mobile/` — React Native / Expo mobile application.

### Authentication limits and partial mobile loading

Authentication uses two fixed one-minute limits per API instance. Login and
registration share 15 attempts per normalized email, across web/native clients
and IP addresses. Password changes use a separate quota for the authenticated
account. The connection-IP ceiling is 300 requests, allowing independent users
behind the web server's shared egress IP. Configure these with
`EVCHARGING_AuthLimits__AccountAttemptsPerMinute` (1–100) and
`EVCHARGING_AuthLimits__IpRequestsPerMinute` (at least the account limit, up to
10,000); see `backend/.env.example`. Invalid settings fail startup.

Caller-supplied `Forwarded` and `X-Forwarded-For` headers are not trusted.
Rejected requests receive HTTP 429, `rate_limited`, a trace ID and `Retry-After`.
Logout remains available to revoke a session even after a quota is exhausted.
Counters are in memory and reset on restart; multiple API replicas have separate
quotas. A shared limiter would be needed to enforce one deployment-wide quota.

After validating the signed-in driver, mobile loads stations,
notifications and charging sessions independently. History has its own paged
loader while its screen is open. A slow or failed section
does not hold up ready sections. A failed refresh retains that account's last
data with a warning/retry; initial failure does not appear as an empty list.
Stale station data is marked, and stale charging sessions cannot produce an
active-session shortcut. Logout/account changes clear the in-memory cache;
cancelled or previous-account responses cannot replace current data.

Web uses Next.js 15.5.28 with sharp 0.35.5 for the
[October security release](https://nextjs.org/blog/nextjs-security-update-october-14-2026).
The scoped `next.postcss` override selects PostCSS 8.5.30, with patched nanoid
and source-map-js in the lockfile, including the
[PostCSS source-map fix](https://github.com/postcss/postcss/security/advisories/GHSA-fxqj-rqcc-2cmp).
Keep the override until Next's dependency no longer needs it, and rerun
`npm audit`, the web tests, typecheck and production build when updating it.

### Preview on a physical phone

On 2026-12-29, the iPhone reported that Expo Go requires SDK 58. The mobile app
uses Expo SDK 58 and React Native 0.88. Use Node.js 22.13 or later on the 22.x
line, or a version listed in `mobile/package.json`. Expo's default WebSocket
tunnel requires an Expo account signed in to the CLI.
[Expo SDK 58 release notes](https://expo.dev/changelog/sdk-58)

From `mobile/`, run `npm run upgrade:expo-go -- --start` in a terminal with npm
access. The command backs up the dependency files under the ignored `.local/`
directory, aligns dependencies at each SDK through 58, runs TypeScript and mobile
tests, and exports both native platforms. It opens the tunnel after these checks
pass. Compiler temporary files stay under `.local/mobile-build-tmp`.
`npm run upgrade:expo-go -- --plan` prints the steps without running them. If the
upgrade stops, inspect the reported failure before resuming from the installed SDK.

Set `EXPO_PUBLIC_API_BASE_URL` to an API the phone can reach. On subsequent runs,
use `npm run start:tunnel`, keep the terminal open, and scan the QR with the iPhone
camera. The tunnel serves Metro. Use a signed build to verify push delivery.

### Android APK for a colleague

APK delivery is deferred while physical testing continues through Expo Go on iOS.
All mobile changes still apply to both iOS and Android and are checked with both
platform exports. The last EAS attempt created the project and Android keystore,
but uploading stopped because the archive staging directory was inside the source
repository (`EINVAL`). The workflow now passes the system temporary directory
only to EAS and keeps compiler temporary files inside the project. Set
`EVCHARGING_EAS_TEMP_DIR` to an existing external directory if the system temp
location is unsuitable. It resolves junctions/symlinks and rejects paths inside
the repository before any build/install/write. The cloud build has not been
rerun; no signed APK is claimed.

The existing workflow, retained for later use, is run from `mobile/`:

```powershell
npm.cmd run build:apk
```

The command checks TypeScript/tests, installs EAS CLI inside the ignored
`.local/mobile-tools` folder if missing, and creates or links the `evcharging`
project under the selected Expo account. Sign in if prompted, choose the intended
account if several are available, and allow EAS to generate the Android keystore
when asked. No global installation is required.

Initialization uses a small static configuration under `.local/` because EAS
cannot automatically rewrite the app's dynamic configuration. The actual ID
returned by EAS is saved in `mobile/config/eas-project.json`; retain this public
project binding in version control. Subsequent runs reuse it. A conflicting
environment ID or unexpected project slug stops the workflow.

The `preview-ui` profile builds an internal, signed APK against the existing
demo API. It disables push registration/listeners and explains the unavailable
push switch in Settings, without changing the account's saved preference. The
regular `preview` and `production` profiles retain their Firebase/push setup.
This UI build does not validate real-charger behavior or store readiness.

After the Android export check, EAS uploads the required mobile/shared source
and builds the APK. `.easignore` excludes local settings, dependencies, signing
files, Git history and unrelated backend/web folders. The command waits for EAS
and prints its actual installation/download link on success. Send that link or
the downloaded APK to the colleague; the installed app needs network access to
the API, but no Expo Go, Metro tunnel or running laptop. See the
[official APK installation guide](https://docs.expo.dev/build-reference/apk/).

`npm.cmd run build:apk -- --plan` prints the workflow without changes. No store
submission, commit or push is performed. Future cloud steps require a terminal
with npm/Expo connectivity and the project's signing credentials.

### Complete driver history and mobile CI

Web and iOS/Android history screens use `GET /api/v1/driver/history/search`.
Filtering and totals cover all of the authenticated driver's eligible history,
including archived stations. The server applies the test-mode visibility rule,
station, energy, currency and completion-date filters before paging. Page size
defaults to 8 (maximum 100); sorting uses completion time and ID for stable ties.
Costs remain separate for each currency. Summary, chart and list share one
repeatable-read PostgreSQL snapshot within a request.

Parameters are `period=7d|30d|6m|custom`, `from`, `until`, `stationId`,
`energy=all|small|medium|large`, `currency`, `page`, `pageSize` and optional
`bucket` (the selected chart bucket's start date). Dates are inclusive calendar
days in Europe/Tirane, including DST. Presets end at the latest completion;
custom dates can reach older history. Charts use bounded SQL aggregates, with
at most 62 buckets even for long ranges. The original `/driver/history` array
remains for older clients and the web map's explicitly labelled recent-session
preview; it is not the source of full-history totals.

Changing filters/pages cancels the old request and hides its results immediately.
A failed refresh of the same query retains its previous result with a warning
and retry. Account changes discard previous-account data. Mobile requests history
only while that screen is mounted and pauses reads in the background.

GitHub Actions now verifies mobile in a separate job: locked `npm ci`, TypeScript,
unit/component tests and Expo exports for both iOS and Android. Platform bundles
are retained for seven days. These are Hermes bundles, not signed app packages;
the workflow does not submit to stores. CI itself runs only after the workflow is
published. Production preflight still requires the configured HTTPS API, real
privacy/deletion pages, Firebase for Android push and Apple signing/APNs for iOS.

### Station map, navigation and notification dates

The Stations screen opens on the map. Use Map/List to switch views. The toolbar
includes QR scanning on supported devices. Search matches station, address,
city, code or connector type. City, availability and charger-rating filters
stay applied across views. Tap a marker or list row for a native sheet with
station details, tariff, navigation and individual connector choices. Opening
charging enters the existing session screen.
The iPhone app uses Apple Maps through the local MapKit module for station
maps and the location picker. The station toolbar floats over the map so
the map can fill the height of the screen content. Apple Maps uses its own
gestures and attribution. To see it, install an iOS build that includes the
MapKit module. Expo Go and older iOS binaries use the tile map fallback.
Android uses the web's OpenStreetMap tiles and shared projection math, with
dragging, pinch/zoom controls, visible attribution and the station list as a
fallback. Only visible tiles are requested in the tile map. MapKit and the
existing tile map require no Google Maps API key. See the
[OpenStreetMap tile policy](https://operations.osmfoundation.org/policies/tiles/).

On first opening the map, `expo-location` requests foreground location permission
and takes one balanced-accuracy fix. This module is also used in published native
builds. The camera starts around the driver when the nearest charger fits; otherwise
it includes both the driver and that charger, even when the driver is abroad.
The blue dot marks the location read at opening. Permission denial, disabled location
services, errors or a 12-second fix timeout leave the station map usable.
The location fix stays on the device for the opening marker. The map provider
receives requests for the viewed area. Update the approved privacy copy to
describe Apple Maps on iOS before distributing a build with MapKit.
The iOS usage text and Android foreground permissions are configured explicitly;
background location/service permissions remain disabled.

Automatic focus happens once per signed-in app session. A delayed location fix
cannot move the camera after any map interaction. Returning from charging,
switching between Map and List, station refreshes and filter changes preserve
the chosen camera. The fit button frames the visible stations and the opening location.
Restarting the app or signing out clears this in-memory state.

Panning in the OpenStreetMap view translates a shared tile/marker layer through Animated. Small moves
within the loaded tile grid do not rebuild the React tree. New visible tiles are
prepared at most once per animation frame. Page-coordinate deltas avoid a jump when
map measurement arrives late, and switching between one and two fingers rebases
from the latest camera. Pinch remains continuous and anchored under the fingers.
Cached tiles scale between integer URL levels; Android tile fade-in is disabled.
Release/cancel retains the final view and restores page scrolling. Web retains its
existing default zoom limits. These changes do not establish a measured device FPS.

Mobile markers use stronger green/blue/orange/red/purple status colors, a separate
gray unknown status and distinct symbols. Stale status remains visibly historical.
Both web and mobile keep remaining-time labels off the map to avoid overlapping
pins. Selecting a charging station shows its public remaining-time estimate in the
details sheet. Web/native share forecast
expiry rules. Stale, missing or expired estimates show a waiting message, never an
invented countdown or another driver's private charging data. The connector number
and estimate source are shown; completing a charge does not guarantee a free connector.

The role-based navigation stays inside the safe area and the normal layout,
including when an active-session shortcut is visible. The bell counts new arrivals
since the current login. The API has no persistent unread state.

Earlier OpenStreetMap validation included mobile/web TypeScript, 97 mobile tests, 37 focused web tests, native
permission introspection and Hermes exports for both platforms passed. Native APIs
are mocked in automated tests; physical Android gestures and the final location
permission flow still need device testing. iPhone screenshots were supplied during
iteration; the final visual changes still need confirmation on the phone.

Settings now contains Google Maps / Apple Maps preference, saved on this phone
using the existing storage module; Google Maps matches the web's default. The
explicit Open in Maps action uses the saved choice and exact station coordinates.
Google Maps falls back to its website if its app is unavailable.
The map and preference must still be exercised on both physical platforms.

Notifications are newest first, grouped and filterable by the Albanian calendar
day, with eight cards per page. Times use `Europe/Tirane` and the 24-hour clock,
including daylight-saving changes. Charging start timestamps also use 24 hours.

### Mobile charging progress

iOS and Android share a charging card with an accessible battery meter when a
valid level is available. Otherwise, energy delivered is the main metric. The
card also shows power, cost, duration and ETA when the API provides the data. The layout wraps on narrow screens and larger text. A short station header identifies the current charger, connector and tariff. Back navigation uses
a compact arrow/text control with a 44-point minimum touch height. The visual hierarchy
draws on the existing web screen and [ChargePoint's app examples](https://www.chargepoint.com/drivers/mobile).

The remaining-time calculation and explanations are shared with web. The API
already supplies profile capacity, reported battery percentage, total power and
their freshness deadlines. Missing profile capacity offers an action to open the
profile. Pauses, faults, stale data, missing readings and partial phase power do
not produce a numeric estimate. New readings update the estimate; elapsed time
alone does not invent battery progress. A completed charge keeps its last reported
percentage, without forcing 100%, and no longer shows an ETA. A disputed final
meter reading does not show a confirmed final cost.

Web and mobile keep the last valid battery percentage visible when it expires or
the charger disconnects, with a gray progress bar and an awaiting-update label.
The last session reading uses Albania's 24-hour clock; it is not presented as the
timestamp of the battery sample specifically. Current power and ETA remain
unavailable while disconnected. Session time includes pauses and disconnected
waiting until the device confirms the stop; a ticking duration does not imply
that energy is still transferring.

Open sessions appear above the mobile tabs with their exact connectors. A paused,
disconnected or stale session stays reachable with a status-appropriate label.
The shortcut hides on the same connector and disappears when the charging screen
confirms completion. Foreground polling also refreshes immediately on resume.
Changing the signed-in account clears the previous account's session data.

Validation: mobile/web TypeScript, 82 mobile tests, 32 focused web charging tests,
and both Hermes exports passed. Native UI tests use simulated platform modules;
Android physical-device testing is still outstanding. No APK build, store upload,
backend migration or new package is part of this update.

### Requested iOS Live Activity (not implemented)

The requested Dynamic Island display would show an approximate remaining time
from the same validated charging estimate, with battery level in the expanded
presentation and a tap opening the correct charging connector. Unknown or stale
measurements must not produce an invented countdown. Completion must end the
activity; pauses/disconnections must remove the active charging presentation.

[Expo SDK 57 Widgets](https://docs.expo.dev/versions/v57.0.0/sdk/widgets/) supports
Live Activities, but not inside Expo Go. Testing on the iPhone through the current
EAS workflow requires a signed development build and an Apple Developer account,
which is not yet available. Reliable updates and ending while the app is in the
background also require an authenticated, per-session ActivityKit token lifecycle
and [server updates through APNs](https://developer.apple.com/documentation/ActivityKit/starting-and-updating-live-activities-with-activitykit-push-notifications).
The current foreground polling and ordinary Expo notifications do not implement
that lifecycle. No widget dependency, native extension, APNs endpoint or background
Live Activity support has been added or validated in this change. This feature
remains pending; the current iOS/Android in-app experience stays testable in Expo Go.

The project is under active development.

See [CHANGELOG.md](CHANGELOG.md) for the change history.

## Mobile appearance and language

GreenCharge opens in Albanian on a fresh install and uses the account language
after sign-in. **Llogaria** opens profile, password, privacy and logout directly;
vehicle and self-service deletion are available to drivers. **Gjuha**, **Pamja**
and **Navigimi** open a picker from the same screen, and the push preference
is an inline switch. Google Maps uses a native app URL with a web fallback;
Apple Maps uses the system link on iOS and the web on Android.

**Pamja** offers a light theme, a dark theme and **Auto**. The phone stores this
choice locally. Auto releases the
native appearance override and applies device changes without restarting the
app. iOS uses automatic appearance in the Expo configuration. The Android
config plugin sets the AppCompat DayNight theme and the activity handles
`uiMode` changes.

## Native mobile workflow and web parity

| Role | Native screens and permissions |
| --- | --- |
| Driver | Station map and list, search and filters, connector details, QR labels, charging and live readings, personal history and charts, notifications, profile, vehicle, preferences, password and account deletion. The automatic simulator is visible only on authorized demo stations. |
| Admin | Dashboard and analytics, scoped station and device management, location directory, session and map monitoring, tariffs and audit history, notifications and account settings. Charging monitor controls remain read-only. |
| Superadmin | Admin screens plus location editing, driver card management, device assignment, administrator accounts and permissions, and live and stored application logs. |

One sign-in uses the role from the API. Admin and Superadmin open the operator
screens in the mobile app. The operator map and its live stream use the same
station and location grants as the station monitor. An Admin without grants
gets an empty map. Superadmin sees every active station available in the
current environment. Like the web, driver and operator mobile screens subscribe
to the server-sent event streams
(`/driver/stations/events`, `/admin/events`, `/admin/map/events`) while in the
foreground and refetch authorized data when a change arrives. One stream per
channel is shared, it closes in the background and reconnects after the server's
55-second cap. Polling remains the fallback. A 401 signs the session out; a 403
stops only that stream.
The current backend has one role per account and no password-recovery endpoint.
Public legal pages and turn-by-turn directions still open externally.

iOS QR uses VisionKit on compatible devices. Android keeps Google Code Scanner.
Both require the corresponding GreenCharge native module, so Expo Go does not
exercise the scanner. Use a signed-in test account and a non-production charger
or simulator to verify QR, connection and start/stop. The simulator uses the API
origin for its WebSocket. The web deployment can configure a separate simulator
origin.

## Store readiness

The web app provides `/privacy` and `/account-deletion`. To publish the privacy
policy, configure the following web runtime variables with client-approved values:

```text
EVCHARGING_PRIVACY_OPERATOR=
EVCHARGING_PRIVACY_CONTACT_EMAIL=
EVCHARGING_PRIVACY_RETENTION=
```

Use the client's legal name, monitored privacy email, and approved retention and
deletion disclosure. Drivers can delete their account from mobile Account or
by signing in at `/account-deletion` in the browser. The current password and
confirmation are required. An active charge must finish first. The operation
removes credentials, sessions, devices and notifications. Charging history
retains the station, times, energy, tariff and cost with no driver reference.
Admin accounts are managed by the operator. Web and mobile registration require
an unchecked privacy consent checkbox and offer a separate link to the policy.
The API records the submitted policy revision, account and timestamp in the
registration audit. Login does not ask for consent. Older clients can still
register directly through the API without a policy revision, and those audits
carry no inferred acceptance. Keep the revision in the web and mobile forms
in sync with the version accepted by the API when publishing a policy update.

After verifying both deployed pages, configure their public HTTPS URLs in the
mobile build environment:

```text
EXPO_PUBLIC_PRIVACY_URL=
EXPO_PUBLIC_ACCOUNT_DELETION_URL=
```

Use public HTTPS pages without user identifiers, tokens or credentials. Privacy
is accessible before login and in Account. Registration requires acceptance, with
an independent link to the policy. Update the API and mobile revision together
when the published policy changes. The current revision is `47ab986`.
The in-app deletion flow is under **Account → Privacy and security → Delete account** and asks for the
current password and confirmation. Keep `/account-deletion` as the public web
deletion URL and verify both flows with separate test accounts. Production configuration
rejects missing/invalid pages; internal preview builds remain available for hardware
testing. These checks validate configuration, not the live page or the outcome
of store review.

From `mobile`, run `npm run check:store:ios` and
`npm run check:store:android` before submission. Existing API HTTPS, Expo project
and Android Firebase checks also apply. The normal `check:ios` / `check:android`
commands continue to support internal preview.

Before submission, the release owner must complete:

- Client-approved privacy page and actual account/data deletion workflow, reachable
  both from the app and the Google Play listing. Declare retained data and timing.
  See [Apple account deletion](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion)
  and [Google Play account deletion](https://support.google.com/googleplay/android-developer/answer/13327111?hl=en).
- App Store App Privacy / Google Play Data safety disclosures matching the actual
  build, backend and SDKs: account/contact/vehicle information, charging history,
  push tokens and diagnostics as applicable. Verify the final native permissions
  and SDK privacy manifests; configuration source alone does not prove the binary.
- A working reviewer Driver account, reachable backend and clear instructions for
  the card/charger flow. For hardware-dependent review prepare a video showing
  the app on a physical device interacting with the charger; do not silently turn
  on global production TestMode to imitate real charging. See
  [Apple review information](https://developer.apple.com/help/app-review/before-submitting-for-review/complete-review).
- Signed iOS/Android builds, store identifiers and credentials, current platform
  submission requirements, and real-device tests: registration/login/logout,
  large text/VoiceOver/TalkBack, keyboard and Back, connection loss/recovery,
  notifications allowed/declined, own-versus-other-user data, and charging history.
  Test iPad too while `supportsTablet` remains enabled.
- Verify the newly implemented mobile map on physical devices: filtering,
  dragging/pinching, station taps, saved Google/Apple preference and unavailable
  external apps/tiles. Test QR starts on the Android build with the physical
  charger as described below. Payments remain outside the app.

### GreenCharge iOS releases

The installed app displays **Green Charge** below its icon. Set this label
with `name` in `mobile/app.config.ts` and install a new native build to see it.

For an iOS release, use the existing Expo project and EAS production profile.
The explicit App ID and iOS bundle identifier are `al.evcharging.mobile`.
Enable **Push Notifications** for the App ID; leave unrelated capabilities off.
The current App Store Connect record is named **GreenCharge Albania** because
**GreenCharge** was already in use, and its internal SKU is
`greencharge-ios-001`. The App Store version must match `mobile/package.json`,
which supplies the Expo app version through `mobile/app.config.ts`; do not
assume the default App Store Connect version `1.0` matches the binary. EAS
manages the iOS build number remotely for the production profile.
On the iOS version page, edit the **Version** field under **Product Page
Information** (below the Support URL and Marketing URL) and save it to match
the app version before attaching the build.

#### Evidence for App Review

- Test the submitted build on a physical iPhone and iPad. Record the screen
  from launch on the latest supported OS. Show registration, sign-in, the
  station map and connector, charging progress, history and account deletion.
  Use a disposable account for deletion. Capture App Store screenshots from
  the running app, prioritizing map, connector, charging and history screens.
- Use a separate, working Driver demo account with sample charging history on
  the API used by the submitted build. Describe the native roles reviewers can
  access and provide test credentials for each relevant role in App Review Information. Keep credentials out of the repo.
- Document the physical equipment needed to start and stop a live charge. If
  the reviewer needs the charger to exercise the flow, add companion footage
  showing the iPhone interacting with the real equipment. [Review information](https://developer.apple.com/help/app-review/before-submitting-for-review/complete-review/)
- Reply in the existing App Review thread and copy the details to **App Review
  Information → Notes**. Include the public EV driver audience, operating area
  and supported languages, the steps and services used by the submitted build,
  and any applicable rights documentation. GreenCharge shows calculated session
  costs and currently offers no Apple In-App Purchases.

Use this draft for the App Review reply and **App Review Information → Notes**.
Before sending it, add the working Driver demo credentials privately in App
Store Connect, make sure that account can sign in to the submitted build and
has charging history, and attach the physical-device recording. Do not put
credentials in this repository. If reviewers need to test a live charge, give
them access to a compatible GreenCharge charger and vehicle, or make sure the
recording demonstrates the live flow. Attach any applicable operator
authorization documents separately.

> GreenCharge Albania helps electric vehicle drivers find GreenCharge stations
> in Albania, check connector availability, and follow their own charging
> sessions and history. The interface is available in Albanian and English.
> The app has no region-specific feature variants; station availability depends
> on the GreenCharge network in Albania.
>
> Sign in using the Driver demo credentials entered in App Review Information;
> no sample files are required. Open **Stations**, select an available station
> and connector, then select **Start charging** with a compatible vehicle
> connected to an available GreenCharge charger. The session shows available
> battery readings, power, energy and estimated cost. Drag **Slide to stop
> charging** to request a stop. Open **History** to review charging records.
> To demonstrate account deletion, register a disposable account, then open
> **Account → Settings → Privacy and account → Delete account**, enter its
> current password and confirm. Finish any active charge before deleting the
> account; keep the reviewer demo account intact.
>
> The GreenCharge API provides authentication, station data and charging
> records. A build with the MapKit module displays Apple Maps in the iOS app,
> Apple Maps or Google Maps for directions, and Expo Push Notifications for
> optional updates when enabled. The charging backend communicates with
> compatible hardware using OCPP. The app does not offer In-App Purchases and
> does not collect payment; displayed charging costs are informational.
>
> A physical-device screen recording is attached to this reply. Live charging
> requires a compatible vehicle and charger on the GreenCharge network.
> Provide any applicable
> documentation authorizing the GreenCharge charging service as a separate
> attachment.

#### iOS production build numbers

Before starting a release build, check the latest iOS production build in EAS
and the uploads for that version in App Store Connect. Start one build per
release attempt and check its status before retrying. EAS increments the remote
build number, so a canceled or failed attempt may leave a gap among uploads.
Keep the counter moving forward and record each attempt once EAS assigns its
number, including attempts that fail or never reach Apple. Update the status
after checking the relevant dashboard.

| Date | Version (build) | EAS build | App Store Connect |
| --- | --- | --- | --- |
| 2026-12-28 | `0.1.3 (8)` | [Succeeded, based on commit `d59ee05` with local changes](https://expo.dev/accounts/marin98/projects/evcharging/builds/00881206-c37e-45bd-8c26-90e777504e67) | [Processed in TestFlight](https://appstoreconnect.apple.com/teams/55904be0-4b1f-4111-886b-44556bbeb1d5/apps/6850154321/testflight/ios/bbe91300-6f6b-43a5-87ff-972bb48deb39). Team (Expo) is assigned. GreenCharge Beta is waiting for review as of 2026-12-29. |
| 2026-12-28 | `0.1.2 (7)` | [Succeeded, commit `51fad47`](https://expo.dev/accounts/marin98/projects/evcharging/builds/005b11ca-1570-45f1-84d8-a5d893d9096a) | [Available to Team (Expo) in TestFlight](https://appstoreconnect.apple.com/teams/55904be0-4b1f-4111-886b-44556bbeb1d5/apps/6850154321/testflight/ios/eadb21f8-814f-4105-bac7-4ec03e572510). Apple emailed the `ITMS-90725` SDK warning. |
| 2026-12-22 | `0.1.2 (6)` | [Canceled](https://expo.dev/accounts/marin98/projects/evcharging/builds/4a13294f-386d-40b7-ba80-ffd1101babea) | No upload listed. |
| 2026-12-22 | `0.1.2 (5)` | [Succeeded, commit `3182676`](https://expo.dev/accounts/marin98/projects/evcharging/builds/8d893085-ce2e-4115-a5bd-cc381af84c18) | Validation failed with `ITMS-90683`. |
| 2026-12-21 | `0.1.2 (4)` | [Succeeded](https://expo.dev/accounts/marin98/projects/evcharging/builds/8796b4b5-84aa-47ed-9277-a994f7edcd5a) | Upload validation failed. |
| 2026-12-21 | `0.1.2 (3)` | [Succeeded](https://expo.dev/accounts/marin98/projects/evcharging/builds/c285e6ad-6d2b-4c3e-9c54-03af4088c07a) | Upload validation failed. |

The next expected iOS production build number is `9` if EAS has not allocated
another number.

The phone images in `.local/play-store` are internal mockups with demo map/data.
Use screenshots of the running app on the App Store. For internal presentation,
generate matching portrait artwork for iPhone Dynamic Island
medium display (1206 × 2622 px) and iPad 13-inch (2064 × 2752 px) with:

```powershell
.\mobile\scripts\generate-ios-store-screenshots.ps1
.\mobile\scripts\generate-ios-store-screenshots.ps1 -Device iPad
```

The PNGs are written to the ignored `.local/app-store` folder. The iPad files
use `-ipad-13-` in their names and keep the content centered without stretching
the mobile illustrations. They retain the
Albanian UI copy, so add an Albanian App Store localization before uploading
them; do not use them as English (U.K.) screenshots. Check the artwork against
the final iOS app before submission.

From the repository root in Windows PowerShell, check the production
configuration and start a signed iOS build:

```powershell
Set-Location .\mobile
npm.cmd run check:store:ios
npx.cmd --yes eas-cli build --platform ios --profile production
```

In the EAS prompts, sign in to the Apple Developer account and complete
two-factor authentication. Allow EAS to create and manage the distribution
certificate and provisioning profile (**Yes**); answering **No** to certificate
creation switches to manual `.p12` credentials. Set up push notifications and
reuse an existing Apple Push key only when its Team ID matches the Apple
Developer team for this app. If no key for that team is available, add a new
one; do not select a key belonging to another team.

After EAS reports **Build finished**, upload the build to App Store Connect:

```powershell
npx.cmd --yes eas-cli submit --platform ios --latest
```

The `production` submit profile in `mobile/eas.json` uses the numeric Apple ID
from App Store Connect (**General → App Information → Apple ID**), not the
bundle identifier. Keep App Store Connect API private keys in EAS-managed
credentials; do not add them to the repository.
The manual TestFlight workflow is `mobile/.eas/workflows/submit-ios.yaml`; it
accepts the existing EAS build ID. Its `EXPO_DEBUG` setting is temporary
diagnostic logging and should be removed after resolving submission config.

Then select the uploaded build for the matching iOS version in App Store Connect.
Keep `expo-location`'s `motionUsagePermission` configured so the generated
`Info.plist` contains `NSMotionUsageDescription`. The dependency includes
Core Motion APIs even though GreenCharge only requests foreground location.
For Apple validation error `ITMS-90683`, generate a new production build
after correcting the native configuration and submit that build's ID.
Complete the product-page details, screenshots, App Privacy, age rating and
review information before using **Add for Review**. Uploading the binary does not
submit the app for review.

### GreenCharge Android releases

The EAS `production` build profile produces a signed AAB for
`al.evcharging.mobile`. EAS Submit uploads the AAB directly to
**Play Console → Closed testing → Alpha** as a draft release. Finish the draft
in Play Console and send it for review from **Publishing overview** when ready.

For one-time setup, enable the Google Play Android Developer API, grant a Google
service account permission for testing releases for GreenCharge in Play
Console, and assign its JSON key in Expo under **Credentials → Android →
al.evcharging.mobile → Google service account key for Expo Submit**. See
[Expo's Google Play credential setup](https://docs.expo.dev/submit/android/#prerequisites).

From the repository root in Windows PowerShell, check the mobile configuration:

```powershell
Set-Location .\mobile
npm.cmd run check:store:android
```

After the configuration check passes, start the build from the same directory:

```powershell
npx.cmd --yes eas-cli build --platform android --profile production
```

The app version is set in `mobile/package.json`. EAS manages the Android
`versionCode` remotely and increments it for this profile. To upload an existing
**Succeeded** Android Play Store build, copy the ID after `/builds/` in the
Expo URL. Replace `EXPO_BUILD_ID` with that ID:

```powershell
npx.cmd --yes eas-cli submit --platform android --profile production --id EXPO_BUILD_ID
```

To build and upload in one step, run:

```powershell
npx.cmd --yes eas-cli build --platform android --profile production --auto-submit
```

Once the workflow file is pushed to GitHub, you can also open **Expo → Workflows
→ EAS Submit — Android → Run workflow** and enter the ID of the existing Android
production build. Use one upload method per build and check **Expo →
Submissions** for its result. Confirm the version and `versionCode` in the Alpha
draft in Play Console.

If Codex PowerShell reports `ENOTFOUND api.expo.dev` before giving you a build
ID, retry from the laptop's regular PowerShell terminal.

## Hosting migration: Render to Hetzner

**Status:** planned, not performed. Nisim me një Hetzner Cloud VPS të ri ku
web-i, API-ja .NET dhe PostgreSQL punojnë në Docker Compose. Backup-et duhet
të ruhen jashtë VPS-it. Render mbetet aktiv dhe burimi autoritativ i të dhënave
derisa rikthimi i databazës dhe kontrollet e HTTPS, hyrjes, mobile dhe OCPP të
kalojnë. Asnjë infrastrukturë, DNS ose databazë nuk u ndryshua gjatë përgatitjes
së këtij udhëzimi.

### Vendimet dhe çfarë duhet verifikuar

- Një VPS është varianti më ekonomik, por serveri dhe databaza kanë të njëjtën
  pikë dështimi. API-ja qëndron në një instancë të vetme; restart-i ndërpret
  lidhjet OCPP aktive.
- Duhet konfirmuar çmimi real mujor, përfshirë TVSH-në, IPv4, diskun dhe çdo
  shërbim backup-i. Shënimet historike për planet Render/DNS janë të datës
  22 dhjetor 2026 dhe nuk garantojnë gjendjen aktuale.
- Duhet verifikuar madhësia/versioni i PostgreSQL në Render, eksporti i plotë,
  regjistrat aktualë të iRegister, emrat e hosteve API/OCPP dhe URL-ja e
  karikuesit fizik.
- Repo-ja ka `backend/Dockerfile` të lidhur me
  `backend/render-entrypoint.sh`, por ende nuk ka Docker Compose, Dockerfile
  web, konfigurim Caddy apo procedurë Hetzner backup/restore. Këto duhen
  përgatitur dhe testuar para nisjes në VPS. Mos vendos sekrete në Git ose chat.

### Krijimi i VPS-it

Në faqen Hetzner kliko **Cloud → Cloud Servers → Create Server**; mos zgjidh
**AI** ose **Hetzner Inference API**. Si pikënisje zgjidh lokacion në Gjermani,
Ubuntu LTS dhe arkitekturë x86-64, me të paktën 2 vCPU/4 GB RAM për web, API
dhe databazën bashkë. Ky është vlerësim fillestar, jo test ngarkese; kontrollo
çmimin në faqen e porosisë para konfirmimit. Kërkohet IPv4 publike dhe vetëm
SSH public key (asnjëherë private key).

Firewall-i duhet të lejojë TCP 22 vetëm nga IP-ja jote dhe TCP 80/443 publik.
Mos ekspozo PostgreSQL 5432 ose portet e brendshme të API/web-it. Pas krijimit,
përditëso OS-in, përdor SSH key me llogari jo-root, çaktivizo hyrjen SSH me
fjalëkalim dhe kontrollo firewall-in. Mos krijo burime të tjera me pagesë pa
kontrolluar totalin.

Në Windows, çelësat ekzistues SSH zakonisht janë në `%USERPROFILE%\.ssh`.
Kontrollo këtë dosje në File Explorer dhe kërko skedar që mbaron me `.pub`
(p.sh. `id_ed25519.pub`); ky është çelësi publik që mund të shtohet në
Hetzner. Skedari me të njëjtin emër pa `.pub` është privat: mos e ngarko,
mos e dërgo dhe mos e vendos në Git. Nëse dosja/çelësi publik mungon, krijo
një çelës të dedikuar për Hetzner para se të blesh serverin.

Ky është laptop pune: mos krijo ose përdor çelës personal për Hetzner në të pa
miratimin e politikës së IT-së. Nëse politika nuk e lejon, përdor pajisje
personale të autorizuar për administrimin e serverit. Deri atëherë, mos
vazhdo me SSH key, root password apo konfidenciale të tjera pune në Hetzner.

Në PowerShell krijoje me:

```powershell
ssh-keygen -t ed25519 -C "hetzner-evcharging" -f "$env:USERPROFILE\.ssh\evcharging_hetzner"
```

Vendos një passphrase kur kërkohet dhe mos e dërgo në chat. Pastaj kopjo vetëm
çelësin publik në clipboard:

```powershell
Get-Content "$env:USERPROFILE\.ssh\evcharging_hetzner.pub" | Set-Clipboard
```

Në Hetzner zgjidh **Add SSH key**, vendos një emër dhe ngjit përmbajtjen e
clipboard-it. Mos hap/ngjit skedarin `evcharging_hetzner` pa `.pub`.

### Databaza dhe deploy-i

1. Konfirmo shërbimet dhe konfigurimet aktuale në Render. Kontrollo versionin
   dhe madhësinë e PostgreSQL, si dhe sa hapësirë duhet në diskun e ri.
2. Krijo dump të databazës në format të përshtatshëm për `pg_restore`; ruaje
   jashtë VPS-it në destinacion të enkriptuar. Provo rikthimin në PostgreSQL-in
   Hetzner dhe verifiko tabelat, të dhënat kryesore, indeksat dhe versionin e
   skemës. Mbaje dump-in e pandryshuar.
3. Migrimet EF Core zbatohen me një hap të qëllimshëm pas rikthimit dhe
   kontrollit të ndryshimeve; mos i ekzekuto automatikisht në çdo nisje
   production. Sekretet vendosen vetëm në `.env` lokale me leje të kufizuara
   ose në mekanizëm secrets të hostit.
4. Konfiguro Docker Compose dhe Caddy: web/API komunikojnë në rrjet privat,
   Caddy terminon HTTPS dhe përcjell SSE/WebSocket, ndërsa PostgreSQL nuk
   ekspozohet në internet. API përdor PostgreSQL privat, Production,
   `EVCHARGING_Features__TestMode=false` dhe CORS/origin HTTPS të saktë.
5. Vendos backup periodik të PostgreSQL jashtë këtij VPS-i dhe provo rikthimin.
   Snapshot-i i të njëjtit VPS nuk mbron nga humbja e atij serveri. Regjistro
   afatin e ruajtjes dhe mënyrën e rikthimit.

Në kalim planifiko dritare pa shkrime dhe karikime: bëj eksportin final,
riktheje/verifikoje, pastaj ndiz vetëm API-n e re. Mos lejo dy API aktive të
shkruajnë në kopje të ndryshme të databazës.

### DNS, klientët dhe OCPP

Shënimet historike thonë se `ocppgreencharge.al` dhe `www` u kaluan në Render;
lexo regjistrat e tanishëm në iRegister para ndryshimit. Pasi HTTPS dhe
aplikacionet të jenë provuar:

1. Cakto web-in në domain-in kryesor dhe `www`, dhe cakto një hostname API
   (p.sh. `api.ocppgreencharge.al`) në IP-në Hetzner. Konfirmo emrat përfundimtarë
   para certifikatave. Ruaj vlerat e vjetra DNS për rollback dhe ndrysho vetëm
   regjistrat e nevojshëm; mos fshi autorizimin e certifikatës së Google Cloud
   derisa të konfirmohet se nuk duhet më.
2. Pas përhapjes DNS verifiko certifikatën HTTPS, API-n `/health/ready`,
   hyrjen, BFF-në dhe domain-in nga një rrjet i jashtëm.
3. Përditëso origin/CORS të web-it dhe API-së. Ndrysho
   `EXPO_PUBLIC_API_BASE_URL` në production Expo dhe ndërto/publiko versione të
   reja Android/iOS: aplikacionet e instaluara nuk marrin URL-në e re vetvetiu,
   sepse ajo paketohet në JavaScript bundle.
4. Përdor `wss://<api-host>/ws/cs` për simulatorin dhe karikuesin, me
   `EVCHARGING_Tunnel__Mode=direct` nëse OCPP shërbehet nga API publike e
   Hetznerit. Testo BootNotification, Heartbeat dhe një sesion të autorizuar,
   përfshirë MeterValues/StopTransaction. Përdor identitet prove të veçantë;
   mos zëvendëso lidhjen e karikuesit fizik me probe.
5. Kontrollo loget, gabimet, hapësirën e diskut, RAM-in dhe backup-in para se
   migrimi të quhet i përfunduar.

Render dhe databaza e tij ruhen derisa web, API, mobile dhe OCPP të kalojnë
kontrollet. Për rollback kthe DNS-in në vlerat e vjetra dhe sigurohu që Render
të jetë shkruesi i vetëm. Të dhënat e shkruara në Hetzner nuk shfaqen vetvetiu
në Render; para rollback-ut mund të duhet eksport/rikthim i veçantë. Mos fshi
Render-in, DNS-in e vjetër ose backup-et pa konfirmim të pronarit.

Pas çdo veprimi live në Hetzner, Render, Expo, iRegister ose pajisje, shëno
datën, veprimin, çfarë u verifikua dhe çfarë mbeti e paprovuar në seksionin
**Hosting migration: Render to Hetzner**; mos regjistro sekrete, të dhëna
personale ose private key.

**Vëzhgim nga Hetzner Console, 22 dhjetor 2026:** në porosinë e parë për
projektin `Default` u zgjodh CX23 Cost-Optimized, x86, 2 vCPU, 4 GB RAM,
40 GB SSD dhe 20 TB trafik. Ekrani shfaqi €5.49/muaj plus €0.50/muaj për IPv4,
gjithsej €5.99/muaj pa TVSH; ky ishte çmimi i asaj porosie, kontrollo sërish
totalin përpara blerjes. VPS-i i parë u krijua në Helsinki, por përdoruesi e
fshiu pa e konfiguruar ose vendosur të dhëna; nuk ka shërbim të migruar.
Helsinki është më larg se Gjermania, por latency nuk u mat dhe s’ka arsye të
zgjedhësh rajonin vetëm nga supozimi. Krijimi i zëvendësuesit është në proces;
në wizard u zgjodh lokacioni Nuremberg dhe në hapin **Image** u pa Ubuntu 26.04
i zgjedhur. Në hapin **Networking** janë të zgjedhura Public IPv4 dhe IPv6;
Private networks është lënë e pazgjedhur, siç mjafton për një VPS të vetëm.
Përzgjedhja nuk do të thotë se serveri i ri është blerë.
Kontrolli fillestar i dosjes Windows `%USERPROFILE%\.ssh` tregoi vetëm
`known_hosts`. Më pas u krijua lokalisht një çift çelësash Ed25519 i dedikuar
për Hetzner; public key-u u shtua te Hetzner me emrin `hetzner-evcharging` dhe
u përzgjodh në wizard. Çelësi privat dhe passphrase-i nuk janë kopjuar në repo,
chat apo mjedisin Hetzner.
Në wizard, **Volumes** është lënë bosh; disku lokal 40 GB përdoret për fillim.
Serveri zëvendësues ende nuk është blerë.
Në hapin **Firewalls**, Hetzner tregoi se projekti nuk ka firewall ekzistues.
Krijo dhe bashkëngjit një firewall para publikimit: TCP 80/443 publik për
IPv4/IPv6; asnjë port publik PostgreSQL. Burimi i TCP 22 përcakton nga cilat
IP lejohet të provohet administrimi SSH. Syno ta kufizosh te IP-ja e
administrimit; nëse nuk e di ende dhe do të shmangësh bllokimin gjatë provës,
lejo përkohësisht Any IPv4/IPv6 sepse wizard-i ka SSH key të përzgjedhur, pastaj
kufizoje pasi të stabilizosh qasjen. Preferenca është që TCP 22 të pranojë vetëm
IP-në publike të rrjetit ku përdoret laptopi (IPv4 `/32`) dhe hyrja të kërkojë
SSH key. Firewall-i kufizon rrjetin, jo pajisjen: pajisje të tjera në të njëjtin
rrjet publik mund të provojnë lidhjen, por nuk kanë private key. Ky kufizim
vlen vetëm për SSH; përdoruesit dhe Adminët e aplikacionit hyjnë nga kudo
përmes HTTPS në TCP 443 (dhe HTTP TCP 80 ridrejtohet te HTTPS). Në **Backups**,
ekrani tregoi tarifë shtesë 20% të serverit.
Mbaje çaktivizuar për provën pa të dhëna; para kalimit në prodhim vendos backup
periodik të PostgreSQL jashtë VPS-it dhe provo rikthimin. Snapshot-i i serverit
nuk zëvendëson backup-in e DB-së. Në wizard-in aktual kutia **Backups** është
verifikuar e pazgjedhur.
Në formularin e krijimit të firewall-it, rregullat fillestare ishin TCP 22 nga
Any IPv4/IPv6 dhe ICMP nga Any IPv4/IPv6. Për konfigurimin fillestar mbaji këto
dy rregulla (SSH key është përzgjedhur) dhe shto TCP 80 e TCP 443 nga Any
IPv4/IPv6. Kjo është konfigurim i përkohshëm për setup; kufizo SSH më vonë nëse
IP-ja publike e administrimit është e qëndrueshme. Më 22 dhjetor, firewall-i
`greencharge-fw` u krijua me katër rregullat (TCP 22, ICMP, TCP 80, TCP 443);
dalja lejohet si parazgjedhje. **Apply to** dhe Labels u lanë bosh kur u krijua,
pasi serveri ende s’ekzistonte. Firewall-i tani është zgjedhur në wizard-in e
serverit, por serveri ende nuk është blerë.
Për një VPS të vetëm, **Placement groups** dhe **Labels** nuk janë të nevojshme;
wizard-i është parë te hapi Placement groups dhe porosia ende nuk është
konfirmuar. Firewall-i është krijuar dhe përzgjedhur në wizard.
Në pamjet pasuese, **Labels** dhe **Cloud config** ishin bosh (lëri bosh).
Emri parazgjedhur ishte `ubuntu-4gb-nbg1-1`; mund të ndryshohet në
`evcharging-test-nbg1` për identifikim më të qartë. Kontrollo përmbledhjen dhe
çmimin final para blerjes; serveri ende nuk është krijuar.

Lokacioni i serverit nuk ndryshohet pasi të krijohet; kalimi kërkon server të
ri dhe migrim të konfigurimit/të dhënave. Mos porosit zëvendësues derisa të
kontrollosh çmimin dhe lokacionin. Nëse dy serverë ekzistojnë njëkohësisht,
mund të faturohen të dy derisa i vjetri të fshihet. Firewall-i, SSH-ja, Docker,
backup-et dhe aplikacioni nuk janë konfiguruar ende. Përdoruesi zgjodhi ta
shtyjë 2FA gjatë provës; aktivizoje para kalimit në prodhim.

#### Mobile API after the Render reactivation (22 December 2026)

Both store releases read `EXPO_PUBLIC_API_BASE_URL` when bundling JavaScript.
The Expo project production environment and the ignored local `mobile/.env`
were switched from the Google Cloud API to
`https://vcharging-api-demo.onrender.com`. The web domain alone does not
redirect installed native apps; a new store build is necessary. The existing
`preview-ui` profile already uses Render and remains an internal APK (push
disabled). Preserve the Google Cloud infrastructure for a future switch.

When testing sign-in after switching API environments, verify that the test
accounts exist in the active environment's database. Test accounts created on
Google Cloud need to be created on Render if their data was never migrated.

To start both store builds from the `mobile` directory, using the existing
local EAS CLI installation, run:

```powershell
node ../.local/mobile-tools/node_modules/eas-cli/bin/run build --platform all --profile production --non-interactive --no-wait
```

Upload the newly built Android AAB to the existing closed-testing track and
submit the new iOS build to App Store Connect. Do not resubmit the previous
Google Cloud binaries. On 22 December 2026, Expo uploaded iOS version 0.1.2
build 5 to the correct app and skipped waiting for processing. Apple's
validation email reported `ITMS-90683` for missing `NSMotionUsageDescription`.
Check TestFlight and Apple's validation email before attaching a replacement build.
The attempted new EAS build from Codex failed before receiving a build ID
with `ENOTFOUND api.expo.dev`; the local release checks, TypeScript and 136
mobile tests passed. No replacement store binaries were uploaded in that attempt.

The Expo project was subsequently linked to `MarinGjylameti/EVCharging` in
GitHub, with its base directory set to `/mobile`. In Expo **Builds → Build
from GitHub**, choose `main`, the `production` profile and Production
environment. This can start builds from the already-pushed source without
local CLI networking. Before starting, check for existing queued builds of
the same commit and platform to avoid duplicates. The dashboard accepted both
GitHub build requests on 22 December; the duplicate requests were canceled
because two equivalent CLI store builds had already been queued.

Expo SDK 57 uses `android.defaultConfig.versionName` from each local Android
module when Gradle configures the release. The QR scanner uses its module version
for that field. A successful Hermes export or Expo prebuild still needs a native
Gradle build to verify this configuration.

## QR, card and ownership boundary

Apply the `DriverChargingCards` migration before running the updated API. Existing
accounts start without a network card. Earlier station assignments and historical
owners are preserved. The current service routes commands through the API instance
holding the charger socket. Use the existing single-instance setup.

For the GreenCharge Cloud Run service, apply pending EF migrations to the API's
Cloud SQL database before redeploying the API. The 22 December 2026 revision
failed because the `SoftDeleteArchivedStations` migration
(`20261222104604_SoftDeleteArchivedStations`) had not been applied:
`charging_stations.deleted_at` was missing (PostgreSQL `42703`). Startup station
projection then failed before the HTTP port opened, so Cloud Run reported a port
probe failure. The service had `EVCHARGING_MIGRATE_ON_START=false`.

Run the published API image once as a Cloud Run Job to apply the migration:
override its container command to `dotnet` and arguments to
`EVCharging.Api.dll --migrate`. Give the job the same Cloud SQL instance,
connection-string secret (`EVCHARGING_ConnectionStrings__Default`) and service
account as the API service. This command applies pending migrations and exits;
it does not start the API or OCPP simulator. Verify the migration ID in
`__EFMigrationsHistory`, then redeploy the API and check the new revision and
`/health/ready` before testing QR on Android. Keep
`EVCHARGING_MIGRATE_ON_START=false` on the serving API.

1. In **Stations → Physical charger**, map the exact charge point identity to
   the physical station with its actual number of connectors. Wait for any open
   transaction to finish first. A discovered WebSocket alone can receive messages
   without creating driver history. To replace the assigned charger with a
   discovered device, open **Charger configuration**, enter its **Charge Point ID**
   and select **Save charger ID**. The new device must have no station assignment
   or active charge. The station retains its connector numbers, card settings
   and charging history. Check `mapped=True` on new transaction logs.
2. To enable physical RFID starts, open **Superadmin → Drivers → Card ID** and
   enter the exact case-sensitive OCPP `idTag` (up to 20 characters, including
   leading zeroes). One card belongs to one active driver across physical stations.
   Remove any older device-only assignment of that tag before linking it here.
   Clearing the field unlinks it. The independent device allowlist can still
   authorize a card without a personal owner. Existing history never transfers.
3. In **Physical charger → Charger configuration → Charging QR labels**, download
   each SVG and place it on the matching connector. Labels contain only
   `greencharge:<exact Charge Point ID>:<connector number>` (for example,
   `greencharge:NKR2023072805:1`). UUID-shaped device identities use a `device:`
   marker to distinguish them from legacy station UUID labels. The backend
   resolves the current physical mapping and verifies it before remote start.
   Existing station UUID labels remain supported. Deploy the updated API and
   Android app before replacing existing labels with the new web-generated ones.
   Check the label and physical connector numbers before testing.
4. Deploy the API before distributing the updated mobile builds. Sign in as an
   active driver and use **Scan charger QR** to open the station with the labelled
   connector selected. Confirm that scanning alone leaves the charger idle.
   On Android or iOS, the map also opens the station and lets you select the
   connector. Plug in and tap **Start charging** on the details screen. For
   drivers without an RFID card, the API sends a temporary OCPP tag scoped to
   the reserved connector. The session appears after the charger confirms the
   start with that tag. Verify both paths with a physical charger.
5. On Android and iOS, drag the **Slide to stop charging** control all the way to the right
   in your active session. Keep the vehicle connected until the station reports
   the stop. The app shows the request while it waits for `StopTransaction`,
   which completes the session and history. If the station is offline or rejects
   the request, use the charger's controls. Verify the swipe, charger response,
   completed history and cancelled swipes on a physical connector.

On the driver web map, **Open charge point** opens the physical station's
connectors and session details even before the station has reported a live status.
Use the mobile app to request a remote start or present your linked RFID card at
the charger.

### Test a two-connector charger

1. With the charger idle, open **Stations → Physical charger**. Match the Charge
   Point ID to the identity in the OCPP logs and set the station's connector count
   to two. Verify that the device panel lists connectors 1 and 2. Connector 0
   reports whole-device status. A warning in a historical log page describes
   the mapping at the time of the message.
2. Start on connector 2 with a registered card. Confirm that the new
   `StartTransaction` log shows `connector=2` and `mapped=True`. With connector
   1 free and connector 2 charging, the driver map should show **1/2 available**.
   Open each connector and verify its status. A linked card lets its driver
   open the personal session on connector 2.
3. In **Sessions → Active**, look for connector 2 while charging. Compare the
   last energy reading and its timestamp against the charger display. Heartbeats
   confirm connectivity. Live kWh require periodic energy readings from the
   device. The application log view records connection changes and OCPP errors.
   Successful `Heartbeat` and `MeterValues` replies are logged at Debug level.
   If only the final amount appears, check the charger's
   metering interval (`MeterValueSampleInterval`) and configured measurands
   (`MeterValuesSampledData`, including `Energy.Active.Import.Register`).
4. After `StopTransaction`, check the final kWh in Sessions and the linked
   driver's history. A later `Available` report releases the connector on the map.
   For an incident export, narrow the history to the charging period and use
   **Older** for additional pages. Each JSON export contains one page.

The API supplies the signed-in driver's card to `RemoteStartTransaction` on the
selected available or preparing connector. Only use trusted chargers and routes.
Physical device admission still relies on the URL identity, so protect access to
the charger endpoint before sharing real card identifiers with devices.
An accepted request waits for `StartTransaction`. A rejection releases the
connector. A missing reply leaves a one-minute duplicate-start guard. Check
the device before retrying. Both paths use the tag reported at the actual
start to assign the session. `StopTransaction` finalizes history. A disconnect,
an Available report or a button press alone cannot finalize a charge.

By default, `BootNotification` asks the charger to send a heartbeat every 60
seconds. The API acknowledges each heartbeat and records the latest activity.
The driver page receives connector status changes and uses them to show a
disconnect or a reconnection. To check recovery, leave the driver page open,
disconnect the mapped device and reconnect it. Verify that the selected
connector returns online and reports its current status. A silent connection is
marked offline after the configured interval, which defaults to 120 seconds.
If a deployment uses a shorter offline interval, the default heartbeat is
shortened to fit. An explicit `Ocpp:HeartbeatSeconds` setting takes precedence
and must fit at least twice within `Ocpp:OfflineSeconds`.

For intermittent outages compare the connection IDs, duration, last heartbeat
and close reason against the API deployment and the upstream connection logs.
Cloud Run's request timeout also applies to WebSockets. The live GreenCharge
revision checked on 19 December 2026 had a 300-second limit, consistent with the
observed OCPP disconnections after about 301 seconds. A longer timeout increases
the connection lifetime. The charger still needs to reconnect when it expires.
[Cloud Run WebSockets](https://docs.cloud.google.com/run/docs/triggering/websockets#handling_request_timeouts_and_client_reconnects)
The device panel checks an open connection with current permissions and the
configured offline interval. Compare `deviceTime` with the log receipt time,
`meterWh`, transaction ID and `stopReason` to identify queued reports. Check
`vendorError` for device-specific detail when the charger reports OtherError.

The physical-charger panel shows the last reported controller state separately
from the connection. OCPP `connectorId: 0` describes the whole controller. A
`NoError` report from connector 1 or 2 clears that connector's own error. To
verify controller recovery, look for a subsequent controller report with the
appropriate recovered state. Also check the status of the exact connector under
test. A report of `Unavailable` with `NoError` still means that connector is
unavailable.

In OCPP 1.6, card authorization and transaction identity are separate from a
vendor's prepaid balance or payment system. An `idTag` alone does not establish a
balance or prove a payment. Verify the actual device/card provider instead of
assuming money is stored on the card. The OCA's
[OCPP 1.6 test cases](https://openchargealliance.org/wp-content/uploads/2025/09/CompliancyTestTool-TestCaseDocument.pdf)
cover authorization and transaction behavior; the implementation here calculates
cost but does not collect payment.

During the physical trial record the exact card `idTag`, station identity and
connector number. Check Authorize, StartTransaction, meter values and stop; verify
that a second Driver sees none of the first Driver's readings. Also check an
unassigned/unknown card, two connectors, reconnection and app background/foreground.
Use internal preview while these observations and store prerequisites are pending.

## Open-session recovery and architecture review — 18 October 2026

The app's `driver_already_connected` response means a **manual demo association**
is still Waiting or Linked at another connector. Opening a station is read-only;
the demo Connect action creates the waiting request. Waiting requests expire after
30 minutes and can be cancelled. Once linked to a started session, that timeout
no longer closes the session. A phone going into the background, a closed browser
simulator, a charger disconnect or a pause is not evidence of a confirmed stop.

The station response now includes an optional, owner-only `blockingConnection`.
Web, iOS and Android name its station/connector and offer **Open waiting request**
or **Open existing session**, instead of inviting another blocked connection.
The former leads to the existing Cancel waiting action. The latter opens the
session without stopping it or changing its owner. A conflict discovered between
polls triggers a fresh read. Ownership changes and completion at the previous
station refresh the currently viewed station without merging the other station's
session into it. Expired waiting requests and confirmed completed
sessions no longer block the action. The API field is additive; deploy the backend
with the web changes to make this recovery available to a running phone preview.

### Structure and authoritative state

| Area | Responsibility |
| --- | --- |
| `backend/src/EVCharging.Api` | Authenticated HTTP/live endpoints and WebSocket admission. |
| `backend/src/EVCharging.Infrastructure/Charging/Ocpp` | OCPP parsing, durable message inbox, replay, device transactions and protocol adapter. |
| `backend/src/EVCharging.Application` and `Domain` | Protocol-independent contracts and business entities; no EF, PostgreSQL or WebSocket dependency. |
| `backend/src/EVCharging.Infrastructure/Charging` | Normalized sessions, ownership, tariffs, history, projections and notifications; participates in the adapter's transaction. |
| `contracts`, `shared`, `web`, `mobile` | Shared payloads/guidance, authenticated views and status presentation; the shared native screen serves both iOS and Android. |

```mermaid
flowchart LR
  Charger[Charger and card] -->|OCPP| Gateway[Gateway and durable inbox]
  Gateway --> Adapter[Transaction adapter]
  Adapter --> Receiver[Normalized charger events]
  Receiver --> Database[(Sessions, ownership, history, outbox)]
  Database --> API[Authenticated API and live updates]
  API --> Web[Driver and admin web]
  API --> Mobile[iOS and Android]
```

PostgreSQL locks serialize device/account mutations and unique indexes protect
active connectors and manual claims. Successful OCPP handling commits before
replying. A session snapshots its tariff at the start; invalid final meter
regressions leave the final amount unconfirmed. Transport online/offline state,
connector status, transaction lifecycle and account association are separate.
The map or a hidden mobile shortcut never closes the underlying transaction.

| Evidence | Session/claim outcome |
| --- | --- |
| Demo connection requested, no start received | Waiting; cancellable, expires after 30 minutes. |
| Accepted StartTransaction | Linked to the confirmed session; cannot be cancelled as a waiting request. |
| Pause, disconnect, stale readings, or Available status alone | Session remains open; power/ETA must not imply fresh charging. |
| Confirmed StopTransaction | Session and claim complete; another manual connection is permitted. |
| Retried confirmed message | Recover the original result; no duplicate session/history. |

### Corrections and remaining recovery limits

- A successful retained StartTransaction now replays its original response after
  a reconnect even beyond 24 hours, provided its message ID, payload and device
  match and its transaction references the inbox entry. Previously the one-day
  replay cutoff could strand a charger after a lost acknowledgement. Rejected
  attempts do not gain permanent replay and changed payloads do not inherit success.
- The browser simulator freezes its StopTransaction ID, final register, timestamp
  and reason before sending final telemetry. Rejected or unanswered final
  MeterValues/estimate/Finishing reports no longer prevent attempting the stop.
  Reconnect and retry use the original stop frame; an unresolved stop prevents
  resume or another start. This also applies to the existing demo recovery action.
- Simulator state and its pending stop remain in memory. Refreshing/closing the
  page loses that local state and does not stop the server's transaction. Keep the
  page open during a test. To recover a known demo charge after reload, select its
  station, connect the simulator and press Start charging to check the server.
  When the existing transaction appears, verify the **Final test meter register**
  and use **Finish existing transaction**. This is a demo test tool, not physical
  charger recovery or a source of billable final readings.

For real equipment, use the device's stop/card flow and verify that its queued
StopTransaction reaches the backend after reconnecting. The
[OCA OCPP 1.6 test cases](https://openchargealliance.org/wp-content/uploads/2026/03/CompliancyTestTool-TestCaseDocument.pdf)
cover offline stop/queued transactions (2.15.5–2.15.6) and configurations where
unplugging at the vehicle does not itself end a transaction (2.3.5). The actual
charger's behavior must be observed. Do not close transactions by timeout, delete
claims or manufacture a meter reading to remove a warning.

If the physical device permanently loses the stop, the current implementation
can leave that connector blocked for another start and its final history/cost
unresolved. An audited operator reconciliation procedure with actual device/meter
evidence is still a production requirement. The in-app stop requests normal
completion from an online charger and depends on its recorded StopTransaction.

Before production, record acceptance evidence for lost start/stop acknowledgements,
long reconnects, API and charger restart, offline message delivery, two connectors,
PostgreSQL concurrency, invalid final readings and owner-only visibility. Include
the case where the physical stop can never be recovered and define who resolves
it. Local tests and simulator success do not certify the hardware or remove these
release prerequisites. Existing live records were not edited by this change.

Validation of this revision: 125 backend tests passed with the existing local
in-process runner: 44 OCPP/API tests including all four new recovery regressions,
and 81 architecture, operations and reconnect cases. The serial .NET
build passed with zero warnings/errors; the standard VSTest process stalled after
discovery, so it supplied no test results. All 100 mobile and 195 web Node tests,
both TypeScript checks and both iOS/Android Hermes exports passed. Native modules
and simulator sockets are mocked in unit tests; PostgreSQL and physical-device
acceptance remain pending. The web suite includes two regressions for live
cross-station blocker reconciliation. No schema migration is required.

## Production presentation and test mode

Set **one backend environment variable**, then restart the API:

```text
EVCHARGING_Features__TestMode=false
```

The default is `false`, including when the variable is absent. Set it to `true`
on a test deployment to enable the existing demonstration tools. This switch is
independent of `DOTNET_ENVIRONMENT`; changing it requires an API restart, not a
database migration. Reload the web application after changing modes. The web
reads the authenticated `/api/v1/features` endpoint and defaults to OFF if that
lookup fails. Mobile uses the same server permissions and filtered responses.

| Behavior | OFF (default) | ON (testing) |
| --- | --- | --- |
| Physical OCPP connection, heartbeat and meter processing | Enabled | Enabled |
| Card authorization and real session ownership/history | Enabled | Enabled |
| Simulator connections, stations and direct simulator page | Disabled/hidden | Enabled |
| Demo map entries, history, sessions and station analytics | Hidden | Included |
| Driver protocol diagnostics, raw samples and diagnostic downloads | Hidden in HTTP, live events and UI | Available to the authorized session owner/demo recipient |
| Physical device assignment without a card | Rejected; old no-card assignments are inactive for new charges | Available for demonstrations |
| Superadmin operational logs and normal station management | Available, with role checks | Available, with the same role checks |

Stored demo data is retained, so enabling test mode makes it visible again. No
physical history or existing session ownership is deleted. A physical RFID
start requires a matching assigned card or an explicitly allowed card. An
allowed card without an assigned Driver does not expose its session to another
account. Configure account cards in **Superadmin → Drivers** for RFID tests.
For in-app starts by drivers without RFID, the API uses a temporary OCPP tag.

The master switch overrides the old `EVCHARGING_Ocpp__SimulatorEnabled` and
`EVCHARGING_Ocpp__AllowAnonymousSimulators` settings when OFF. With the master ON,
both default to true for the built-in browser simulator. Either subordinate
option can still be set false; authenticated external simulators then require
`EVCHARGING_Ocpp__SimulatorPassword` (12–128 characters). A browser simulator
cannot supply that Basic credential. Use test mode only for deliberate testing.

`--seed-demo` additionally requires the master switch and a Development/Testing
host. In the Render entrypoint, `EVCHARGING_SEED_DEMO_ON_START=true` is ignored
while the master is OFF, even if left over from an earlier demo. When the master
is ON and neither host environment is specified, the entrypoint selects
Development. Existing explicitly configured host environments remain authoritative.
An explicit Production host can run test tools with the flag ON, but cannot seed
demo accounts. Production database and HTTPS CORS checks remain enforced.

The switch does not control physical QR starts, payment-provider verification
or device credentials. Verify unattended reconnection on the actual hardware.
Operational logs remain available to Superadmin.

## Three-route charger test — 17 October 2026

Deploy this backend Docker image and the web once before the test. All three
approaches then use that same code, API, database, card configuration and charger
identity. Switching requires environment changes/redeploys and updating the
charger's URL, not another code edit. An API deploy interrupts existing sockets.
Keep one API instance, upgrade its compute plan before the test, and retain the
previous working connector until a new route has been verified.

The **backend** environment variable `EVCHARGING_Tunnel__Mode` selects where the
connector runs. Its default is `direct`; a misspelled mode fails configuration
validation. It is independent of `EVCHARGING_Features__TestMode`. Direct OCPP
access to the API remains available in every mode for rollback.

| Order | Backend mode | Physical charger URL | Extra connector service |
| --- | --- | --- | --- |
| 1 | `direct` | `wss://vcharging-api-demo.onrender.com/ws/cs/NKR2023072805` | None |
| 2 | `embedded` | `wss://<embedded-host-from-API-logs>.trycloudflare.com/ws/cs/NKR2023072805` | None; API manages cloudflared |
| 3, only if 1 and 2 fail | `external` | `wss://<external-host-from-worker-logs>.trycloudflare.com/ws/cs/NKR2023072805` | Paid Background Worker, created only for this fallback |

Both Quick Tunnel variants use the pinned `cloudflared:2026.9.0`, HTTP/2 to
Cloudflare, the public API's HTTPS origin, matching Host/SNI, verified TLS and
HTTP/1.1 to origin. The embedded route deliberately forwards to the same public
API origin as the separate connector, rather than introducing a fourth,
loopback-only topology during the comparison.

### Common preparation

1. In the existing API service's **Environment**, set:

   ```text
   EVCHARGING_Tunnel__Mode=direct
   EVCHARGING_Tunnel__Origin=https://vcharging-api-demo.onrender.com
   EVCHARGING_Features__TestMode=true
   EVCHARGING_SEED_DEMO_ON_START=false
   ```

   Origin is required only for `embedded`; when absent on Render it defaults to
   `RENDER_EXTERNAL_URL`. Keep the existing database, credentials, allowed hosts
   and HTTPS CORS settings. No migration, bootstrap or demo re-seed is required
   for route switching. If legacy `Ocpp:SimulatorEnabled` or
   `Ocpp:AllowAnonymousSimulators` variables are explicitly false, set them true
   for the built-in simulator during this test.
2. Deploy the API and web from this same code revision. Use **Environment > Save
   only**, then **Manual Deploy > Deploy latest commit** if selecting the new
   revision manually. Once only the environment changes, **Save and deploy** is
   sufficient. Set the API health check path to `/health/ready` if not already set.
3. Use the read-only PowerShell helper to generate matching URLs and environment
   values. It does not access the network or change a service or device:

   ```powershell
   .\scripts\ocpp-route-plan.ps1 -Mode direct | Format-List
   ```

### Trial 1 — direct Render API

Keep `EVCHARGING_Tunnel__Mode=direct`. Set the **web** environment variable
explicitly and redeploy the web:

```text
EVCHARGING_SIMULATOR_WS_BASE_URL=wss://vcharging-api-demo.onrender.com/ws/cs/
```

The simulator now defaults to the configured API origin when this web variable
is absent. Older web builds special-cased the demo API to a legacy Cloudflare
Worker; changing only the API's `Tunnel__Mode` did not change that browser URL.
An existing explicit web value still takes precedence and must match the route
being tested. `ConnectionAttempt` in new simulator logs records the validated
endpoint and `ocpp1.6` protocol before the handshake. Browser WebSocket errors do
not reveal its HTTP rejection status; use the API's OCPP logs to distinguish
admission failure (401), an existing connection (409), or other causes. No live
connection is established merely by the local tests or this configuration fix.

Configure the physical URL shown in row 1. If the charger appends its identity
itself, enter only `wss://vcharging-api-demo.onrender.com/ws/cs`. Probe readiness
and OCPP as described under "Checks for every route" below. If the physical
charger passes the entire flow, stop the comparison here.

### Trial 2 — Quick Tunnel inside the existing API

Set **backend** `EVCHARGING_Tunnel__Mode=embedded` and **Save and deploy**. The
API starts cloudflared after the HTTP host starts. Its stdout/stderr go to the
API service's **Render Logs**. Search for `OCPP embedded Quick Tunnel` to find
the new HTTPS hostname, then generate the matching configuration:

```powershell
.\scripts\ocpp-route-plan.ps1 -Mode embedded -TunnelBaseUrl "https://<embedded-host>.trycloudflare.com" | Format-List
```

Set the generated **web** variable, redeploy the web, and update the physical
charger URL. Keep the normal web application's API base pointed at Render;
only the simulator WebSocket base uses the tunnel. This variant uses the
existing API compute plan and needs neither a domain nor another paid worker.
The API and connector share that instance's CPU/RAM; monitor memory during the
physical test. Use a paid, always-on API instance for these comparisons.

The .NET host manages the child process and stops it on shutdown. A connector
exit or startup failure is logged and retried after five seconds while the API
continues serving direct requests. Each connector restart can create a **new
hostname**; update both charger and simulator settings after that happens. An
API deploy also restarts the embedded connector. Disabling TestMode does not
stop the tunnel or physical charging. Set mode back to `direct` and redeploy
to stop the embedded connector.

### Trial 3 — separate Quick Tunnel worker, last fallback

Set the **backend** mode to `external` and redeploy so it stops any embedded
connector. This mode does not create, pay for, or stop an external service.
Only if the first two physical trials fail, create the separate worker:

| Render field | Value |
| --- | --- |
| Service type / source | Background Worker / Existing Image |
| Image | `docker.io/cloudflare/cloudflared:2026.9.0` |
| Name | `evcharging-ocpp-quick-tunnel` |
| Region / instances | Frankfurt / 1 |
| Compute | Smallest paid instance; review the displayed price |
| Docker Command | `tunnel --protocol http2 --url https://vcharging-api-demo.onrender.com --http-host-header vcharging-api-demo.onrender.com --origin-server-name vcharging-api-demo.onrender.com --no-tls-verify=false --http2-origin=false --grace-period 10s` |

No connector token, Cloudflare account or domain is needed for this Quick
Tunnel. Alternatively apply [render.quick.yaml](tools/cloudflare-tunnel/render.quick.yaml)
as a **separate** Blueprint, using that exact path, only when ready for the paid
fallback. Use one creation method. Do not apply the named-tunnel `render.yaml`
for this trial, and do not create a second API or database. The image supplies
the `cloudflared --no-autoupdate` entrypoint; Docker Command contains its arguments.

Read the random HTTPS hostname from this **worker's Render Logs**, then run:

```powershell
.\scripts\ocpp-route-plan.ps1 -Mode external -TunnelBaseUrl "https://<external-host>.trycloudflare.com" | Format-List
```

Update the charger and the web's simulator base using that output. Worker
restarts change this URL too. Reverting the backend mode alone does **not**
stop the worker or its bill; remove the separate worker after a failed trial.
Deleting this disposable connector does not remove the API or database.

### Checks for every route

1. Open that route's `/health/ready` and confirm HTTP 200 with `{"status":"ready"}`.
   This tests HTTP only, not physical charger compatibility.
2. Run the OCPP probe with a separate setup identity:

   ```powershell
   . .\scripts\charger-test-tools.ps1
   Test-PublicOcpp -BaseUrl "https://<host-of-current-trial>"
   ```

   It throws on handshake/subprotocol/BootNotification failure. `VoidTaskResult`
   output alone can occur on success. A simulator passing does not establish
   that the physical device passes.
3. With the physical charger idle, change its URL, note the exact test time and
   allow at least five minutes for the observed hardware reconnect delay. In
   Superadmin logs confirm identity `NKR2023072805`, accepted BootNotification
   and continuing Heartbeat replies. Record the actual HTTP status/CF-Ray when
   a handshake fails; do not treat a missing Worker event as a diagnosis.
4. Test a brief idle network interruption and automatic recovery. Then test an
   actual authorized charging session, MeterValues, StopTransaction and saved
   history. Register the correct card first: a StartTransaction `SecurityError`
   is separate from successful WebSocket connectivity. Do not reuse the physical
   identity in a simulator/probe because it can replace its connection.
5. On the successful route, set **backend** `EVCHARGING_Features__TestMode=false`,
   redeploy/reload, and repeat the authorized physical flow. The simulator and
   Driver diagnostics should be hidden. Keep the route mode unchanged.

Quick Tunnels have temporary hostnames and no uptime guarantee. These three
trials are prepared alternatives, not proof that any untested hardware route
will succeed. The named tunnel below is a later option for a stable hostname.

### Render reactivation alongside Google Cloud

The initial deployment preference is to reuse the existing Render API,
PostgreSQL database and `cloudflared:2026.9.0` Background Worker (trial 3),
while keeping the Google Cloud configuration separate and inactive until needed.
Do not create another connector. Verify the Render API's actual public hostname,
its own database connection and pending migrations before changing the API's
`EVCHARGING_Tunnel__Mode` to `external`. Check the existing worker's Docker
Command and logs before restarting it; a Quick Tunnel restart changes its URL.
The web's API origin should point to Render, while its simulator WebSocket base
and the physical charger should use the current tunnel hostname. If multiple
Node web services exist, check their source repository, root directory, custom
domains and API origin before suspending any duplicate. Verify the physical
charging flow again before treating the configuration as ready.

Dashboard check on 22 December 2026: `charging-api-demo` was already in
`external` mode, and the existing worker ran the Quick Tunnel command with
the matching public Render API origin and HTTP/2 connector transport. Its logs
showed a successful edge reconnect. Both `greencharge` and
`evcharging-web-demo` deployed the same `main` commit from the same web source,
used the Free compute plan, and had no custom domains. Both pointed to the
same Render API and direct simulator WebSocket URL, but each had its own web
origin. The `greencharge` service used `npm ci --include=dev` for its build.
Neither service was suspended during this read-only check. The current Quick
Tunnel hostname and end-to-end charger connectivity remained unverified.

Later on 22 December, the frontend's simulator WebSocket variable was still
the direct Render address, not the Quick Tunnel hostname. The existing test
worker alone was restarted to obtain a new hostname; cloudflared reported the
new Quick Tunnel URL and a registered HTTP/2 edge connection. Always take the
current URL from that worker's startup logs, verify DNS and `/health/ready`,
and append `/ws/cs/<charge-point-id>` (unless the charger appends its ID).
The restarted Quick Tunnel may need time for DNS propagation. A registered
edge connection is not an end-to-end physical charger test.

The custom web domain was moved from Google Cloud to Render on 22 December
2026. In iRegister DNS, the root A record for `ocppgreencharge.al` changed
from `35.219.200.106` (previous Google Cloud IP, retained for rollback) to
`216.24.57.1`; the existing `www` CNAME changed from `ocppgreencharge.al` to
`greencharge-7s0s.onrender.com`. Other DNS records, including Google Cloud's
certificate authorization, were left unchanged. The Render `greencharge`
service has both root and www (redirect to root) domains verified with issued
certificates. Its `EVCHARGING_WEB_ORIGIN` is `https://ocppgreencharge.al`,
required by the BFF's same-origin checks; keep the API base at
`https://vcharging-api-demo.onrender.com`. Both web and API were on paid
`0.5c-512mb` instances; the old `evcharging-web-demo` was suspended.
Render reported an additional domain charge of $0.25/month. Public Google DNS
returned the new A and CNAME, and the direct Render API `/health/ready` and web
`/api/auth/ready` returned ready. The custom domain still returned unavailable
from the browser during DNS propagation; retry from a fresh DNS resolver before
diagnosing application or credential failures. Neither a successful login nor
physical charging was verified at that time.

## Persistent OCPP tunnel

The optional [Render Blueprint](tools/cloudflare-tunnel/render.yaml) runs
`cloudflared` as a separate Background Worker. It replaces the computer running
the temporary tunnel while retaining the existing Render API and database:

```text
Charger --WSS--> Cloudflare Tunnel --> cloudflared on Render --HTTPS--> Render API
```

This uses a named, remotely managed Cloudflare Tunnel. It does not execute the
JavaScript proxy in `tools/cloudflare-ocpp`. The current Quick Tunnel can remain
available during setup. A new hostname and connector location still require a
physical charger test, including automatic reconnection; success through the
temporary tunnel does not establish the cause of earlier HTTP 403 responses.

### Requirements

- A domain you control, active in Cloudflare DNS. `ocpp.example.com` below is a
  placeholder. A `workers.dev` address cannot serve as this domain.
- A named tunnel in Cloudflare and its connector token.
- A paid Render Background Worker. Review the price shown by Render before
  creating it; domain registration and API/database hosting are separate costs.
  The optional Blueprint selects one `0.5c-512mb` instance in Frankfurt and does
  not upgrade the existing API or database. Production availability also requires
  an API that stays running and a durable database.

Cloudflare documents [named tunnels](https://developers.cloudflare.com/tunnel/get-started/)
and the temporary hostname/lifetime limits of
[Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/).
Render documents [Background Workers](https://render.com/docs/background-workers)
and [image deployments](https://render.com/docs/deploying-an-image).

### 1. Create the named tunnel and connector

In Cloudflare, open **Networking > Tunnels**, create a tunnel named
`evcharging-ocpp`, and select the Docker installation instructions. Copy only
the connector token into Render's secret environment variable `TUNNEL_TOKEN`.
Keep it out of source files, command overrides, screenshots, and chat.

In Render, choose **New > Background Worker > Existing Image**:

| Setting | Value |
| --- | --- |
| Name | `evcharging-ocpp-tunnel` |
| Image | `docker.io/cloudflare/cloudflared:2026.9.0` |
| Region | Frankfurt |
| Instance count | 1 |
| Docker Command | `tunnel --protocol http2 --grace-period 30s run` |
| Environment | `TUNNEL_TOKEN` = the connector token |
| Maximum shutdown delay | 60 seconds |

Alternatively, apply `tools/cloudflare-tunnel/render.yaml` as a separate
Blueprint using that file's path. Use one creation method to avoid duplicate
workers. The image supplies the `cloudflared --no-autoupdate` entrypoint; the
command above supplies its arguments. Version `2026.9.0` matches the successful temporary
connector test. The official
[release](https://github.com/cloudflare/cloudflared/releases/tag/2026.9.0) is pinned
so a restart does not silently select a new version.

The worker initiates outbound connections to Cloudflare using HTTP/2; it needs
outbound TCP port 7844. It does not need an incoming port or a Render public URL.
Confirm `Registered tunnel connection` in Render logs and `Healthy` in
Cloudflare before continuing. The
[run parameters](https://developers.cloudflare.com/tunnel/reference/run-parameters/)
document token environment variables, transport selection, and shutdown handling.

### 2. Publish the OCPP hostname

On the tunnel's **Routes** page, add a **Published application** route using a
subdomain of your domain, for example `ocpp.example.com`:

| Setting | Value |
| --- | --- |
| Hostname | Your actual OCPP subdomain |
| Path | `^/(health/ready\|ws/cs/[A-Za-z0-9_-]{1,40}/?)$` |
| Service | `https://vcharging-api-demo.onrender.com` |
| HTTP Host Header | `vcharging-api-demo.onrender.com` |
| Origin Server Name | `vcharging-api-demo.onrender.com` |
| Disable TLS certificate verification / No TLS Verify | Off |
| Use HTTP/2 to origin | Off |

The path expression contains a literal `|` between `health/ready` and `ws/cs`.
These origin settings preserve the working comparison's Host, TLS verification,
and HTTP/1.1 WebSocket upgrade to Render. The public hostname belongs to the
tunnel; do not add it as a custom domain of the Render API. The Cloudflare
dashboard creates the tunnel's DNS route. If configuring DNS separately, its
proxied CNAME target is `<TUNNEL_ID>.cfargotunnel.com`.

[ingress.example.json](tools/cloudflare-tunnel/ingress.example.json) is the
equivalent Cloudflare configuration API body, with a final 404 catch-all. Replace
its example hostname before use and apply it only to this new tunnel. Render
does not load this file: remotely managed tunnel routes are configured in
Cloudflare. Keep interactive Access login and browser challenges off this OCPP
hostname; admission and transaction authorization remain in the API.
See Cloudflare's
[origin settings](https://developers.cloudflare.com/tunnel/reference/origin-parameters/).

### 3. Verify and switch the charger

1. Request `https://<your-ocpp-hostname>/health/ready` and confirm HTTP 200 with
   `{"status":"ready"}`. This checks HTTP readiness only.
2. Run the existing PowerShell test against the new hostname:

   ```powershell
   . .\scripts\charger-test-tools.ps1
   Test-PublicOcpp -BaseUrl "https://<your-ocpp-hostname>"
   ```

   The helper throws if the connection, `ocpp1.6` negotiation, or accepted
   BootNotification fails. It may print `VoidTaskResult` on success.
3. Configure the physical charger with
   `wss://<your-ocpp-hostname>/ws/cs/<charge-point-id>`. If its configuration
   appends the ID automatically, enter only the base ending in `/ws/cs`.
4. Confirm the physical ID, accepted BootNotification, status messages, and
   continuing Heartbeat replies in the application logs. Test a brief network
   interruption and recovery while the charger is idle, then verify an actual
   authorized charging session separately. Connector or API restarts can close
   existing sockets even though the public hostname stays the same.
5. Once the new route passes these checks, stop the temporary connector. To make
   the built-in simulator use the same new route, set the web service's
   `EVCHARGING_SIMULATOR_WS_BASE_URL` to `wss://<your-ocpp-hostname>/ws/cs` and
   redeploy the web service. This is a later cutover step, not part of the worker
   Blueprint.

Until the new hostname is verified, the running Quick Tunnel is the fallback.
If that temporary process is stopped, its URL cannot be assumed reusable.
