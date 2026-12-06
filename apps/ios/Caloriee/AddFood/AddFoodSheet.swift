import CalorieeKit
import SwiftUI

enum AddFoodMode {
    /// Choose foods for a new diary entry.
    case log(MealCategory)
    /// Swap the food of one logged item, keeping its place in the meal.
    case replace(Meal, LogItem)
}

struct AddFoodSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let mode: AddFoodMode
    var initialSource: FoodPicker.Source = .library

    @State private var plate: Plate
    @State private var category: MealCategory
    @State private var showReview = false

    init(mode: AddFoodMode, initialSource: FoodPicker.Source = .library, plate: Plate = Plate()) {
        self.mode = mode
        self.initialSource = initialSource
        _plate = State(initialValue: plate)
        switch mode {
        case let .log(category): _category = State(initialValue: category)
        case let .replace(meal, _): _category = State(initialValue: meal.category)
        }
        _showReview = State(initialValue: !plate.isEmpty)
    }

    var body: some View {
        NavigationStack {
            FoodPicker(initialSource: initialSource, pickedIds: Set(plate.entries.map(\.id)), actionLabel: isReplacing ? "Use" : "Add", onPick: pick)
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                }
                .safeAreaInset(edge: .bottom) {
                    if !isReplacing && !plate.isEmpty {
                        PlateBar(plate: plate) { showReview = true }
                    }
                }
                .navigationDestination(isPresented: $showReview) {
                    PlateReviewView(mode: mode, plate: $plate, category: $category) { dismiss() }
                }
        }
    }

    private var isReplacing: Bool {
        if case .replace = mode { return true }
        return false
    }

    private var title: String {
        switch mode {
        case .log: "Add to \(category.title.lowercased())"
        case let .replace(_, item): "Replace \(item.snapshot.name)"
        }
    }

    private func pick(_ food: Food) {
        switch mode {
        case .log:
            if plate.contains(food) {
                plate.remove(foodId: food.id)
            } else {
                plate.add(food)
            }
        case let .replace(_, item):
            plate = Plate(entries: [.init(food: food, quantity: food.unit == item.unit ? item.quantity : Plate.defaultQuantity)])
            showReview = true
        }
    }
}

private struct PlateBar: View {
    let plate: Plate
    let onReview: () -> Void

    var body: some View {
        Button(action: onReview) {
            HStack {
                Image(systemName: "fork.knife.circle.fill").font(.title2)
                VStack(alignment: .leading, spacing: 0) {
                    Text("Your plate · \(plate.count) food\(plate.count == 1 ? "" : "s")")
                        .font(.subheadline.weight(.semibold))
                    Text("\(NutritionFormat.whole(plate.totals.nutrition.calories)) kcal at current amounts")
                        .font(.caption)
                        .opacity(0.85)
                }
                Spacer()
                Text("Review").font(.subheadline.weight(.semibold))
                Image(systemName: "chevron.right").font(.caption.weight(.bold))
            }
            .padding(.horizontal, 16)
            .padding(.vertical, 12)
            .foregroundStyle(.white)
            .background(Palette.purple, in: RoundedRectangle(cornerRadius: 16, style: .continuous))
        }
        .buttonStyle(.plain)
        .padding(.horizontal)
        .padding(.bottom, 8)
        .sensoryFeedback(.selection, trigger: plate.count)
    }
}

