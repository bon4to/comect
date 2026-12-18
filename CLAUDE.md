# Comect

Self-hosted remote for Apple Music. The iPhone's Music app stays the player; `ios/` is middleware that obeys the server; `server/` relays WebSocket messages and serves the web remote, which is built from `web/`.

## Settled decisions

- **The Music app is the player.** The iOS app drives `MPMusicPlayerController.systemMusicPlayer` and stays alive in the background by looping silent audio (`Bridge.setUpSilence`). This was proven on a real iPhone (locked for 10 minutes, and paused for 5). Build on it.
- **No paid Apple Developer Program.** Everything must work with a free Apple ID. That excludes MusicKit and the Apple Music API (personal recommendations, catalog search, user playlist API). Catalog search uses the public iTunes Search API from the server.
- **Small on purpose.** Server: Go standard library plus `github.com/coder/websocket`. Web remote (`web/`): React, [Glisse](https://github.com/0kzh/glisse) for every glass surface and control, and shadcn/ui only for what Glisse lacks (Tooltip, Sonner, Skeleton, Kbd, Badge), built by Vite into one `index.html` that the server embeds with `go:embed` (issue #3). A new dependency or build step needs its reason stated in the pull request.
- **It looks like the Music app on macOS.** Warm greys, a flat sidebar with red icons, a floating glass player capsule, a Now Playing column on the right. One red: `--brand-text` for icons and text, `#E0223E` for fills. The logo is the glyph alone in the text colour, never the tile. No Apple logos or SF Symbols: icons are Lucide.

## Protocol

The code is the source of truth; these are the two ends to keep in sync.

- Browser to phone: `{"cmd": ...}`, sent through `send` in `web/src/store.tsx`, handled in `Bridge.handle` (`ios/Connect/Bridge.swift`).
- Phone to browsers: `{"type": "state" | "playlists" | "error"}`, sent by `Bridge`, handled in `handle` in `web/src/store.tsx`. The server replays the latest message of each type to a browser that connects later.
- IDs travel as strings: a `persistentID` is a UInt64 and does not fit a JavaScript number.
- Every HTTP route passes through `auth` in `newServer` (`Authorization: Bearer` header, or `?token=` for browser WebSockets).
- Without `CONNECT_TOKEN` the server generates a token, keeps it in `<user config dir>/comect/token`, and prints pairing links on every start. A pairing link carries the token in the fragment (`/#token=`), which browsers never send to a server; `/api/pair` returns it with a QR code, behind `auth`.

## Gotchas

- `ios/Connect.xcodeproj` is generated. Change `ios/project.yml`, then run `xcodegen generate` in `ios/`; edits made in Xcode's settings UI disappear on the next generate.
- iOS behaviour is only verifiable on a real iPhone. An unsigned `xcodebuild` proves it compiles; report device behaviour as unverified until the user has tried it.
- Favorites (the star) use MediaPlayer's private favorite request in `ios/Connect/Favorites.swift`, because the public API has none on a free Apple ID. Re-test it on a device after major iOS updates.
- iOS exposes the current song only. The Music app's Up Next list is unreadable, so the web remote's queue shows only what Comect queued, tracked in the browser (issue #9). The phone's `state` has no store ID either: the remote matches the playing song by title and artist.
- The web remote shows only what the protocol carries. Home, the Library lists and playlist songs wait for phone data (#7, #8); shuffle, repeat, lyrics, volume and download show disabled.
- Glisse vs Tailwind: Glisse injects its CSS unlayered, which beats every Tailwind utility. `web/index.html` holds a `<style id="glisse-styles">` placeholder that stops the injection, and `web/src/index.css` imports Glisse's CSS into a cascade layer between Tailwind's base and its utilities. Style Glisse components with utility classes, not inline styles.
- `server/web/` is build output (gitignored but for its `.gitignore`). Without a build the server serves a page that says how to build it, so `go build` and `go test` work without Node.

## Workflow

`CONTRIBUTING.md` holds the checks to run, the branch model and the commit format. Read it before the first commit of a session.

- Branch from `develop` and open the pull request into `develop`. `main` receives only merges from `develop`.
- The PR title is the squash commit message and is checked by CI: `type(scope): lowercase summary`.
