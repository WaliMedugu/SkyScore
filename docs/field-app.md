# Field app

SkyScore Field is the Flutter app for field agents and agro-dealers. It runs on Android, and in a browser at `/field/` on any SkyScore server. The source is in `apps/field`.

## Features

Field agents can:

- see the day at a glance: their farmers, their area and the open alerts from the satellites;
- find a farmer or register a new one with their consent, run the BVN check and set the farmer's USSD PIN;
- map a field by walking its boundary with GPS or by tapping its corners on satellite imagery;
- apply in four steps (farmer, field, crop, review) and watch the satellite analysis stream in: photos counted as they arrive, the greenness chart and a card for each season. A returning farmer applies on the field they already have; the crop is chosen for the season, with an optional legume between the rows;
- show the farmer the score, the six factors, the offer and what the harvest is worth at the price when they sell, then take consent: the code texted to the farmer, or the reference of the signed paper form, which a loan officer confirms;
- show the farmer's loan, the crop as seen from space and the vouchers as QR codes.

Agro-dealers can:

- scan a voucher's QR code with the camera, or type its code;
- check the items and confirm the hand-over, which queues the shop's payment with the bank;
- see today's redemptions, their value and the payments still pending.

Everyone signs in with the staff account an administrator created (see [operations.md](operations.md#staff-accounts)). At first sign-in the app asks for a new password; **Profile** changes it later and signs out.

## Requirements

- Flutter 3.47 (Dart 3.13)
- For Android builds: the Android SDK with platform 36, with its licences accepted (`flutter doctor --android-licenses`)
- A SkyScore server and a staff account

The first Android build downloads Gradle and the Android build dependencies, which can take a while on a slow connection. Later builds reuse them.

## Configuration

The app has no settings screen. Its settings are compiled in with `--dart-define`:

| Name | Default |
|---|---|
| `API_URL` | On the web, the site the app was loaded from. On Android, `http://localhost:8080` |
| `SUPABASE_URL` | The SkyScore project's URL |
| `SUPABASE_PUBLISHABLE_KEY` | The SkyScore project's publishable key, which is public by design |

Every API request carries the Supabase access token as `Authorization: Bearer <token>`. The Supabase client stores and refreshes the session. A 401 from the API signs the user out, and a 403 from `GET /api/v1/me` means the account has no active staff profile.

## Running on a phone

Enable developer options and USB debugging on the phone, connect it by USB, and accept the debugging prompt on the phone. Then:

```bash
cd apps/field
```

```bash
flutter devices
```

```bash
flutter run -d <device-id> --dart-define=API_URL=<server>
```

| Setup | `API_URL` |
|---|---|
| Phone connected by USB to the computer running the server | Leave it out, and run `adb reverse tcp:8080 tcp:8080` once per connection |
| Phone on the same Wi-Fi network or hotspot as the server | The network address printed by the server, for example `http://192.168.1.20:8080` |
| Hosted deployment | The deployment's `https://` address |

The USB option does not depend on the local network, which makes it the most reliable choice at a venue. `adb` is in the Android SDK's `platform-tools` folder.

Add `--release` to run at full speed. Leave it out to keep hot reload (press `r` in the terminal after a code change).

## Android APK

From the repository root, with the address of the deployment the app should use:

```bash
npm run build:apk -- https://your-domain.example
```

This builds a release APK with 32-bit and 64-bit ARM code, which covers current phones and entry-level devices that run a 32-bit system, and copies it to `apps/web/public/skyscore-field.apk`. The website links to it at `/skyscore-field.apk`. Rebuild it whenever the deployment's address changes.

To build without publishing:

```bash
cd apps/field
```

```bash
flutter build apk --release --target-platform android-arm,android-arm64 --dart-define=API_URL=<server>
```

The APK is written to `build/app/outputs/flutter-apk/app-release.apk`.

### Installing

- From a computer: `adb install -r build/app/outputs/flutter-apk/app-release.apk`.
- From the website: open `/skyscore-field.apk` on the phone, then allow the browser to install apps when Android asks. Google Play Protect may offer to scan the app on first install.

### Signing

Release builds are signed with the local debug key, which is enough for direct installation. Before publishing to Google Play, create an upload keystore and configure a release `signingConfig` in `android/app/build.gradle.kts`. An APK signed with a different key cannot update an installed copy; uninstall the old copy first.

### Permissions

| Permission | Used for |
|---|---|
| Internet | API access and sign-in |
| Fine and coarse location | Walking a field boundary |
| Camera | Scanning voucher QR codes |

The manifest allows plain HTTP so the app can reach a server on the local network, which cannot have a public TLS certificate. Hosted deployments use HTTPS.

## Web build

```bash
npm run build:field
```

This builds the app for the web with the base path `/field/` and copies it to `apps/web/public/field`, which the website serves. The web build calls the API on the site it was loaded from. Browsers allow the camera and location only on HTTPS or `localhost`, so in the browser these features work on a hosted deployment or through `adb reverse`, but not over a plain `http://` network address.

In Git Bash on Windows, run Flutter's own commands with `MSYS_NO_PATHCONV=1` set, or Git Bash rewrites `/field/` into a Windows path.

## Code structure

| Path | Contents |
|---|---|
| `lib/main.dart` | Entry point: Supabase set-up and the theme |
| `lib/config.dart` | Build-time settings (`--dart-define`) |
| `lib/session.dart` | The Supabase session and the staff profile from `GET /me` |
| `lib/api.dart` | API client: the access token on every call, readable errors, and the server-sent events reader for `POST /applications/stream` |
| `lib/theme.dart` | The design system: colour tokens, type styles, corner-label card, highlight card, pill toggle, floating dock, big-number stat and status chip |
| `lib/format.dart` | Money, dates and short text helpers |
| `lib/widgets/science.dart` | Greenness chart, season cards, score factors and the field photo |
| `lib/screens/start.dart`, `sign_in.dart`, `change_password.dart` | Opening the session, sign-in and password changes |
| `lib/screens/shell.dart` | The signed-in app: tabs behind a floating dock, different for agents and dealers |
| `lib/screens/agent_home.dart`, `farmers.dart`, `alerts.dart` | The agent's day, the farmer list and detail, and alerts |
| `lib/screens/apply.dart`, `field_map.dart`, `analysis.dart`, `result.dart`, `consent.dart`, `loan.dart` | A new application from farmer to loan |
| `lib/screens/dealer_home.dart`, `scan.dart`, `vouchers.dart` | The dealer's counter, scanning and redemption, and payments |
| `lib/screens/profile.dart` | The signed-in account, password and sign-out |

```bash
flutter analyze
```

```bash
flutter test
```
