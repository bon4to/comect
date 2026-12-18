import AVFoundation
@preconcurrency import MediaPlayer
import UIKit

/// Connects to the self-hosted server and drives the Music app on its behalf.
@MainActor
final class Bridge: ObservableObject {
    @Published var status = "Disconnected"
    @Published private(set) var running = false

    private let player = MPMusicPlayerController.systemMusicPlayer
    private let engine = AVAudioEngine()
    private var request: URLRequest?
    private var socket: URLSessionWebSocketTask?
    private var pingTimer: Timer?
    private var artworkItemID: MPMediaEntityPersistentID = 0
    private var artwork = "" // data URL of the current song's artwork, built once per song

    init() {
        player.beginGeneratingPlaybackNotifications()
        let center = NotificationCenter.default
        for name in [Notification.Name.MPMusicPlayerControllerNowPlayingItemDidChange,
                     .MPMusicPlayerControllerPlaybackStateDidChange] {
            center.addObserver(forName: name, object: player, queue: .main) { [weak self] _ in
                MainActor.assumeIsolated { self?.sendState() }
            }
        }
        // a phone call stops our silent audio; restart it so iOS keeps the app alive
        center.addObserver(forName: AVAudioSession.interruptionNotification, object: nil, queue: .main) { [weak self] note in
            let type = note.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt
            guard type == AVAudioSession.InterruptionType.ended.rawValue else { return }
            MainActor.assumeIsolated { self?.startSilence() }
        }
        setUpSilence()
    }

    func start(server: String, token: String) {
        guard var comps = URLComponents(string: server.trimmingCharacters(in: .whitespaces)),
              let scheme = comps.scheme, comps.host != nil else {
            status = "Enter a server URL like http://192.168.1.10:8080"
            return
        }
        comps.scheme = scheme == "https" || scheme == "wss" ? "wss" : "ws"
        comps.path = "/ws"
        comps.queryItems = [URLQueryItem(name: "role", value: "phone")]
        var req = URLRequest(url: comps.url!)
        req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")

        MPMediaLibrary.requestAuthorization { auth in
            Task { @MainActor in
                guard auth == .authorized else {
                    self.status = "Allow Media & Apple Music access in Settings"
                    return
                }
                self.request = req
                self.running = true
                self.startSilence()
                self.connect()
            }
        }
    }

    func stop() {
        running = false
        pingTimer?.invalidate()
        socket?.cancel(with: .normalClosure, reason: nil)
        socket = nil
        engine.pause()
        status = "Disconnected"
    }

    // MARK: - Connection