struct PlateReviewView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let mode: AddFoodMode
    @Binding var plate: Plate
    @Binding var category: MealCategory
    let onDone: () -> Void

    var body: some View {
        Form {
            switch mode {
            case .log:
                Section {
                    Picker("Meal", selection: $category) {
                        ForEach(MealCategory.allCases) { Text($0.singularTitle).tag($0) }
                    }
                    .pickerStyle(.segmented)
                }
            case let .replace(_, item):
                Section {
                    LoggedItemRow(item: item)
                } header: {
                    Text("Replacing")
                } footer: {
                    Text("Only this entry changes. Your defaults and saved meals stay the same.")
                }
            }

            Section {
                ForEach(plate.entries) { entry in
                    PlateEntryRow(entry: entry) { plate.setQuantity($0, for: entry.id) }
                }
                .onDelete(perform: removeEntries)
                .deleteDisabled(isReplacing)
            } header: {
                Text(isReplacing ? "New food" : "Your plate")
            } footer: {
                if plate.entries.contains(where: { !$0.isValid }) {
                    Text("Each amount must be greater than zero.").foregroundStyle(.red)
                }
            }

            Section("Total") {
                let totals = plate.totals
                NutritionGrid(nutrition: totals.nutrition, incomplete: totals.incomplete)
                if totals.incomplete.any {
                    Text("* Some nutrition values are unknown.")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }

            Section {
                Button {
                    Task { await submit() }
                } label: {
                    HStack {
                        Spacer()
                        if store.isBusy { ProgressView().tint(.white) } else { Text(submitTitle).fontWeight(.semibold) }
                        Spacer()
                    }
                }
                .listRowBackground(plate.canSubmit ? Palette.purple : Color.gray.opacity(0.4))
                .foregroundStyle(.white)
                .disabled(!plate.canSubmit || store.isBusy)
            }
        }
        .navigationTitle(isReplacing ? "Confirm replacement" : "Review plate")
        .navigationBarTitleDisplayMode(.inline)
        .onChange(of: plate.isEmpty) { _, isEmpty in
            if isEmpty { dismiss() }
        }
    }

    private func removeEntries(at offsets: IndexSet) {
        plate.remove(atOffsets: offsets)
    }

    private var isReplacing: Bool {
        if case .replace = mode { return true }
        return false
    }

    private var submitTitle: String {
        switch mode {
        case .log: plate.count == 1 ? "Log to \(category.title.lowercased())" : "Log \(plate.count) foods to \(category.title.lowercased())"
        case .replace: "Replace food"
        }
    }

    private func submit() async {
        let succeeded: Bool
        switch mode {
        case .log:
            succeeded = await store.log(plate, category: category)
        case let .replace(meal, item):
            guard let entry = plate.entries.first else { return }
            succeeded = await store.replace(item, in: meal, with: entry.food, quantity: entry.quantity)
        }
        if succeeded { onDone() }
    }
}

/// A plate entry with an editable amount in the food's unit.
struct PlateEntryRow: View {
    let entry: Plate.Entry
    let onChange: (Double) -> Void
    @State private var text: String

    init(entry: Plate.Entry, onChange: @escaping (Double) -> Void) {
        self.entry = entry
        self.onChange = onChange
        _text = State(initialValue: NutritionFormat.editable(entry.quantity))
    }

    var body: some View {
        HStack(spacing: 12) {
            EmojiTile(emoji: entry.food.emoji, size: 36)
            VStack(alignment: .leading, spacing: 2) {
                Text(entry.food.name).lineLimit(2)
                Text("\(NutritionFormat.whole(entry.nutrition.calories)) kcal")
                    .font(.caption)
                    .foregroundStyle(.secondary)
                    .monospacedDigit()
            }
            Spacer()
            TextField("0", text: $text)
                .keyboardType(.decimalPad)
                .multilineTextAlignment(.trailing)
                .monospacedDigit()
                .frame(width: 70)
                .padding(.vertical, 6)
                .padding(.horizontal, 8)
                .background(Color(.tertiarySystemFill), in: RoundedRectangle(cornerRadius: 8))
                .accessibilityLabel("Amount of \(entry.food.name) in \(entry.food.unit == .g ? "grams" : "milliliters")")
            Text(entry.food.unit.rawValue)
                .foregroundStyle(.secondary)
                .frame(width: 22, alignment: .leading)
        }
        .onChange(of: text) { _, newValue in
            let value = NutritionFormat.parse(newValue)
            onChange(value.flatMap { $0.isNaN ? nil : $0 } ?? 0)
        }
    }
}
