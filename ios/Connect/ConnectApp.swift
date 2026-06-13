import SwiftUI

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

    var body: some View {
        NavigationStack {
            Form {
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
            .navigationTitle("Connect")
        }
        .onAppear {
            // reconnect after the app is relaunched
            if !serverURL.isEmpty, !token.isEmpty, !bridge.running {
                bridge.start(server: serverURL, token: token)
            }
        }
    }
}