    private func connect() {
        guard running, let request else { return }
        let task = URLSession.shared.webSocketTask(with: request)
        socket = task
        task.resume()
        status = "Connecting…"
        receive(task)
        sendState()
        sendPlaylists()

        pingTimer?.invalidate()
        ping(task)
        pingTimer = Timer.scheduledTimer(withTimeInterval: 20, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.ping(task) }
        }
    }

    private func ping(_ task: URLSessionWebSocketTask) {
        task.sendPing { [weak self] error in
            Task { @MainActor in
                guard let self, task === self.socket else { return }
                if error == nil { self.status = "Connected" }
            }
        }
    }

    private func receive(_ task: URLSessionWebSocketTask) {
        task.receive { [weak self] result in
            Task { @MainActor in
                guard let self, task === self.socket else { return }
                switch result {
                case .success(.string(let text)):
                    self.handle(text)
                    self.receive(task)
                case .success:
                    self.receive(task)
                case .failure(let error):
                    self.socket = nil
                    self.status = "Reconnecting: \(error.localizedDescription)"
                    try? await Task.sleep(for: .seconds(3))
                    if self.socket == nil { self.connect() }
                }
            }
        }
    }

    private func send(_ message: [String: Any]) {
        guard let socket,
              let data = try? JSONSerialization.data(withJSONObject: message),
              let text = String(data: data, encoding: .utf8) else { return }
        socket.send(.string(text)) { _ in }
    }

    // MARK: - Commands

    private func handle(_ text: String) {
        guard let data = text.data(using: .utf8),
              let msg = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let cmd = msg["cmd"] as? String else { return }
        let id = msg["id"] as? String ?? ""

        switch cmd {
        case "play": player.play()
        case "pause": player.pause()
        case "next": player.skipToNextItem()
        case "previous":
            // match the Music app: restart the song unless it just began
            if player.currentPlaybackTime > 3 { player.skipToBeginning() } else { player.skipToPreviousItem() }
        case "seek": player.currentPlaybackTime = msg["position"] as? Double ?? 0
        case "playNow":
            player.setQueue(with: [id])
            player.play()
        case "playNext": player.prepend(MPMusicPlayerStoreQueueDescriptor(storeIDs: [id]))
        case "playLater": player.append(MPMusicPlayerStoreQueueDescriptor(storeIDs: [id]))
        case "favorite":
            guard let item = player.nowPlayingItem else { return sendError("Nothing is playing") }
            Favorites.set(item, favorite: msg["value"] as? Bool ?? true) { error in
                Task { @MainActor in
                    if let error { self.sendError("Favorite failed: \(error)") }
                    self.sendState()
                }
            }
        case "playlists": sendPlaylists()
        case "playPlaylist":
            guard let list = playlist(id) else { return sendError("Playlist not found") }
            player.setQueue(with: list)
            player.play()
        case "addToPlaylist":
            guard let list = playlist(msg["playlist"] as? String) else { return sendError("Pick a playlist first") }
            // shortcut: deprecated MediaPlayer API, may only accept playlists this app created; move to MusicKit if it fails
            list.addItem(withProductID: id) { error in
                Task { @MainActor in
                    if let error { self.sendError("Add to \(list.name ?? "playlist") failed: \(error.localizedDescription)") }
                }
            }
        default: return
        }
        // the Music app applies commands asynchronously
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) { self.sendState() }
    }

    private func sendError(_ message: String) {
        send(["type": "error", "message": message])
    }

    // MARK: - State

    private func sendState() {
        let item = player.nowPlayingItem
        if let item, item.persistentID != artworkItemID {
            artworkItemID = item.persistentID
            // shortcut: streamed songs often have no artwork here; look it up by playbackStoreID if that bothers you
            let image = item.artwork?.image(at: CGSize(width: 300, height: 300))
            artwork = image?.jpegData(compressionQuality: 0.7).map { "data:image/jpeg;base64," + $0.base64EncodedString() } ?? ""
        }
        let position = player.currentPlaybackTime
        send([
            "type": "state",
            "title": item?.title ?? "",
            "artist": item?.artist ?? "",
            "album": item?.albumTitle ?? "",
            "duration": item?.playbackDuration ?? 0,
            "position": position.isFinite ? position : 0,
            "playing": player.playbackState == .playing,
            "artwork": item == nil ? "" : artwork,
            "favorite": item.map { Favorites.isFavorite($0) as Any } ?? NSNull(),
        ])
    }

    private var playlists: [MPMediaPlaylist] {
        (MPMediaQuery.playlists().collections as? [MPMediaPlaylist]) ?? []
    }

    private func playlist(_ id: String?) -> MPMediaPlaylist? {
        playlists.first { String($0.persistentID) == id }
    }

    private func sendPlaylists() {
        // IDs are strings: UInt64 doesn't fit in a JavaScript number
        send(["type": "playlists", "items": playlists.map { ["id": String($0.persistentID), "name": $0.name ?? ""] }])
    }

    // MARK: - Keep alive

    /// iOS suspends background apps that play no audio, which would cut the socket.
    /// Looping silence, mixed with the Music app, keeps this app running.
    private func setUpSilence() {
        let node = AVAudioPlayerNode()
        engine.attach(node)
        let format = engine.mainMixerNode.outputFormat(forBus: 0)
        engine.connect(node, to: engine.mainMixerNode, format: format)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 4096),
              let channels = buffer.floatChannelData else { return }
        buffer.frameLength = 4096
        for c in 0..<Int(format.channelCount) {
            channels[c].update(repeating: 0, count: Int(buffer.frameLength))
        }
        node.scheduleBuffer(buffer, at: nil, options: .loops)
    }

    private func startSilence() {
        guard running else { return }
        let session = AVAudioSession.sharedInstance()
        try? session.setCategory(.playback, options: .mixWithOthers)
        try? session.setActive(true)
        try? engine.start()
        (engine.attachedNodes.first { $0 is AVAudioPlayerNode } as? AVAudioPlayerNode)?.play()
    }
}
