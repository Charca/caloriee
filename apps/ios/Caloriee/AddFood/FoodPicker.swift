import CalorieeKit
import SwiftUI

/// Finds or creates a food from the local library, an online provider, a barcode, or manual entry.
struct FoodPicker: View {
    enum Source: String, CaseIterable, Identifiable {
        case library, online, barcode, new
        var id: String { rawValue }
        var title: String {
            switch self {
            case .library: "Library"
            case .online: "Online"
            case .barcode: "Barcode"
            case .new: "New"
            }
        }
    }

    @Environment(AppStore.self) private var store
    @State private var source: Source
    @State private var query = ""
    @State private var libraryMatches: [Food]?
    @State private var provider: FoodProvider = .openFoodFacts
    @State private var candidates: [FoodCandidate]?
    @State private var barcode = ""
    @State private var barcodeResult: BarcodeResult?
    @State private var isScanning = false
    @State private var draft = FoodDraft()
    @State private var isWorking = false
    @State private var retainingId: String?
    @State private var message: String?

    let pickedIds: Set<String>
    var actionLabel = "Add"
    let onPick: (Food) -> Void

    init(initialSource: Source = .library, pickedIds: Set<String> = [], actionLabel: String = "Add", onPick: @escaping (Food) -> Void) {
        _source = State(initialValue: initialSource)
        self.pickedIds = pickedIds
        self.actionLabel = actionLabel
        self.onPick = onPick
    }

    var body: some View {
        List {
            Section {
                Picker("Source", selection: $source) {
                    ForEach(Source.allCases) { Text($0.title).tag($0) }
                }
                .pickerStyle(.segmented)
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets(top: 4, leading: 0, bottom: 4, trailing: 0))
            }
            if let message {
                Section {
                    Label(message, systemImage: "info.circle")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            switch source {
            case .library: librarySections
            case .online: onlineSections
            case .barcode: barcodeSections
            case .new: newFoodSections
            }
        }
        .listStyle(.insetGrouped)
        .scrollDismissesKeyboard(.interactively)
        .onChange(of: source) { message = nil }
        .task(id: query) { await searchLibrary() }
        .sheet(isPresented: $isScanning) {
            BarcodeScannerSheet { code in
                isScanning = false
                barcode = code
                Task { await lookUpBarcode() }
            }
        }
    }

    // MARK: Library

    @ViewBuilder
    private var librarySections: some View {
        Section {
            SearchField(prompt: "Find an ingredient or brand", text: $query)
        }
        Section {
            let foods = libraryResults
            if foods.isEmpty {
                ContentUnavailableView {
                    Label("No foods found", systemImage: "magnifyingglass")
                } description: {
                    Text("Search online, scan a barcode, or create a food.")
                } actions: {
                    Button("Search online") {
                        source = .online
                        Task { await searchOnline() }
                    }
                    .disabled(query.trimmingCharacters(in: .whitespaces).count < 2)
                }
            }
            ForEach(foods) { food in
                Button { onPick(food) } label: {
                    FoodResultRow(
                        emoji: food.emoji, name: food.name,
                        subtitle: "\(food.brand ?? "Generic") · \(food.sourceLabel) · \(food.unit.basisLabel)",
                        calories: food.nutrition.calories, isDefault: food.isDefault, isPicked: pickedIds.contains(food.id)
                    )
                }
                .buttonStyle(.plain)
            }
        } header: {
            Text(query.isEmpty ? "Your foods" : "Matches")
        }
    }

    private var libraryResults: [Food] {
        let trimmed = query.trimmingCharacters(in: .whitespaces).lowercased()
        guard !trimmed.isEmpty else { return store.foods }
        if let libraryMatches { return libraryMatches }
        return store.foods.filter { "\($0.name) \($0.brand ?? "")".lowercased().contains(trimmed) }
    }

    private func searchLibrary() async {
        let trimmed = query.trimmingCharacters(in: .whitespaces)
        libraryMatches = nil
        guard !trimmed.isEmpty else { return }
        try? await Task.sleep(for: .milliseconds(300))
        guard !Task.isCancelled else { return }
        if let matches = try? await store.api.foods(matching: trimmed), !Task.isCancelled {
            libraryMatches = matches
        }
    }

    // MARK: Online

    @ViewBuilder
    private var onlineSections: some View {
        Section {
            Picker("Provider", selection: $provider) {
                ForEach(FoodProvider.allCases) { Text($0.title).tag($0) }
            }
            .onChange(of: provider) { candidates = nil }
            SearchField(prompt: "Search \(provider.title)", text: $query, onSubmit: { Task { await searchOnline() } })
            Button {
                Task { await searchOnline() }
            } label: {
                HStack {
                    Label("Search", systemImage: "magnifyingglass")
                    Spacer()
                    if isWorking { ProgressView() }
                }
            }
            .disabled(query.trimmingCharacters(in: .whitespaces).count < 2 || isWorking)
        } footer: {
            Text("Results are retained in your library when selected. Check the brand and the per 100 g or ml basis against the label.")
        }
        if let candidates {
            Section("Results") {
                if candidates.isEmpty {
                    Text("No products found. Try different words or create the food yourself.")
                        .foregroundStyle(.secondary)
                }
                ForEach(candidates) { candidate in
                    candidateButton(candidate)
                }
            }
        }
    }

    private func searchOnline() async {
        let trimmed = query.trimmingCharacters(in: .whitespaces)
        guard trimmed.count >= 2 else { return }
        isWorking = true
        message = nil
        defer { isWorking = false }
        do {
            candidates = try await store.api.search(provider, query: trimmed)
        } catch {
            candidates = nil
            message = error.localizedDescription
        }
    }

    private func candidateButton(_ candidate: FoodCandidate) -> some View {
        Button {
            Task { await retain(candidate) }
        } label: {
            FoodResultRow(
                emoji: candidate.emoji, name: candidate.name,
                subtitle: "\(candidate.brand ?? "Generic") · \(candidate.provider.title) · \(candidate.unit.basisLabel)",
                calories: candidate.nutrition.calories, isWorking: retainingId == candidate.id
            )
        }
        .buttonStyle(.plain)
        .disabled(retainingId != nil)
    }

    private func retain(_ candidate: FoodCandidate) async {
        retainingId = candidate.id
        defer { retainingId = nil }
        do {
            onPick(try await store.retain(candidate))
        } catch {
            message = error.localizedDescription
        }
    }

    // MARK: Barcode

    @ViewBuilder
    private var barcodeSections: some View {
        Section {
            if BarcodeScannerSheet.isAvailable {
                Button { isScanning = true } label: {
                    Label("Scan with camera", systemImage: "barcode.viewfinder")
                }
            }
            HStack {
                TextField("8–14 digit barcode", text: $barcode)
                    .keyboardType(.numberPad)
                    .monospacedDigit()
                    .onSubmit { Task { await lookUpBarcode() } }
                Button("Look up") { Task { await lookUpBarcode() } }
                    .buttonStyle(.borderless)
                    .disabled(!isValidBarcode || isWorking)
            }
        } footer: {
            Text("Products are looked up in Open Food Facts and kept in your library once selected.")
        }
        if isWorking {
            Section { ProgressView().frame(maxWidth: .infinity) }
        }
        if let barcodeResult {
            Section("Product") {
                switch barcodeResult {
                case let .food(food):
                    Button { onPick(food) } label: {
                        FoodResultRow(
                            emoji: food.emoji, name: food.name,
                            subtitle: "\(food.brand ?? "Generic") · \(food.sourceLabel) · \(food.unit.basisLabel)",
                            calories: food.nutrition.calories, isPicked: pickedIds.contains(food.id)
                        )
                    }
                    .buttonStyle(.plain)
                case let .candidate(candidate):
                    candidateButton(candidate)
                }
            }
        }
    }

    private var isValidBarcode: Bool {
        let digits = barcode.filter { $0.isASCII && $0.isNumber }
        return (8...14).contains(digits.count)
    }

    private func lookUpBarcode() async {
        guard isValidBarcode else {
            message = "Enter a barcode with 8–14 digits."
            return
        }
        isWorking = true
        message = nil
        barcodeResult = nil
        defer { isWorking = false }
        do {
            barcodeResult = try await store.api.lookup(barcode: barcode)
        } catch {
            message = error.localizedDescription
        }
    }

    // MARK: New food

    @ViewBuilder
    private var newFoodSections: some View {
        FoodFormSections(draft: $draft)
        Section {
            Button {
                Task { await createFood() }
            } label: {
                HStack {
                    Label("Save food & \(actionLabel.lowercased())", systemImage: "plus.circle.fill")
                    Spacer()
                    if isWorking { ProgressView() }
                }
            }
            .disabled(draft.name.trimmingCharacters(in: .whitespaces).isEmpty || isWorking)
        }
    }

    private func createFood() async {
        do {
            let input = try draft.validated()
            isWorking = true
            defer { isWorking = false }
            if let food = await store.createFood(input) {
                draft = FoodDraft()
                onPick(food)
            }
        } catch {
            message = error.localizedDescription
        }
    }
}

struct SearchField: View {
    let prompt: String
    @Binding var text: String
    var onSubmit: () -> Void = {}

