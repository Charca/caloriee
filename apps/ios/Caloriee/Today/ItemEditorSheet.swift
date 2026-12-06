import CalorieeKit
import SwiftUI

/// Edits a logged item's quantity. The stored nutrition snapshot is kept; only the amount changes.
struct ItemEditorSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let meal: Meal
    let item: LogItem
    let onReplace: () -> Void

    @State private var quantity: Double
    @State private var text: String
    @State private var confirmRemoval = false

    init(meal: Meal, item: LogItem, onReplace: @escaping () -> Void) {
        self.meal = meal
        self.item = item
        self.onReplace = onReplace
        _quantity = State(initialValue: item.quantity)
        _text = State(initialValue: NutritionFormat.editable(item.quantity))
    }

    private var preview: Nutrition { NutritionMath.scale(item.snapshot.nutrition, quantity: quantity) }
    private var isValid: Bool { quantity > 0 && quantity <= 100_000 }
    private var sliderMax: Double { max(500, (item.quantity * 2 / 50).rounded(.up) * 50) }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    HStack(spacing: 14) {
                        EmojiTile(emoji: item.snapshot.emoji, size: 48)
                        VStack(alignment: .leading, spacing: 3) {
                            Text(item.snapshot.name).font(.headline)
                            Text([item.snapshot.brand, Food.sourceLabel(for: item.snapshot.source)].compactMap { $0 }.joined(separator: " · "))
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                    if let label = item.estimateLabel {
                        VStack(alignment: .leading, spacing: 4) {
                            Badge(text: label, systemImage: "sparkle", tint: Palette.orange)
                            if let notes = item.quantityNotes, !notes.isEmpty {
                                Text(notes).font(.footnote).foregroundStyle(.secondary)
                            }
                        }
                    }
                }

                Section("Quantity") {
                    NumberField(title: "Amount", text: $text, unit: item.unit.rawValue, prompt: "0")
                        .onChange(of: text) { _, newValue in
                            if let value = NutritionFormat.parse(newValue), !value.isNaN { quantity = value } else { quantity = 0 }
                        }
                    Slider(value: Binding(get: { min(quantity, sliderMax) }, set: { value in
                        quantity = (value / 5).rounded() * 5
                        text = NutritionFormat.editable(quantity)
                    }), in: 0...sliderMax) {
                        Text("Amount")
                    } minimumValueLabel: {
                        Text("0").font(.caption)
                    } maximumValueLabel: {
                        Text(NutritionFormat.quantity(sliderMax)).font(.caption)
                    }
                    if !isValid {
                        Text("Enter an amount greater than zero.")
                            .font(.footnote)
                            .foregroundStyle(.red)
                    }
                }

                Section {
                    NutritionGrid(nutrition: preview)
                } header: {
                    Text("Nutrition")
                } footer: {
                    Text("Calculated from the values saved when this was logged, \(item.snapshot.unit.basisLabel).")
                }

                Section {
                    Button(action: onReplace) {
                        Label("Replace with another food", systemImage: "arrow.triangle.2.circlepath")
                    }
                    Button(role: .destructive) { confirmRemoval = true } label: {
                        Label("Remove from diary", systemImage: "trash")
                    }
                }
            }
            .navigationTitle("Edit entry")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        Task {
                            if await store.updateQuantity(of: item, in: meal, to: quantity) { dismiss() }
                        }
                    }
                    .disabled(!isValid || quantity == item.quantity || store.isBusy)
                }
            }
            .confirmationDialog("Remove \(item.snapshot.name)?", isPresented: $confirmRemoval, titleVisibility: .visible) {
                Button("Remove", role: .destructive) {
                    Task {
                        if await store.remove(item, from: meal) { dismiss() }
                    }
                }
            }
        }
        .presentationDetents([.large])
    }
}

/// Calories and macros in a compact four-column grid.
struct NutritionGrid: View {
    let nutrition: Nutrition
    var incomplete = Incompleteness()

    var body: some View {
        HStack(spacing: 0) {
            ForEach(Nutrient.allCases) { nutrient in
                VStack(spacing: 4) {
                    Text(NutritionFormat.whole(nutrition[nutrient]) + (incomplete[nutrient] ? "*" : ""))
                        .font(.title3.weight(.bold))
                        .monospacedDigit()
                        .contentTransition(.numericText())
                        .foregroundStyle(nutrient == .calories ? Palette.purple : .primary)
                    Text(nutrient == .calories ? "kcal" : "\(nutrient.title) g")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
                .frame(maxWidth: .infinity)
                .accessibilityElement(children: .combine)
            }
        }
        .padding(.vertical, 4)
    }
}
