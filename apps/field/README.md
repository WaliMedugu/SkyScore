# SkyScore Field

Flutter app for SkyScore field agents and agro-dealers. Agents register farmers, map fields, run the satellite read and record the farmer's consent to an offer. Agro-dealers scan and redeem input vouchers. Staff sign in with the email and password an administrator created for them in Supabase Auth; there is no self sign-up.

## Configuration

Settings are compile-time `--dart-define` values.

| Name | Default |
| --- | --- |
| `SUPABASE_URL` | `https://tmppxauhhxxvgvjzzowx.supabase.co` |
| `SUPABASE_PUBLISHABLE_KEY` | the project's publishable key, which is public by design |
| `API_URL` | the page's own origin on the web, `http://localhost:8080` on Android |

Every API request carries the Supabase access token as `Authorization: Bearer <token>`. supabase_flutter stores and refreshes the session. A 401 from the API signs the user out, and a 403 from `GET /api/v1/me` means the account has no active staff profile.

## Run

```bash
flutter pub get
```

```bash
flutter run --dart-define=API_URL=http://192.168.1.20:8080
```

## Build

The web build is served by the API at `/field/` and calls the API on the same origin.

```bash
flutter build web --release --base-href /field/ --no-web-resources-cdn
```

From the repository root, `npm run build:field` runs the same build and copies it into the website.

```bash
flutter build apk --release --target-platform android-arm,android-arm64 --dart-define=API_URL=https://api.example.org
```

From the repository root, `npm run build:apk -- https://api.example.org` runs the same build and publishes the APK on the website at `/skyscore-field.apk`.

In Git Bash on Windows, set `MSYS_NO_PATHCONV=1` first, or Git Bash rewrites `/field/` into a Windows path.

## Code layout

- `lib/theme.dart`: the design system. Colour tokens, type styles, the corner-label card, highlight card, pill toggle, floating dock, big-number stat and status chip.
- `lib/api.dart`: API client, error handling and the server-sent events reader used by `POST /applications/stream`.
- `lib/session.dart`: the Supabase session and the staff profile from `GET /me`.
- `lib/screens/`: one file per screen.
- `lib/widgets/science.dart`: greenness chart, season cards, score factor cards and the field photo.

```bash
flutter analyze
```

```bash
flutter test
```
