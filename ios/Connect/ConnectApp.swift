import AVFoundation
import SwiftUI
import VisionKit

@main
struct ConnectApp: App {
    @StateObject private var bridge = Bridge()

    var body: some Scene {
        WindowGroup {
            ContentView().environmentObject(bridge)
        }
    }
}

struct ContentView: View {
    @EnvironmentObject private var bridge: Bridge
    @AppStorage("serverURL") private var serverURL = ""
    @AppStorage("token") private var token = ""
    @State private var scanning = false

    var body: some View {
        NavigationStack {
            Form {
                if DataScannerViewController.isSupported {
                    Section {
                        Button("Scan QR code", systemImage: "qrcode.viewfinder", action: scan)
                    } footer: {
                        Text("Scan the code your server prints when it starts, or the one under Pair a device in the web remote.")
                    }
                }
                Section("Server") {
                    TextField("http://192.168.1.10:8080", text: $serverURL)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    SecureField("Token", text: $token)
                }
                Section {
                    Button(bridge.running ? "Disconnect" : "Connect") {
                        if bridge.running {
                            bridge.stop()
                        } else {
                            bridge.start(server: serverURL, token: token)
                        }
                    }
                    Text(bridge.status).foregroundStyle(.secondary)
                } footer: {
                    Text("Keep this app open in the background. It plays silent audio so iOS doesn't suspend it.")
                }
            }
            .navigationTitle("Comect")
            .sheet(isPresented: $scanning) {
                QRScanner { link in
                    scanning = false
                    pair(link)
                }
                .ignoresSafeArea()
            }
        }
        .onAppear {
            // reconnect after the app is relaunched
            if !serverURL.isEmpty, !token.isEmpty, !bridge.running {
                bridge.start(server: serverURL, token: token)
            }
        }
    }

    private func scan() {
        AVCaptureDevice.requestAccess(for: .video) { granted in
            Task { @MainActor in
                if granted {
                    scanning = true
                } else {
                    bridge.status = "Allow camera access in Settings to scan"
                }
            }
        }
    }

    private func pair(_ link: String) {
        guard let pairing = parsePairingLink(link) else {
            bridge.status = "That QR code is not a Comect pairing code"
            return
        }
        serverURL = pairing.server
        token = pairing.token
        bridge.stop()
        bridge.start(server: serverURL, token: token)
    }
}
