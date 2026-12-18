# Comect

Self-hosted remote for Apple Music. The iPhone's Music app stays the player; `ios/` is middleware that obeys the server; `server/` relays WebSocket messages and serves the web remote in `server/web/`.

## Settled decisions

- **The Music app is the player.** The iOS app drives `MPMusicPlayerController.systemMusicPlayer` and stays alive in the background by looping silent audio (`Bridge.setUpSilence`). This was proven on a real iPhone (locked for 10 minutes, and paused for 5). Build on it.
- **No paid Apple Developer Program.** Everything must work with a free Apple ID. That excludes MusicKit and the Apple Music API (personal recommendations, catalog search, user playlist API). Catalog search uses the public iTunes Search API from the server.
- **Small on purpose.** Server: Go standard library plus `github.com/coder/websocket`. Web remote: plain HTML/CSS/JS embedded with `go:embed`, no framework, no build step. A new dependency or build step needs its reason stated in the pull request.

## Protocol

The code is the source of truth; these are the two ends to keep in sync.

- Browser to phone: `{"cmd": ...}`, sent in `server/web/app.js`, handled in `Bridge.handle` (`ios/Connect/Bridge.swift`).
- Phone to browsers: `{"type": "state" | "playlists" | "error"}`, sent by `Bridge`, handled in `handle` in `app.js`. The server replays the latest message of each type to a browser that connects later.
- IDs travel as strings: a `persistentID` is a UInt64 and does not fit a JavaScript number.
- Every HTTP route passes through `auth` in `newServer` (`Authorization: Bearer` header, or `?token=` for browser WebSockets).
- Without `CONNECT_TOKEN` the server generates a token, keeps it in `<user config dir>/comect/token`, and prints pairing links on every start. A pairing link carries the token in the fragment (`/#token=`), which browsers never send to a server; `/api/pair` returns it with a QR code, behind `auth`.

## Gotchas

- `ios/Connect.xcodeproj` is generated. Change `ios/project.yml`, then run `xcodegen generate` in `ios/`; edits made in Xcode's settings UI disappear on the next generate.
- iOS behaviour is only verifiable on a real iPhone. An unsigned `xcodebuild` proves it compiles; report device behaviour as unverified until the user has tried it.
- Favorites (the star) use MediaPlayer's private favorite request in `ios/Connect/Favorites.swift`, because the public API has none on a free Apple ID. Re-test it on a device after major iOS updates.
- iOS exposes the current song only. The Music app's Up Next list is unreadable, so a queue view has to be tracked by Comect itself (issue #9).

## Workflow

`CONTRIBUTING.md` holds the checks to run, the branch model and the commit format. Read it before the first commit of a session.

- Branch from `develop` and open the pull request into `develop`. `main` receives only merges from `develop`.
- The PR title is the squash commit message and is checked by CI: `type(scope): lowercase summary`.
