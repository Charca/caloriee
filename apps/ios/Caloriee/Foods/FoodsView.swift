import CalorieeKit
import SwiftUI

struct FoodsView: View {
    @Environment(AppStore.self) private var store
    @State private var query = ""
    @State private var matches: [Food]?
    @State private var showNewFood = false

    var body: some View {
        NavigationStack {
            List {
                if !store.defaults.isEmpty && query.isEmpty {
                    Section {
                        NavigationLink {
                            DefaultsView()
                        } label: {
                            Label("Your usual products", systemImage: "checkmark.seal")
                                .badge(store.defaults.count)
                        }
                    } footer: {
                        Text("Defaults decide which product a general name like “Greek yogurt” means for you.")
                    }
                }
                Section {
                    ForEach(results) { food in
                        NavigationLink(value: food) {
                            FoodLibraryRow(food: food)
                        }
                    }
                } header: {
                    if !query.isEmpty { Text("Matches") }
                }
            }
            .overlay {
                if results.isEmpty {
                    if store.foods.isEmpty && store.loadError != nil {
                        ConnectionProblemView(message: store.loadError ?? "")
                    } else {
                        ContentUnavailableView {
                            Label("No foods found", systemImage: "magnifyingglass")
                        } description: {
                            Text("Try another search or add your own food.")
                        } actions: {
                            Button("New food") { showNewFood = true }
                        }
                    }
                }
            }
            .navigationTitle("Food library")
            .navigationDestination(for: Food.self) { FoodDetailView(food: $0) }
            .searchable(text: $query, prompt: "Find an ingredient or brand")
            .task(id: query) { await search() }
            .refreshable { await store.loadLibrary() }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showNewFood = true } label: {
                        Label("New food", systemImage: "plus")
                    }
                }
            }
            .sheet(isPresented: $showNewFood) { FoodFormView() }
        }
    }

    private var results: [Food] {
        let trimmed = query.trimmingCharacters(in: .whitespaces).lowercased()
        guard !trimmed.isEmpty else { return store.foods }
        return matches ?? store.foods.filter { "\($0.name) \($0.brand ?? "")".lowercased().contains(trimmed) }
    }

    private func search() async {
        let trimmed = query.trimmingCharacters(in: .whitespaces)
        matches = nil
        guard !trimmed.isEmpty else { return }
        try? await Task.sleep(for: .milliseconds(300))
        guard !Task.isCancelled else { return }
        if let found = try? await store.api.foods(matching: trimmed), !Task.isCancelled {
            matches = found
        }
    }
}

struct FoodLibraryRow: View {
    let food: Food

    var body: some View {
        HStack(spacing: 12) {
            EmojiTile(emoji: food.emoji)
            VStack(alignment: .leading, spacing: 3) {
                HStack(spacing: 6) {
                    Text(food.name).lineLimit(2)
                    if food.isDefault { Badge(text: "Your usual", systemImage: "checkmark") }
                }
                Text("\(food.brand ?? "Generic food") · \(food.sourceLabel) · \(food.unit.basisLabel)")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 0) {
                Text(NutritionFormat.whole(food.nutrition.calories))
                    .font(.subheadline.weight(.semibold))
                    .monospacedDigit()
                Text("kcal").font(.caption2).foregroundStyle(.secondary)
            }
        }
        .accessibilityElement(children: .combine)
    }
}

struct FoodDetailView: View {
    @Environment(AppStore.self) private var store
    let food: Food
    @State private var sheet: Sheet?

    enum Sheet: String, Identifiable {
        case add, correct, makeDefault
        var id: String { rawValue }
    }

    private var current: Food { store.food(id: food.id) ?? food }

    var body: some View {
        let food = current
        List {
            Section {
                HStack(spacing: 14) {
                    EmojiTile(emoji: food.emoji, size: 56)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(food.name).font(.title3.weight(.semibold))
                        Text(food.brand ?? "Generic food").foregroundStyle(.secondary)
                        if food.isDefault, let concept = food.concept {
                            Badge(text: "Your usual \(concept.lowercased())", systemImage: "checkmark")
                        }
                    }
                }
                .padding(.vertical, 4)
            }
            Section {
                NutritionGrid(nutrition: food.nutrition)
            } header: {
                Text("Nutrition \(food.unit.basisLabel)")
            } footer: {
                if Nutrient.allCases.contains(where: { food.nutrition[$0] == nil }) {
                    Text("“—” means the value is unknown. Totals that include this food are marked incomplete.")
                }
            }
            Section {
                Button { sheet = .add } label: { Label("Add to diary", systemImage: "plus.circle") }
                Button { sheet = .makeDefault } label: {
                    Label(food.isDefault ? "Change default concept" : "Make this my usual…", systemImage: "checkmark.seal")
                }
                Button { sheet = .correct } label: { Label("Correct nutrition", systemImage: "pencil") }
            }
            Section("Source") {
                LabeledContent("Provider", value: food.sourceLabel)
                if food.isPersonal { LabeledContent("Visibility", value: "Personal food") }
                if let license = food.sourceLicense { LabeledContent("License", value: license) }
                if let link = food.sourceUrl.flatMap({ URL(string: $0) }) {
                    Link(destination: link) { Label("View original record", systemImage: "arrow.up.right.square") }
                }
            }
        }
        .navigationTitle(food.name)
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $sheet) { sheet in
            switch sheet {
            case .add:
                AddFoodSheet(mode: .log(.suggested(forHour: Calendar.current.component(.hour, from: .now))), plate: Plate(entries: [.init(food: food, quantity: Plate.defaultQuantity)]))
            case .correct:
                FoodFormView(correcting: food)
            case .makeDefault:
                SetDefaultSheet(food: food)
            }
        }
    }
}

struct SetDefaultSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let food: Food
    @State private var concept: String

    init(food: Food) {
        self.food = food
        _concept = State(initialValue: food.suggestedConcept)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    FoodLibraryRow(food: food)
                }
                Section {
                    TextField("e.g. Greek yogurt", text: $concept)
                        .textInputAutocapitalization(.sentences)
                } header: {
                    Text("Use this product for")
                } footer: {
                    Text("When you log “\(concept.isEmpty ? "this food" : concept.lowercased())”, Caloriee will choose \(food.name). Existing diary entries and saved meals don't change.")
                }
            }
            .navigationTitle("Set your usual")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        Task {
                            let name = concept.trimmingCharacters(in: .whitespacesAndNewlines)
                            if await store.setDefault(food, concept: name) { dismiss() }
                        }
                    }
                    .disabled(concept.trimmingCharacters(in: .whitespaces).isEmpty || concept.count > 120 || store.isBusy)
                }
            }
        }
        .presentationDetents([.medium])
    }
}

struct DefaultsView: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        List {
            Section {
                ForEach(store.defaults) { entry in
                    VStack(alignment: .leading, spacing: 3) {
                        Text(entry.name.capitalizedFirst).font(.headline)
                        Text(store.food(id: entry.foodId)?.name ?? "Unavailable food")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                    .swipeActions {
                        Button(role: .destructive) {
                            Task { await store.clearDefault(entry) }
                        } label: {
                            Label("Clear", systemImage: "xmark.circle")
                        }
                    }
                }
            } footer: {
                Text("Swipe to clear a default. Clearing it doesn't change logged meals or saved meals.")
            }
        }
        .overlay {
            if store.defaults.isEmpty {
                ContentUnavailableView("No defaults yet", systemImage: "checkmark.seal", description: Text("Open a food and choose “Make this my usual…”."))
            }
        }
        .navigationTitle("Your usual products")
    }
}
