import SwiftUI

@main
struct CalorieeApp: App {
    @State private var store = AppStore()
    @AppStorage("appearance") private var appearance: Appearance = .system

    var body: some Scene {
        WindowGroup {
            RootView()
                .environment(store)
                .preferredColorScheme(appearance.colorScheme)
                .tint(Palette.purple)
        }
    }
}
