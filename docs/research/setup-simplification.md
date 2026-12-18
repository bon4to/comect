# Setup simplification research

Research for issue #5, "Setup: simple and advanced modes". Everything here was checked on **2026-12-18**. Program rules, fees and library maintenance status change, so re-check the dated items before acting on them.

Claims are cited inline. "Unverified" means I could not confirm the claim from a primary source, and it needs a hands-on test or a second look. Effort figures are my estimates, not measurements.

## 1. Recommendation

### Build for simple mode, in this order

| # | What | Effort | Steps it removes | Risks |
|---|---|---|---|---|
| 1 | **Server runs with no env vars.** If `CONNECT_TOKEN` is unset, generate a token, save it to a file, and print a pairing link plus a QR code of it in the terminal. The link is `http://<lan-ip>:8080/#token=<token>`. | 4 to 5 h | `export CONNECT_TOKEN=...`, finding the LAN IP | The server can guess the wrong address on a multi-homed machine and cannot know the host address inside a Docker bridge network. The token is now visible in terminal scrollback and `docker logs`. |
| 2 | **iPhone app scans the QR.** Add a "Scan" button backed by VisionKit `DataScannerViewController`, parse the pairing link, connect. Also register a `comect://` URL scheme and handle it with `.onOpenURL`. | 3 to 4 h plus a device test | Typing the URL and the 48-character token on the phone | One more permission prompt (camera). Custom URL schemes can be claimed by another app. |
| 3 | **Browser pairs from the link.** `app.js` reads `#token=` from the URL, stores it where it stores the token today, and removes it from the address bar. Add a "Pair a device" panel that shows the same QR, served by an authenticated endpoint. | 2 to 3 h | Pasting the token into the browser. Also gives a place to pair the phone when the terminal is not visible (service, Docker). | If the page is opened as `localhost`, the QR must not contain `localhost`. |
| 4 | **Prebuilt server.** GoReleaser binaries, a GHCR image (both already planned), and a Homebrew tap. | 3 to 4 h | Installing Go or building the Docker image | The macOS binary cannot be notarized without the paid program, so a browser download is blocked by Gatekeeper. Homebrew avoids that. |
| 5 | **Phone reports the storefront.** The app sends a two-letter country code on connect. The server uses it for search when `CONNECT_COUNTRY` is unset. | 1 to 2 h plus a device test | `CONNECT_COUNTRY` | The best API for this is deprecated, and its replacement may not work with a free Personal Team. Needs a test. |
| 6 | **IPA on GitHub Releases plus an AltStore source file.** People install with AltStore Classic or SideStore and their own free Apple ID. | 3 to 4 h of CI work | Xcode, xcodegen, and the weekly rebuild from Xcode | Still expires every 7 days, but refresh becomes automatic. Needs a computer once. Not a 2-minute step. |
| 7 | **Later: Bonjour discovery.** Advertise `_comect._tcp` from Go, browse with `NWBrowser`. | 6 to 8 h | Re-pairing after the server's IP changes | Two more Go modules. Does not work from Docker on macOS or Windows. Not needed for first pairing, because the QR already carries the address. |

Items 1 to 3 are one feature and should ship together. They need one new Go dependency (a QR encoder with no dependencies of its own) and no JavaScript library.

### Keep as advanced only

- `CONNECT_TOKEN`, `CONNECT_ADDR`, `CONNECT_COUNTRY`. They keep working and override the automatic behaviour. Add one new knob, a public URL override (for example `CONNECT_URL`), for Docker and reverse proxies where the server cannot know its own address.
- `compose.yml`. Docker bridge networking hides the host's LAN address from the server, so the Docker path needs either the override or one manual step.
- Manual URL and token entry in the app, as a fallback under the Scan button.
- Remote access: `tailscale serve`, Tailscale Funnel, Cloudflare Tunnel, or your own reverse proxy with HTTPS. Document them, do not build them in.
- Running as a service: ship a sample launchd plist and systemd unit in the README.

### Skip, and why

