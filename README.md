<img src="assets/icon.svg" width="64" height="64" alt="">

# Comect

[![CI](https://github.com/bon4to/comect/actions/workflows/ci.yml/badge.svg?branch=develop)](https://github.com/bon4to/comect/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/bon4to/comect)](https://github.com/bon4to/comect/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Control the Music app on your iPhone from any browser, like Spotify Connect for Apple Music. Self-hosted.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/remote-dark.png">
  <img src="assets/screenshots/remote-light.png" width="480" alt="Web remote: now playing, playback controls and Apple Music search results">
</picture>

```
iPhone app ──WebSocket──▶ server (Go, Docker) ◀──WebSocket── browser
drives Music.app           relay + web remote                remote
```

The Music app stays the player. The iPhone app is only middleware: it receives commands and reports what's playing.

## Features

- Now playing with artwork, play/pause, previous/next, seek
- Search Apple Music, then play now, play next, or add to the end of the queue
- Play a library playlist, add a song to a playlist

## Run the server

```sh
export CONNECT_TOKEN=$(openssl rand -hex 24)   # keep this, the phone and browser need it
docker run -d --restart unless-stopped -p 8080:8080 -e CONNECT_TOKEN ghcr.io/bon4to/comect
```

Other ways:

- **Binary:** download the archive for your system from [Releases](https://github.com/bon4to/comect/releases/latest), unpack it, and run `CONNECT_TOKEN=... ./comect`.
- **From source:** `docker compose up -d`, or `cd server && CONNECT_TOKEN=... go run .`

| Variable | Default | |
|---|---|---|
| `CONNECT_TOKEN` | required | Shared secret for the phone and browser |
| `CONNECT_ADDR` | `:8080` | Listen address |
| `CONNECT_COUNTRY` | `us` | Apple Music storefront for search |

Away from home: reach the server through [Tailscale](https://tailscale.com) rather than opening a port. If you do expose it, put it behind HTTPS.

## Install the iPhone app

Needs Xcode and an Apple ID (free works, but the app must be reinstalled every 7 days).

1. `cd ios && xcodegen generate` (`brew install xcodegen`), then open `Connect.xcodeproj`
2. Target **Connect** → Signing & Capabilities: pick your team, set your own team and bundle ID
3. Run on your iPhone, allow Apple Music access
4. Enter the server URL (`http://<server-ip>:8080`) and token, tap Connect

Then open `http://<server-ip>:8080` on your PC and enter the token.

## Limits

- iOS gives no access to the full Up Next list, so the remote can add to the queue but not show it.
- The app plays silent audio in the background so iOS doesn't suspend it. Force-quitting it disconnects the remote.
- Add-to-playlist uses a deprecated API and may only work for some playlists.

## Contributing

Bug reports and pull requests are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md) for how to run, test and submit changes, and [SECURITY.md](SECURITY.md) to report a vulnerability.

## License

[MIT](LICENSE)
