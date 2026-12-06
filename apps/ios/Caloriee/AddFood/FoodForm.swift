import CalorieeKit
import SwiftUI

/// Form sections for a personal food's name, basis and nutrition per 100 units.
struct FoodFormSections: View {
    @Binding var draft: FoodDraft

    var body: some View {
        Section("Food") {
            TextField("Food name, e.g. Plain Greek yogurt", text: $draft.name)
            TextField("Brand (optional)", text: $draft.brand)
            LabeledContent("Emoji") {
                TextField("🥣", text: $draft.emoji)
                    .multilineTextAlignment(.trailing)
                    .frame(maxWidth: 80)
            }
        }
        Section {
            Picker("Nutrition basis", selection: $draft.unit) {
                Text("Per 100 grams").tag(MeasureUnit.g)
                Text("Per 100 milliliters").tag(MeasureUnit.ml)
            }
            ForEach(Nutrient.allCases) { nutrient in
                NumberField(
                    title: nutrient.title,
                    text: Binding(get: { draft[nutrient] }, set: { draft[nutrient] = $0 }),
                    unit: nutrient.unitLabel
                )
            }
        } header: {
            Text("Nutrition \(draft.unit.basisLabel)")
        } footer: {
            Text("Use the values on your nutrition label. Leave missing values blank; they stay unknown rather than zero.")
        }
    }
}

/// Standalone sheet for creating a food or saving a personal correction of one.
struct FoodFormView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var draft: FoodDraft
    @State private var validationMessage: String?
    private let correcting: Food?
    var onSaved: (Food) -> Void = { _ in }

    init(correcting food: Food? = nil, onSaved: @escaping (Food) -> Void = { _ in }) {
        correcting = food
        _draft = State(initialValue: food.map(FoodDraft.init(correcting:)) ?? FoodDraft())
        self.onSaved = onSaved
    }

    var body: some View {
        NavigationStack {
            Form {
                if let correcting {
                    Section {
                        Text("Saves a personal copy of \(correcting.name). The original food and past diary entries stay unchanged.")
                            .font(.footnote)
                            .foregroundStyle(.secondary)
                    }
                }
                if let validationMessage {
                    Section {
                        Label(validationMessage, systemImage: "exclamationmark.triangle")
                            .foregroundStyle(.red)
                            .font(.footnote)
                    }
                }
                FoodFormSections(draft: $draft)
            }
            .navigationTitle(correcting == nil ? "New food" : "Correct nutrition")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { Task { await save() } }
                        .disabled(draft.name.trimmingCharacters(in: .whitespaces).isEmpty || store.isBusy)
                }
            }
        }
    }

    private func save() async {
        do {
            let input = try draft.validated()
            validationMessage = nil
            if let food = await store.createFood(input) {
                store.show(correcting == nil ? "\(food.name) added to your library" : "Personal correction saved")
                onSaved(food)
                dismiss()
            }
        } catch {
            validationMessage = error.localizedDescription
        }
    }
}