- **Universal links.** They need the Associated Domains capability, which a free account does not have ([Supported capabilities (iOS)](https://developer.apple.com/help/account/reference/supported-capabilities-ios)), and a public HTTPS domain, which a self-hosted LAN server does not have.
- **Embedding Tailscale with `tsnet`.** The `tailscale.com` module lists about 388 requirements in its `go.mod` (counted today) against Comect's single dependency. `tailscale serve 8080` gives the same result with no code.
- **A `comect.local` hostname.** It needs a full mDNS responder with probing and conflict handling, and it fails in the same places Bonjour discovery fails. The QR already carries the address.
- **One-time pairing codes and per-device tokens, for now.** On plain HTTP anyone who can sniff the LAN reads the token on every connect anyway, so this adds an endpoint, state and UI without closing the main hole. Revisit when the server is reachable from the internet or shared between people.
- **TestFlight, App Store, EU marketplaces, EU Web Distribution.** All need the paid program, and the silent-audio keep-alive is exposed to guideline 2.5.4 on every one of them. Web Distribution has eligibility rules a hobby project does not meet.
- **A service-manager library** (`kardianos/service`). Two sample unit files do the job.
- **Moving the browser to cookie auth.** It is a real hardening step, but not a setup step.

## 2. Proposed simple-mode flow

Assumes items 1 to 5 are built.

| Step | What the user does | Time |
|---|---|---|
| 0 | One time: put the Comect app on the iPhone. | Not in the 2 minutes. See below. |
| 1 | `brew install <tap>/comect`, then `comect`. Or download the binary and run it. | 30 to 60 s |
| 2 | The terminal prints "Open on this computer: `http://localhost:8080/#token=...`" and a QR code. Click the link. The web remote opens, already paired. | 5 s |
| 3 | On the iPhone: open Comect, tap Scan, point at the QR (in the terminal, or in the web remote's "Pair a device" panel). | 10 s |
| 4 | Allow camera, Media & Apple Music, and local network when asked. The app shows "Connected". The web remote shows "iPhone online". | 20 to 30 s, first time only |
| 5 | Press play in the browser. | 5 s |

Steps 1 to 5 take about 1.5 to 2 minutes, so the goal holds **for pairing**. It does not hold end to end, for these reasons:

- **App installation (step 0) cannot fit.** With a free Apple ID the choices are Xcode (about 15 to 30 minutes, needs a Mac) or AltStore/SideStore (about 10 to 15 minutes the first time, needs a Mac or PC once, Developer Mode, and trusting the certificate in Settings). Every faster channel needs the $99/year program. See section 5.
- **The 7-day expiry stays.** AltStore or SideStore can refresh in the background, but the app still dies after 7 days if refresh does not run.
- **macOS Gatekeeper.** Notarizing a Mac binary needs the paid program ([Developer account overview](https://developer.apple.com/help/account/basics/about-your-developer-account), feature table). A binary downloaded with a browser is quarantined. Homebrew or a `curl` install avoids the quarantine flag (GoReleaser documents the quarantine-removal hook for unsigned casks in its [deprecation notes](https://goreleaser.com/resources/deprecations/)).
- **Windows.** A new program that listens on a port triggers a Windows Defender Firewall prompt (unverified from a primary source; expected behaviour). The user must allow private networks.
- **Docker.** Inside a bridge network the server sees a `172.x` address, so the terminal QR would be wrong. The user must open the web remote through the machine's LAN address once, or set the URL override.
- **Guest or client-isolated Wi-Fi.** Phone and server cannot reach each other at all. Only a tunnel fixes that.

## 3. Pairing without typing

### Scanning in the iOS app

**Use VisionKit `DataScannerViewController`.**

- Available from iOS 16. The app's deployment target is iOS 17 (`ios/project.yml`), so no availability check is needed for the API itself ([DataScannerViewController](https://developer.apple.com/documentation/visionkit/datascannerviewcontroller)).
- `isSupported` is true only on devices with an A12 Bionic chip or later ([isSupported](https://developer.apple.com/documentation/visionkit/datascannerviewcontroller/issupported)). The iOS 17 compatibility list starts at the iPhone XR generation ([iPhone models compatible with iOS 17](https://support.apple.com/guide/iphone/iphone-models-compatible-with-ios-17-iphe3fa5df43/17.0/ios/17.0); I read only part of that page), so this should always be true. Keep the check anyway, as Apple's article does.
- Needs `NSCameraUsageDescription` in Info.plist. Without it, camera access is a runtime error. `isAvailable` is false when the user denied the camera or Screen Time restricts it ([Scanning data with the camera](https://developer.apple.com/documentation/visionkit/scanning-data-with-the-camera)).
- QR only: `DataScannerViewController(recognizedDataTypes: [.barcode(symbologies: [.qr])])`, from the same article. In SwiftUI it needs a small `UIViewControllerRepresentable` wrapper.

**AVFoundation is the fallback, not needed here.** `AVCaptureMetadataOutput` exists since iOS 6 and the `.qr` type since iOS 7 ([AVCaptureMetadataOutput](https://developer.apple.com/documentation/avfoundation/avcapturemetadataoutput), [qr](https://developer.apple.com/documentation/avfoundation/avmetadataobject/objecttype/qr)). It has no chip requirement but needs a capture session, a preview layer and a delegate. It only pays off if the deployment target drops below iOS 16.

### Scanning with the system Camera app

- **Custom URL scheme.** Register `comect` under URL Types and handle the URL with `.onOpenURL`, which receives both custom URLs and universal links ([onOpenURL](https://developer.apple.com/documentation/swiftui/view/onopenurl(perform:))). No capability or paid account is involved.
- **Apple's caveats.** Apple says universal links are "strongly recommended" over custom schemes. It also says "If multiple apps register the same scheme, the app the system targets is undefined", and warns to validate every parameter ([Defining a custom URL scheme for your app](https://developer.apple.com/documentation/xcode/defining-a-custom-url-scheme-for-your-app)). For Comect this means another app on the phone could receive a `comect://` link and the token in it.
- **Does the Camera app open a custom-scheme QR? Unverified.** Apple's own material on Camera QR codes covers web links, `geo`, `sms`, `mailto`, `tel`, contacts and calendar events, and tells developers to use universal links to reach their app ([QR Code Recognition on iOS 11](https://developer.apple.com/videos/play/tech-talks/206/)). It does not mention custom schemes. Test this on a device before relying on it.
- **Universal links are not possible with a free Personal Team.** They need the Associated Domains capability. Apple's capability table shows it for the Apple Developer Program and the Enterprise Program, and not for the free "Apple Developer" tier ([Supported capabilities (iOS)](https://developer.apple.com/help/account/reference/supported-capabilities-ios)). They also need an `apple-app-site-association` file on an HTTPS domain the developer controls ([Allowing apps and websites to link to your content](https://developer.apple.com/documentation/xcode/allowing-apps-and-websites-to-link-to-your-content)), which a server at `192.168.x.y` cannot provide.

**Design that avoids the unverified part:** put the plain web link in the QR, `http://<host>:8080/#token=<token>`.

- The in-app scanner reads it directly: origin becomes the server URL, the fragment becomes the token. This is the main path.
- The system Camera opens it in Safari, which is documented behaviour for web links. The phone then shows the web remote, already paired. That page can offer an "Open in Comect" button that links to `comect://pair?url=...&token=...`.
- One QR format serves the phone, other browsers, and the terminal.

### Pairing the browser without pasting

- **Put the token in the URL fragment.** A fragment is not sent to the server: it "is separated from the rest of the URI prior to a dereference" and is handled "solely by the user agent" ([RFC 3986, section 3.5](https://www.rfc-editor.org/rfc/rfc3986#section-3.5)). So it does not reach the Go server's request line, a reverse proxy's access log, or a `Referer` header.
- **Then store it and clean the URL.** `server/web/app.js` already keeps the token in `localStorage` under `connectToken` and falls back to `prompt()`. The change is: read `location.hash` first, save it, then call `history.replaceState` so the token does not stay in the address bar or history.
- **Precedent.** Jupyter Server generates a token at start and logs a ready-to-click URL containing it ([Security in the Jupyter Server](https://jupyter-server.readthedocs.io/en/latest/operators/security.html)). Jupyter uses a query parameter. The fragment is the safer variant of the same idea.
- **Cookie instead of localStorage.** The browser WebSocket API cannot set request headers, which is why `server/main.go` accepts `?token=` (comment at `server/main.go:48`). A cookie set by a login request would be sent on the WebSocket handshake and would keep the token out of URLs and out of reach of page scripts. It is more code on both sides. I rate it as hardening for later, not as setup work.

### What a token-in-QR design exposes

The token is the only credential. Whoever has it can control playback, read what is playing and the playlist names, add songs to playlists, and use the search proxy. It gives no access to the Apple account.

| Exposure | Applies today? | Changed by the QR design? |
|---|---|---|
| Anyone who can sniff the LAN reads the token. Traffic is plain `http`/`ws`; the browser sends `?token=` and the phone sends a `Bearer` header. | Yes | No. Only HTTPS fixes it. |
| Token visible in terminal scrollback, `docker logs`, journald. | Partly (shell history of `export`) | Worse: it is printed. Print it on first run and on request, not on every start. |
| Someone photographs the QR on the screen. | No | New. Show the QR only on request, behind the token. |
| Token left in browser history. | No | New, unless the page calls `history.replaceState`. |
| Another app claims `comect://`. | No | New, only on the Safari hand-off path. The in-app scanner is not affected. |

### Is a one-time code exchanged for per-device tokens worth it?

What it would buy: a photographed QR is useless after first use, one device can be revoked, and the long-lived secret is never displayed.

What it costs: a device table that must persist, an exchange endpoint that is unauthenticated by nature and so needs expiry and rate limiting, and a "devices" screen. About 6 to 8 hours.

**Verdict: not for the first version.** The token is 24 random bytes, so guessing is not a risk, and the sniffing exposure above remains either way. A simple revoke exists already: delete the token file, restart, pair again. Build the exchange when the server is put on the internet (Funnel, a tunnel) or used by more than one person.

### How comparable self-hosted projects pair

| Project | Mechanism | Note for Comect |
|---|---|---|
| Home Assistant | The companion app finds servers on the LAN, then the user logs in with their account. The server advertises `_home-assistant._tcp` ([zeroconf `const.py`](https://github.com/home-assistant/core/blob/dev/homeassistant/components/zeroconf/const.py)) and the iOS app declares that type in `NSBonjourServices` ([Info.plist](https://github.com/home-assistant/iOS/blob/master/Sources/App/Resources/Info.plist)). Login is OAuth 2 with an authorization code, PKCE, a 30-minute access token and a refresh token; the official apps use the `homeassistant://auth-callback` custom scheme ([Authentication API](https://developers.home-assistant.io/docs/auth_api/), [native app setup](https://developers.home-assistant.io/docs/api/native-app-integration/setup/)). If discovery fails the user types the address ([Companion getting started](https://companion.home-assistant.io/docs/getting_started/)). | Shows that a large project ships a custom-scheme callback and treats discovery as best effort with a manual fallback. Its auth depends on user accounts, which Comect does not have. |
| Jellyfin Quick Connect | The new device shows a 6-character code. The user types it into a device that is already signed in ([Quick Connect docs](https://jellyfin.org/docs/general/server/quick-connect/)). In the source the code is 6 digits and requests expire after 10 minutes ([`QuickConnectManager.cs`](https://github.com/jellyfin/jellyfin/blob/master/Emby.Server.Implementations/QuickConnect/QuickConnectManager.cs): `CodeLength = 6`, `Timeout = 10`). | The model to copy if Comect ever adds pairing without a camera: the phone shows a code, the already-paired browser approves it. |
| Syncthing | Each device has an ID derived from the SHA-256 of its certificate. Devices find each other on the LAN with periodic UDP broadcasts to port 21027 ([Understanding Device IDs](https://docs.syncthing.net/dev/device-ids.html), [Local Discovery v4](https://docs.syncthing.net/specs/localdisco-v4.html)). The GUI shows the ID as a QR code (unverified from the docs I read; from use of the product). | What is shared is a public identifier, not a secret, so a leaked QR is harmless. That needs keys and TLS on both sides, which is far more than Comect needs. |
| Tailscale | Devices join by opening a login URL. `tailscale up --qr` prints "a QR code for the web login URL" in the terminal ([tailscale up](https://tailscale.com/docs/reference/tailscale-cli/up)). Auth keys are one-off or reusable, expire after 1 to 90 days, and the docs warn that reusable keys "can be very dangerous if stolen" ([Auth keys](https://tailscale.com/docs/features/access-control/auth-keys)). | Precedent for a QR in the terminal. Also a reminder that a reusable secret, which is what Comect's token is, deserves care. |
| Jupyter Server | Prints a URL with the token at start ([security docs](https://jupyter-server.readthedocs.io/en/latest/operators/security.html)). | Closest match to recommendation 1. |

## 4. Zero-config discovery on the LAN

**Short version:** it works on a native install on a home network, it does not work from Docker Desktop, and Comect does not need it to pair. Its real value is surviving a change of the server's IP address.

### Advertising from Go

Status read from each repository on 2026-12-18 (last commit from the commit feed, dependencies from `go.mod`). None is archived.

| Library | Last commit | Requires | Notes |
|---|---|---|---|
| [`grandcat/zeroconf`](https://github.com/grandcat/zeroconf) | 2023-01-19 | `miekg/dns`, `x/net`, `cenkalti/backoff`, `pkg/errors` | Stale. README says it "does not support all requirements yet" of RFC 6762/6763 and is untested against Apple's Bonjour. |
| [`libp2p/zeroconf`](https://github.com/libp2p/zeroconf) (v2) | 2025-03-28 | `miekg/dns`, `x/net` | Fork of grandcat with fewer dependencies. Same README caveats. |
| [`betamos/zeroconf`](https://github.com/betamos/zeroconf) | 2025-02-08 | `miekg/dns`, `x/net` | Another fork. |
| [`hashicorp/mdns`](https://github.com/hashicorp/mdns) | 2026-11-02 | `miekg/dns`, `x/net` | Most recently maintained. Describes itself as a "simple mDNS client/server library". Publishing a service is two calls. The README makes no claim about probing or conflict handling. |
| [`brutella/dnssd`](https://github.com/brutella/dnssd) | 2026-02-27 | `miekg/dns`, `x/net`, `vishvananda/netlink` | The README says the responder "probes for the service instance name and host name to be unique in the network" before announcing, which is what RFC 6762 section 8 requires. Supports a custom host name. |
| [`pion/mdns`](https://github.com/pion/mdns) (v2) | 2026-11-23 | `pion/logging`, `pion/transport`, `x/net` | Not evaluated for service advertising. |

- Every option adds at least `miekg/dns` and `golang.org/x/net`. The server goes from one dependency to three or more.
- If this is built: `hashicorp/mdns` for the smallest and most current dependency, `brutella/dnssd` if standards behaviour (probing) matters more.
- The hashicorp README states the limit plainly: "many networks restrict the use of multicasting, which prevents mDNS from functioning."

### Browsing from iOS

- `NWBrowser` is available from iOS 13 ([NWBrowser](https://developer.apple.com/documentation/network/nwbrowser)).
- Info.plist needs `NSBonjourServices` listing the type, for example `_comect._tcp` ([NSBonjourServices](https://developer.apple.com/documentation/bundleresources/information-property-list/nsbonjourservices)), and `NSLocalNetworkUsageDescription`, which Comect already has ([NSLocalNetworkUsageDescription](https://developer.apple.com/documentation/bundleresources/information-property-list/nslocalnetworkusagedescription)).
- **The permission prompt.** The first local network operation shows the local network alert. Browsing for Bonjour services, resolving a `.local` name, and making a TCP connection to a LAN address all count ([TN3179](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy)). Comect already triggers this prompt when it connects to the server, so Bonjour adds no new prompt.
- **The first attempt can fail.** TN3179 says the system "may deny the operation immediately, before the user has responded to the alert", and that an app in the background with undetermined permission is denied without any alert. Retry logic is needed; `Bridge.swift` already retries every 3 seconds.
- **No special entitlement for a declared type.** TN3179 requires the multicast entitlement for "working with arbitrary Bonjour service types" and "browsing for all advertised service types". My reading is that browsing one type declared in `NSBonjourServices` does not need it. Home Assistant's app does exactly this.
- **Extra work on the connection.** `NWBrowser` returns a service endpoint ([result.endpoint](https://developer.apple.com/documentation/network/nwbrowser/result/endpoint)), not a host and port. `Bridge.swift` uses `URLSessionWebSocketTask`, which needs a URL. Either resolve the service first or move the socket to `NWConnection` with [`NWProtocolWebSocket`](https://developer.apple.com/documentation/network/nwprotocolwebsocket). This is why the estimate is 6 to 8 hours.

### Known blockers

- **Docker, bridge network (today's `compose.yml`).** The container has its own network namespace behind NAT. Multicast on the LAN does not reach it.
- **Docker, `network_mode: host` on Linux.** The container shares the host's network stack ([Host network driver](https://docs.docker.com/engine/network/drivers/host/)), so mDNS can work. Published ports are ignored in this mode.
- **Docker Desktop on macOS and Windows.** Host networking exists from version 4.34 as an opt-in setting that requires signing in. Docker lists these limits: it "works on layer 4", and "processes inside the container cannot bind to the IP addresses of the host because the container has no direct access to the interfaces of the host" (same page). A responder that cannot join the multicast group on the host's LAN interface cannot advertise. That conclusion is my inference from the documented limits; I did not test it.
- **Windows.** Windows has native mDNS since Windows 10 version 1703, several programs can listen on UDP 5353 at once, and the firewall has built-in "mDNS (UDP-In)" rules ([Microsoft networking blog, "mDNS in the Enterprise"](https://techcommunity.microsoft.com/blog/networkingblog/mdns-in-the-enterprise/3275777)). Whether a third-party Go responder passes the firewall without its own rule is unverified.
- **Guest or client-isolated Wi-Fi.** The access point blocks traffic between clients. Neither mDNS nor a direct connection works. No change to Comect fixes this; a tunnel does.
- **Local network permission denied on the iPhone.** Nothing local works until the user turns it on in Settings.

### Is a `comect.local` hostname realistic?

Only partly, and it is not worth building now.

- The standard allows it: any host may claim a name of the form `single-label.local`, "provided that the chosen host name is not already in use on that link" ([RFC 6762, section 3](https://www.rfc-editor.org/rfc/rfc6762#section-3)).
- A responder must probe before using the name and handle conflicts ([RFC 6762, sections 8 and 9](https://www.rfc-editor.org/rfc/rfc6762#section-8)). Two Comect servers on one LAN would conflict, and one would need a different name.
- It fails in the same places as discovery: Docker Desktop, isolated Wi-Fi.
- It does not remove the token, so the user still needs the QR or the link.
- iOS accepts plain `http` to `.local` names with the key Comect already sets (see section 6).

**Cheaper alternative, no new dependency:** macOS already publishes the machine's own `<hostname>.local` name. The pairing link could use that name instead of the IP when it resolves, which would survive DHCP changes. Whether Linux (needs Avahi) and Windows publish a usable name by default is unverified.

## 5. Getting the iOS app onto a phone without Xcode

### Options

| Channel | Needs $99/year | Who can install | Expiry and refresh | Review | Does Comect's design survive? |
|---|---|---|---|---|---|
| Xcode with a Personal Team (today) | No | Anyone with a Mac and Xcode | Profile expires 7 days after issue; rebuild and reinstall | None | Yes, verified on a real iPhone |
| AltStore Classic, unsigned IPA from Releases | No | Anyone with a Mac or Windows PC and an Apple ID | 7 days; AltStore refreshes in the background | None | Expected yes; unverified on a device |
| SideStore, same IPA | No | Same; computer needed only for the first install | 7 days; refreshes on the phone | None | Expected yes; unverified on a device |
| TestFlight internal | **Yes** | Up to 100 members of the developer's own App Store Connect team | Each build lasts 90 days | Apple describes review only for external testers | Yes, but it is not a public channel |
| TestFlight external or public link | **Yes** | Up to 10,000 testers | Each build lasts 90 days; upload a new one before then | First build reviewed against the App Review Guidelines | At risk under 2.5.4 |
| App Store, public or unlisted | **Yes** | Everyone | None | Full App Review | At risk under 2.5.4 |
| Ad hoc | **Yes** | Up to 100 registered iPhones per membership year | Unverified (not checked) | None | Yes, but every phone must be registered by the developer |
| Alternative marketplace such as AltStore PAL | **Yes** | Users in the EU, Japan and Brazil | None | Notarization review | At risk: 2.5.4 is part of the notarization subset |
| Web Distribution (EU) | **Yes**, plus eligibility | Users in the EU | None | Notarization review | Not available to this project |

### Free Apple ID limits

From Apple's [Developer account overview](https://developer.apple.com/help/account/basics/about-your-developer-account), "Enable a personal team in Xcode":

- Up to 10 App IDs, which expire after 7 days.
- Up to 3 devices, which expire after 7 days.
- Up to 3 apps per device. Provisioning profiles "expire 7 days from issuance. You'll need to rebuild and reinstall your app to your device after expiration."
- The feature table on that page shows TestFlight, App Store Connect, "Certificates, Identifiers & Profiles" and Mac software notarization only for paid members.

### AltStore Classic and SideStore

Both sign an IPA with the user's own Apple ID, so the limits above apply to them too.

- **AltStore Classic.** "Apps expire after 7 days", there is a "3 app install limit", and capabilities are "limited" compared with a notarized app ([AltStore PAL v. AltStore Classic](https://faq.altstore.io/altstore-pal-v.-altstore-classic)). The developer side costs nothing: host the `.ipa` and a JSON "source" file, with no Apple review and no paid account ([Distribute with AltStore Classic](https://faq.altstore.io/developers/distribute-with-altstore-classic), [Make a Source](https://faq.altstore.io/developers/make-a-source)).
- **Refresh.** AltStore refreshes apps in the background when the phone is on the same Wi-Fi as a computer running AltServer, or plugged in over USB. AltStore recommends starting AltServer at login ([AltServer](https://faq.altstore.io/altstore-classic/altserver)). A newer option, "Remote AltServers", refreshes with no computer, using the LocalDevVPN app while on Wi-Fi ([Remote AltServers](https://faq.altstore.io/altstore-classic/remote-altservers)).
- **First install.** AltServer on macOS 11 or later, or on Windows with iTunes; connect the phone by cable; sign in with the Apple ID; trust the certificate in Settings; turn on Developer Mode ([macOS steps](https://faq.altstore.io/altstore-classic/how-to-install-altstore-macos), [Windows steps](https://faq.altstore.io/altstore-classic/how-to-install-altstore-windows)). I estimate 10 to 15 minutes.
- **SideStore.** A fork of AltStore whose goal is that "you only need a computer once during installation". It needs iOS 15 or later, a computer for the first install, Wi-Fi, and the LocalDevVPN app turned on "any time you wish to install, update, or refresh apps". With a free account it can install 3 apps including itself, and 10 App IDs per week ([Prerequisites](https://docs.sidestore.io/docs/installation/prerequisites), [FAQ](https://docs.sidestore.io/docs/faq)). Its docs describe it as a public beta.
- **Does the keep-alive survive?** The app needs only the `audio` background mode. Apple's capability table lists "Background modes" as available to the free tier ([Supported capabilities (iOS)](https://developer.apple.com/help/account/reference/supported-capabilities-ios)), and that is what the Xcode build uses today. So a build re-signed by AltStore or SideStore should behave the same. Not tested.
- **Slot cost.** The store app itself uses one of the 3 app slots. Comect uses a second.

### TestFlight

- Internal testers: up to 100 members of the developer's team who hold an App Store Connect role. External testers: up to 10,000, by email or by public link. The first build must be approved by App Review before external testing starts ([TestFlight](https://developer.apple.com/testflight/)).
- "You can test a build for up to 90 days." When the first build is added to a group it "gets sent to App Review to make sure it follows the App Review Guidelines" ([TestFlight overview](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/)).
- TestFlight is a paid-member feature (feature table in the Developer account overview).
- So the public-link route needs the paid program, a new upload at least every 90 days, and a pass through review.

### The App Review risk for this design

- Guideline 2.5.4: "Multitasking apps may only use background services for their intended purposes: VoIP, audio playback, location, task completion, local notifications, etc." ([App Review Guidelines](https://developer.apple.com/app-store/review/guidelines/), page dated October 16, 2026). Comect plays silence to stay alive, which is not audio playback in the intended sense.
- On the guidelines page 2.5.4 carries the "ASR & NR" marker, which means it applies to App Store Review and to Notarization Review. Apple describes notarization as evaluating apps against "a subset of the App Review Guidelines" ([Submit for Notarization](https://developer.apple.com/help/app-store-connect/managing-alternative-distribution/submit-for-notarization/)). So the same rule applies on alternative marketplaces.
- Developers report rejections for exactly this pattern, with the wording that the app declares `audio` in `UIBackgroundModes` "but did not include features that require persistent audio". **Unverified:** the source is Apple Developer Forums threads ([95216](https://developer.apple.com/forums/thread/95216), [105443](https://developer.apple.com/forums/thread/105443)) that I could not open directly, because the forum blocks automated requests. I saw them only as search-result summaries.
- Guideline 4.5.2 (Apple Music) also applies to a reviewed build: users "must initiate the playback of an Apple Music stream and be able to navigate using standard media controls", and the app may not monetise access to Apple Music (same guidelines page). A remote control that the user operates fits the first part.
- Nobody can know the outcome without submitting. Treat every reviewed channel as likely to require a different keep-alive design.

### EU alternative distribution under the DMA

Apple changed the EU rules in 2026. From [Changes for apps in the European Union](https://developer.apple.com/support/dma-and-apps-in-the-eu/):

- New terms came with the license agreement of August 18, 2026 and took effect October 1, 2026.
- The **Core Technology Fee is gone.** It was replaced by the Core Technology Commission, "a simple 5% commission on digital transactions in apps distributed outside the App Store". A free app with no purchases owes nothing.
- "Companies are no longer required to have a legal entity or be established in the EU to operate an alternative app marketplace or use Web Distribution." Where the maintainer lives does not decide eligibility. AltStore says the same about its marketplace: "You can distribute apps with AltStore PAL from anywhere" ([Distribute with AltStore PAL](https://faq.altstore.io/developers/distribute-with-altstore-pal)).
- What does matter is where the **user** is. Installation is for users in the EU. Apple says iOS 27.2 will let an EU user keep installing for 90 days while travelling outside it.
- All alternative distribution needs Notarization, which is submitted through App Store Connect, a paid-member tool.

**Distributing on a marketplace (for example AltStore PAL).** Needs a paid Apple Developer account: "You will still submit apps through App Store Connect using your paid Apple Developer account." Available to users in the EU, Japan and Brazil. Apps do not expire and have no 3-app limit ([AltStore PAL v. Classic](https://faq.altstore.io/altstore-pal-v.-altstore-classic), [Fees](https://faq.altstore.io/developers/fees)). Apple opened the same model in Japan with iOS 26.2 and in Brazil with iOS 26.5 ([Japan](https://developer.apple.com/support/app-distribution-in-japan/), [Brazil](https://developer.apple.com/support/app-distribution-in-brazil/)).

**Web Distribution.** Needs iOS 17.5 or later, a registered domain, and Apple's authorisation. The developer must meet one of these criteria ([Web Distribution in the EU](https://developer.apple.com/support/web-distribution-eu/)):

- a nonprofit, school or government body with an approved fee waiver;
- a Dun & Bradstreet score in the "Low Risk" or "Below Average Risk" band;
- a stock exchange listing;
- funding from a venture capital firm on one of the named lists;
- a stand-by letter of credit for USD 1,000,000;
- a financial audit with an unqualified opinion from the last three years;
- two continuous years in the program and an app with more than one million first annual installs.

A personal open-source project meets none of these, so Web Distribution is out even with the paid program.

### MusicKit and entitlements across channels

- `MPMusicPlayerController.systemMusicPlayer` "employs the Music app on your behalf" ([systemMusicPlayer](https://developer.apple.com/documentation/mediaplayer/mpmusicplayercontroller/systemmusicplayer)). Access to the library needs the `NSAppleMusicUsageDescription` string and the user's consent ([NSAppleMusicUsageDescription](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapplemusicusagedescription)). Neither appears as a capability in Apple's table, so nothing changes between Xcode, AltStore, TestFlight or a marketplace.
- MusicKit for Swift is different. Its setup requires creating an explicit App ID in "Certificates, Identifiers, and Profiles" and ticking the MusicKit app service ([Using MusicKit to integrate with Apple Music](https://developer.apple.com/documentation/musickit/using-musickit-to-integrate-with-apple-music)). That portal is for paid members only. So MusicKit stays out of reach on a free account, which matches the project's current choice.
- **Unverified:** I recall that AltStore and SideStore rewrite the bundle ID so it is unique per Apple ID. That would not affect the URL scheme or the background mode, but it would break anything tied to a registered App ID. Check before depending on a bundle ID.

## 6. Simpler server install

### Packaging

- **Binaries and image.** GoReleaser and GHCR are already planned. The server is one static binary with the web UI embedded (`//go:embed web`), so there is nothing else to ship.
- **Homebrew.** GoReleaser deprecated the `brews` section in favour of `homebrew_casks`, softly from v2.10 and fully from v2.16. For a binary that is not signed and notarized it documents a post-install hook that removes the `com.apple.quarantine` attribute ([GoReleaser deprecations](https://goreleaser.com/resources/deprecations/), [Homebrew Casks](https://goreleaser.com/customization/publish/homebrew_casks/)).
- **Cask or formula?** A cask installs the prebuilt binary. `brew services` works with a formula's service definition, and the cask `service` stanza is for macOS Services menu items, not launchd jobs ([Cask Cookbook](https://docs.brew.sh/Cask-Cookbook), [Formula Cookbook](https://docs.brew.sh/Formula-Cookbook)). So a generated cask gives an easy install but no `brew services start comect`. A hand-written formula in the tap would give both, at the cost of maintaining it.

### First run with no env vars

Proposed behaviour, smallest version:

1. If `CONNECT_TOKEN` is set, use it. Nothing changes for current users.
2. Otherwise read the token from a file in the data directory. If it is missing, generate 24 random bytes, write the file with mode `0600`, and treat this as the first run.
3. Work out a pairing URL: the override if set, else the address of the default-route interface.
4. On the first run, print the local link, the pairing link, and a QR of the pairing link.
5. Serve the same QR from an endpoint that requires the token, for the web remote's "Pair a device" panel. Build that QR from the request's `Host` header unless it is a loopback name, so it is correct when the page is reached through the LAN address or a proxy.

Details that matter:

- **Data directory in Docker.** The image runs as `nonroot` on distroless (`server/Dockerfile`). The token file needs a writable volume, or the token changes whenever the container is recreated and every device must pair again.
- **Printing.** The token in a log is an exposure (section 3). Print the links when the token is created, and offer a way to print them again on request, instead of printing on every start.
- **QR library.** One small dependency covers both the terminal and the web panel:

| Library | Last commit | Requires | Terminal output | PNG |
|---|---|---|---|---|
| [`skip2/go-qrcode`](https://github.com/skip2/go-qrcode) | 2020-06-17 | nothing | `ToSmallString` | `Encode` |
| [`piglig/go-qr`](https://github.com/piglig/go-qr) (v2) | 2026-10-19 | nothing | not checked | not checked |
| [`rsc.io/qr`](https://github.com/rsc/qr) | 2022-04-17 | nothing | write about 15 lines by hand | yes |
| [`mdp/qrterminal`](https://github.com/mdp/qrterminal) (v4) | 2026-09-08 | `rsc.io/qr`, `go-colorable`, `x/term` | yes | no |

  `skip2/go-qrcode` is the least code: no dependencies, and one module gives both outputs. It has not changed since 2020, which is acceptable for a fixed standard. `piglig/go-qr` is the choice if active maintenance matters more; check its API first.
- **No JavaScript QR library.** Rendering on the server keeps the web UI dependency-free.

### What must never be reachable without the token

- The pairing endpoint and the QR image. Both reveal the token.
- `/ws` and `/api/search`. Both are protected today; an open `/api/search` would be a public proxy to the iTunes Search API.
- The token must never be written into the HTML, JavaScript or any other static file the server sends.
- Do not add a "pairing window" in which the first device to connect is accepted without the token. The static web UI itself can stay public, because it contains no secret.

### Running as a service

- **macOS.** A LaunchAgent plist in `~/Library/LaunchAgents`. One caveat from Apple: a launchd agent, unlike a daemon, is subject to local network privacy on macOS 15 and later, and making outgoing LAN connections would need the user's approval. Listening for incoming TCP connections does not require local network access ([TN3179](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy)). Comect's server only listens on the LAN, so this should not bite, but Bonjour advertising would.
- **Linux.** A systemd unit, either system-wide or as a user unit. Not researched further; standard practice.
- **Windows.** A Go program must implement the service protocol to run under the Service Control Manager, or be started by Task Scheduler at logon. Not researched further. `kardianos/service` wraps all three platforms (last commit 2026-08-29, requires `golang.org/x/sys`), but a library is more than this needs.
- A service has no visible terminal. That is the reason recommendation 3 puts the QR in the web remote as well.

### Remote access without port forwarding, and what iOS allows

The app's Info.plist sets only `NSAllowsLocalNetworking`. Apple documents its scope precisely ([NSAllowsLocalNetworking](https://developer.apple.com/documentation/bundleresources/information-property-list/nsapptransportsecurity/nsallowslocalnetworking)):

- It lets the app connect to "unqualified domains, `.local` domains, and IP addresses using IPv4 or IPv6" without TLS.
- From iOS 17, App Transport Security "no longer allows connections to IP addresses by default". Since the deployment target is iOS 17, **this key is what makes `http://192.168.x.y:8080` work at all. Do not remove it.**
- Everything else must be HTTPS with a certificate from a trusted authority. ATS applies to the URL Loading System, which includes `URLSession`; it does not apply to the Network framework ([Preventing Insecure Network Connections](https://developer.apple.com/documentation/security/preventing-insecure-network-connections)).

| Option | URL the phone uses | Allowed by today's Info.plist? | Phone needs extra app | Notes |
|---|---|---|---|---|
| LAN IP | `http://192.168.x.y:8080` | Yes | No | Today's setup |
| `.local` name | `http://mac.local:8080` | Yes | No | Survives IP changes |
| Tailscale IP | `http://100.x.y.z:8080` | Yes by the wording (an IP address). Unverified on a device. | Tailscale | No server changes |
| Tailscale short name | `http://myserver:8080` | Yes by the wording (unqualified name). Unverified. | Tailscale | Needs MagicDNS |
| Tailscale full name over HTTP | `http://myserver.tailnet.ts.net:8080` | **No**, ATS blocks it | Tailscale | Use Serve |
| Tailscale Serve | `https://myserver.tailnet.ts.net` | Yes | Tailscale | `tailscale serve 8080`. Needs HTTPS certificates enabled for the tailnet ([Serve](https://tailscale.com/docs/features/tailscale-serve)). Recommended. |
| Tailscale Funnel | `https://myserver.tailnet.ts.net` | Yes | No | Public internet. Ports 443, 8443 or 10000 only, TLS only, in beta, bandwidth limited ([Funnel](https://tailscale.com/docs/features/tailscale-funnel)). The token becomes the only barrier. |
| Cloudflare Quick Tunnel | `https://<random>.trycloudflare.com` | Yes | No | No account needed. "For testing and development", no uptime guarantee, 200 in-flight requests, and "the hostname changes each time", so pairing breaks on restart ([Quick Tunnels](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/)). |
| Cloudflare named tunnel | `https://comect.example.com` | Yes | No | Needs a Cloudflare account and "a domain on Cloudflare" ([Tunnel setup](https://developers.cloudflare.com/tunnel/setup/)). |

More points:

- Apple's ATS pages talk about HTTP. The app connects with `ws://` through `URLSessionWebSocketTask`, and I assume ATS treats that like `http://`. That assumption is behind the "No" in the table and is unverified.
- Both clients already handle HTTPS. `Bridge.swift:43` maps `https` to `wss`, and `app.js` picks `wss` when the page is served over HTTPS.
- Cloudflare proxies WebSocket connections ([WebSockets](https://developers.cloudflare.com/network/websockets/)). The Quick Tunnel page lists Server-Sent Events as unsupported and does not mention WebSockets either way, so WebSockets over a Quick Tunnel are unverified.
- Local network privacy does not apply to VPN interfaces: Apple's definition of a local network covers "Wi-Fi and Ethernet, but not cellular (WWAN) or VPN" ([TN3179](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy)).
- **`tsnet`.** It embeds a Tailscale node in the Go program. `Server.Start` prints a login URL unless an auth key is given, and the package offers `Listen`, `ListenTLS` and `ListenFunnel` ([tsnet docs](https://tailscale.com/docs/features/tsnet), [package reference](https://pkg.go.dev/tailscale.com/tsnet)). It would let Comect join a tailnet with no separate Tailscale install on the server. The price is the dependency tree described in section 1. Not worth it while `tailscale serve` exists.
- Any option that puts the server on the public internet (Funnel, Cloudflare) changes the threat model. That is the point at which per-device tokens and rate limiting become worth building.

## 7. Storefront without asking

The server needs a two-letter code: the iTunes Search API's `country` parameter is "the two-letter country code for the store you want to search", default `US` ([iTunes Search API](https://performance-partners.apple.com/search-api)).

| API | Returns | Permission | Status | Works on a free Personal Team? |
|---|---|---|---|---|
| `SKCloudServiceController.requestStorefrontCountryCode` | "the country code for the storefront associated with a customer's iTunes account" | Media & Apple Music, which the app already requests ([Requesting Access to Apple Music Library](https://developer.apple.com/documentation/storekit/requesting-access-to-apple-music-library)) | Deprecated in iOS 18 ([docs](https://developer.apple.com/documentation/storekit/skcloudservicecontroller/requeststorefrontcountrycode(completionhandler:))) | No entitlement is documented. Unverified on a device. |
| `MusicDataRequest.currentCountryCode` (MusicKit) | "the current country code for the user's Apple Music account" | MusicKit authorisation | Current; Apple names it as the replacement ([docs](https://developer.apple.com/documentation/musickit/musicdatarequest/currentcountrycode)) | Unverified. MusicKit setup needs an app service that free accounts cannot enable (section 5). |
| `Storefront.current?.countryCode` (StoreKit 2) | App Store storefront, three-letter ISO 3166-1 alpha-3 ([docs](https://developer.apple.com/documentation/storekit/storefront/countrycode)) | None | Current | Unverified whether it returns a value in a sideloaded build. |
| `Locale.current.region` | The device's region setting, two letters | None | Current | Yes |

Notes:

- The first two give the real Apple Music storefront. The StoreKit 2 value is the App Store storefront. That is usually the same account and country, but Apple does not say so, and it would need a three-to-two-letter mapping. Apple also says not to store it, because it "can change at any time" ([Storefront](https://developer.apple.com/documentation/storekit/storefront)).
- `Locale` is a guess. A person can use a Polish account on a phone set to another region.
- The docs do not state the exact format returned by `requestStorefrontCountryCode` (case, two letters). Check on a device.

**Recommendation:** call `requestStorefrontCountryCode` after the music authorisation that `Bridge.start` already performs, fall back to `Locale.current.region`, lowercase the result, and send it to the server when the socket connects. Accept the deprecation warning for now.

**Server side:** use the phone's value when `CONNECT_COUNTRY` is unset, else `us` as today. The hub already keeps the latest phone message of each type (`hub.last` in `server/main.go`), so a new message type is stored without new state. A query parameter on the phone's `/ws` URL is the other option. Either is about 15 lines.

## 8. Open questions

Decisions for the maintainer:

1. **Is $99/year on the table?** Without it, the app install stays at "Xcode or a sideloading tool, renewed every 7 days". With it, TestFlight public links become possible, but the silent-audio keep-alive may not pass review, so the money could buy nothing.
2. **Docker in simple mode?** Either simple mode means the native binary and Docker is advanced, or add the public URL override and document one extra step.
3. **Print the pairing link on every start or only on first run?** Every start is friendlier. First run only keeps the token out of long-lived logs.
4. **Open the browser automatically on first run?** Saves one click. It also passes the token on a command line.
5. **Formula or cask in the tap?** Cask is generated by GoReleaser. A formula gives `brew services`.
6. **Which QR library:** `skip2/go-qrcode` (frozen, smallest) or `piglig/go-qr` (active)?
7. **Keep the token in `UserDefaults` on the phone, or move it to the Keychain?** Not a setup question, but pairing code is the moment to decide.

Hands-on tests, each a few minutes on a real iPhone:

1. Does the system Camera offer to open a `comect://` QR code? If yes, the Safari hand-off page is unnecessary.
2. Does `requestStorefrontCountryCode` return a value on a Personal Team build, and in what format? Does `MusicDataRequest.currentCountryCode` work at all there?
3. Does an AltStore or SideStore install keep the background keep-alive working, and does background refresh really renew Comect before day 7?
4. Does plain `ws://100.x.y.z:8080` to a Tailscale address connect with the current Info.plist?
5. Does the first connection attempt fail while the local network alert is on screen, and does the existing 3-second retry recover?
6. On Windows and macOS, what does a first run of the unsigned binary look like (SmartScreen, firewall prompt, Gatekeeper)? Time it, because this decides whether step 1 of the flow fits in a minute.
7. If Bonjour is built later: does advertising work from the Linux container with `network_mode: host`, and does it fail on Docker Desktop as the documented limits suggest?