    var body: some View {
        HStack {
            Image(systemName: "magnifyingglass").foregroundStyle(.secondary)
            TextField(prompt, text: $text)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
                .submitLabel(.search)
                .onSubmit(onSubmit)
            if !text.isEmpty {
                Button { text = "" } label: {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(.secondary)
                }
                .buttonStyle(.borderless)
                .accessibilityLabel("Clear search")
            }
        }
    }
}

struct FoodResultRow: View {
    let emoji: String
    let name: String
    let subtitle: String
    let calories: Double?
    var isDefault = false
    var isPicked = false
    var isWorking = false

    var body: some View {
        HStack(spacing: 12) {
            EmojiTile(emoji: emoji, size: 38)
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(name).lineLimit(2)
                    if isDefault { Badge(text: "Your usual", systemImage: "checkmark") }
                }
                Text(subtitle)
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 0) {
                Text(NutritionFormat.whole(calories))
                    .font(.subheadline.weight(.semibold))
                    .monospacedDigit()
                Text("kcal").font(.caption2).foregroundStyle(.secondary)
            }
            Group {
                if isWorking {
                    ProgressView()
                } else {
                    Image(systemName: isPicked ? "checkmark.circle.fill" : "plus.circle")
                        .foregroundStyle(isPicked ? Palette.purple : .secondary)
                        .font(.title3)
                }
            }
            .frame(width: 26)
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityAddTraits(isPicked ? .isSelected : [])
    }
}
