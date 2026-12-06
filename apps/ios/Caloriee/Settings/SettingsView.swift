import CalorieeKit
import SwiftUI

struct SettingsView: View {
    @Environment(AppStore.self) private var store
    @AppStorage("appearance") private var appearance: Appearance = .system

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    NavigationLink {
                        GoalsView(embedded: true)
                    } label: {
                        LabeledContent {
                            Text(store.diary?.target.map { "\(NutritionFormat.whole($0.calories)) kcal" } ?? "Not set")
                        } label: {
                            Label("Daily goals", systemImage: "target")
                        }
                    }
                    NavigationLink {
                        DefaultsView()
                    } label: {
                        Label("Your usual products", systemImage: "checkmark.seal")
                    }
                }

                Section("Appearance") {
                    Picker("Theme", selection: $appearance) {
                        ForEach(Appearance.allCases) { Text($0.title).tag($0) }
                    }
                    .pickerStyle(.segmented)
                }

                ServerSection()

                Section {
                    LabeledContent("Name", value: store.diary?.user.displayName ?? "—")
                    LabeledContent("Diary time zone", value: store.diary?.user.timezone ?? TimeZone.current.identifier)
                } header: {
                    Text("Personal test account")
                } footer: {
                    Text("Sign-in isn't available yet. The app uses the server's default account, intended for local testing.")
                }

                Section {
                    NavigationLink {
                        CreditsView()
                    } label: {
                        Label("Food data & credits", systemImage: "leaf")
                    }
                } footer: {
                    Text("Caloriee \(Bundle.main.shortVersion)")
                }
            }
            .navigationTitle("Settings")
        }
    }
}

private struct ServerSection: View {
    @Environment(AppStore.self) private var store
    @State private var address = ""
    @State private var status: Status = .idle

    enum Status: Equatable {
        case idle, checking, ok, failed(String)
    }

    var body: some View {
        Section {
            TextField("http://127.0.0.1:3001", text: $address)
                .keyboardType(.URL)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .onSubmit { Task { await apply() } }
            Button {
                Task { await apply() }
            } label: {
                HStack {
                    Text(address == store.serverAddress ? "Test connection" : "Save & connect")
                    Spacer()
                    switch status {
                    case .idle: EmptyView()
                    case .checking: ProgressView()
                    case .ok: Image(systemName: "checkmark.circle.fill").foregroundStyle(.green)
                    case .failed: Image(systemName: "xmark.octagon.fill").foregroundStyle(.red)
                    }
                }
            }
            .disabled(status == .checking)
            if case let .failed(message) = status {
                Text(message).font(.footnote).foregroundStyle(.red)
            }
        } header: {
            Text("Server")
        } footer: {
            Text("The Simulator reaches the API on your Mac at 127.0.0.1. On a device, start the API with API_HOST=0.0.0.0 and enter your Mac's address, e.g. http://192.168.1.20:3001.")
        }
        .onAppear { address = store.serverAddress }
    }

    private func apply() async {
        if address != store.serverAddress {
            guard store.updateServer(address) else {
                status = .failed("Enter an address like http://192.168.1.20:3001.")
                return
            }
            address = store.serverAddress
        }
        status = .checking
        do {
            try await store.api.health()
            status = .ok
            await store.loadAll()
        } catch {
            status = .failed(error.localizedDescription)
        }
    }
}

struct GoalsView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    var embedded = false
    @State private var draft: GoalDraft?
    @State private var effectiveDate = Date()
    @State private var validationMessage: String?

    var body: some View {
        if embedded {
            form
        } else {
            NavigationStack {
                form.toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                }
            }
        }
    }

    private var form: some View {
        Form {
            if let validationMessage {
                Section {
                    Label(validationMessage, systemImage: "exclamationmark.triangle")
                        .font(.footnote)
                        .foregroundStyle(.red)
                }
            }
            if draft != nil {
                Section {
                    NumberField(title: "Calories", text: binding(\.calories), unit: "kcal", prompt: "Required")
                } header: {
                    Text("Daily energy")
                }
                Section {
                    NumberField(title: "Protein", text: binding(\.protein), unit: "g", prompt: "Optional")
                    NumberField(title: "Carbs", text: binding(\.carbs), unit: "g", prompt: "Optional")
                    NumberField(title: "Fat", text: binding(\.fat), unit: "g", prompt: "Optional")
                } header: {
                    Text("Macros")
                } footer: {
                    Text("Macro goals are independent targets and don't need to add up to your calorie goal.")
                }
                Section {
                    DatePicker("Starts on", selection: $effectiveDate, displayedComponents: .date)
                } footer: {
                    Text("Goals apply from this day onward. Earlier days keep the goals they had.")
                }
            }
        }
        .navigationTitle("Daily goals")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .confirmationAction) {
                Button("Save") { Task { await save() } }
                    .disabled(draft == nil || store.isBusy)
            }
        }
        .onAppear {
            guard draft == nil else { return }
            draft = GoalDraft(effectiveFrom: store.date, current: store.diary?.target)
            effectiveDate = store.date.date(in: .current)
        }
    }

    private func binding(_ keyPath: WritableKeyPath<GoalDraft, String>) -> Binding<String> {
        Binding(
            get: { draft?[keyPath: keyPath] ?? "" },
            set: { draft?[keyPath: keyPath] = $0 }
        )
    }

    private func save() async {
        guard var draft else { return }
        draft.effectiveFrom = DiaryDate(effectiveDate, timeZone: .current)
        do {
            let target = try draft.validated()
            validationMessage = nil
            if await store.setGoals(target), !embedded { dismiss() }
        } catch {
            validationMessage = error.localizedDescription
        }
    }
}

struct CreditsView: View {
    var body: some View {
        List {
            Section {
                credit(
                    "USDA FoodData Central", url: "https://fdc.nal.usda.gov/",
                    text: "CC0 data, U.S. Department of Agriculture, Agricultural Research Service."
                )
                credit(
                    "Open Food Facts", url: "https://world.openfoodfacts.org/",
                    text: "Database available under the Open Database License (ODbL). Product data is community-contributed and may be incomplete."
                )
            } header: {
                Text("Food data")
            } footer: {
                Text("Your diary is never sent to either food provider. Review product identity, nutrition, and whether values are per 100 g or per 100 ml.")
            }
            Section("Sample data") {
                Text("Seeded foods use illustrative nutrition values. Verify them against labels before actual tracking.")
                    .font(.subheadline)
            }
        }
        .navigationTitle("Food data & credits")
    }

    private func credit(_ name: String, url: String, text: String) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            Link(destination: URL(string: url)!) {
                Label(name, systemImage: "arrow.up.right.square").font(.headline)
            }
            Text(text).font(.subheadline).foregroundStyle(.secondary)
        }
        .padding(.vertical, 2)
    }
}

extension Bundle {
    var shortVersion: String {
        (infoDictionary?["CFBundleShortVersionString"] as? String) ?? "1.0"
    }
}
