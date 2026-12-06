import SwiftUI

struct RootView: View {
    @Environment(AppStore.self) private var store
    @State private var tab: AppTab = .today

    enum AppTab: Hashable { case today, insights, foods, saved, settings }

    var body: some View {
        TabView(selection: $tab) {
            TodayView()
                .tabItem { Label("Today", systemImage: "house.fill") }
                .tag(AppTab.today)
            InsightsView()
                .tabItem { Label("Insights", systemImage: "chart.bar.fill") }
                .tag(AppTab.insights)
            FoodsView()
                .tabItem { Label("Foods", systemImage: "fork.knife") }
                .tag(AppTab.foods)
            SavedMealsView()
                .tabItem { Label("Saved", systemImage: "book.fill") }
                .tag(AppTab.saved)
            SettingsView()
                .tabItem { Label("Settings", systemImage: "gearshape.fill") }
                .tag(AppTab.settings)
        }
        .task { await store.loadAll() }
        .overlay(alignment: .top) {
            if let toast = store.toast {
                ToastView(message: toast.message)
                    .id(toast.id)
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .padding(.top, 4)
            }
        }
        .animation(.spring(duration: 0.35), value: store.toast)
        .alert(
            "Something went wrong",
            isPresented: Binding(get: { store.actionError != nil }, set: { if !$0 { store.actionError = nil } }),
            presenting: store.actionError
        ) { _ in
            Button("OK", role: .cancel) {}
        } message: { message in
            Text(message)
        }
    }
}

private struct ToastView: View {
    let message: String

    var body: some View {
        Label(message, systemImage: "checkmark.circle.fill")
            .font(.subheadline.weight(.medium))
            .padding(.horizontal, 16)
            .padding(.vertical, 10)
            .background(.regularMaterial, in: Capsule())
            .shadow(color: .black.opacity(0.08), radius: 12, y: 4)
            .accessibilityAddTraits(.isStaticText)
            .sensoryFeedback(.success, trigger: message)
    }
}

/// Shown when the API cannot be reached or the database is not seeded.
struct ConnectionProblemView: View {
    @Environment(AppStore.self) private var store
    let message: String

    var body: some View {
        ContentUnavailableView {
            Label("Let's get things ready", systemImage: "wifi.exclamationmark")
        } description: {
            Text(message)
            Text("Server: \(store.serverAddress)")
                .font(.footnote)
                .foregroundStyle(.secondary)
        } actions: {
            Button {
                Task { await store.loadAll() }
            } label: {
                Label("Try again", systemImage: "arrow.clockwise")
            }
            .buttonStyle(.borderedProminent)
            .disabled(store.isLoading)
        }
    }
}
