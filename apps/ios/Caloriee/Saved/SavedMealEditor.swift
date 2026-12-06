import CalorieeKit
import SwiftUI

/// Creates or edits a saved meal: a name, a yield in servings and specific ingredient amounts.
struct SavedMealEditor: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let id: String?
    let skippedEstimates: Int

    @State private var name: String
    @State private var yieldText: String
    @State private var plate: Plate
    @State private var showPicker = false

    init(id: String? = nil, name: String, yieldCount: Double, plate: Plate, skippedEstimates: Int = 0) {
        self.id = id
        self.skippedEstimates = skippedEstimates
        _name = State(initialValue: name)
        _yieldText = State(initialValue: NutritionFormat.editable(yieldCount))
        _plate = State(initialValue: plate)
    }

    private var yieldCount: Double? {
        guard let value = NutritionFormat.parse(yieldText), !value.isNaN, value > 0, value <= 100_000 else { return nil }
        return value
    }

    private var trimmedName: String { name.trimmingCharacters(in: .whitespacesAndNewlines) }
    private var canSave: Bool { !trimmedName.isEmpty && trimmedName.count <= 180 && yieldCount != nil && plate.canSubmit }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    TextField("Name, e.g. My yogurt bowl", text: $name)
                    NumberField(title: "Recipe makes", text: $yieldText, unit: "servings", prompt: "1")
                }

                Section {
                    ForEach(plate.entries) { entry in
                        PlateEntryRow(entry: entry) { plate.setQuantity($0, for: entry.id) }
                    }
                    .onDelete(perform: removeEntries)
                    Button { showPicker = true } label: {
                        Label("Add ingredient", systemImage: "plus")
                    }
                } header: {
                    Text("Ingredients")
                } footer: {
                    if skippedEstimates > 0 {
                        Text("\(skippedEstimates) estimated item\(skippedEstimates == 1 ? " isn't" : "s aren't") in your library and can't be saved. Add a matching food instead.")
                    } else if plate.entries.contains(where: { !$0.isValid }) {
                        Text("Each amount must be greater than zero.").foregroundStyle(.red)
                    }
                }

                if !plate.isEmpty, let yieldCount {
                    Section("Per serving") {
                        let perServing = NutritionMath.total(plate.entries.map {
                            NutritionMath.scale($0.food.nutrition, quantity: NutritionMath.scaleQuantity($0.quantity, servings: 1, yieldCount: yieldCount))
                        })
                        NutritionGrid(nutrition: perServing.nutrition, incomplete: perServing.incomplete)
                    }
                }
            }
            .navigationTitle(id == nil ? "New saved meal" : "Edit saved meal")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        guard let yieldCount else { return }
                        Task {
                            if await store.saveRecipe(id: id, name: trimmedName, yieldCount: yieldCount, plate: plate) { dismiss() }
                        }
                    }
                    .disabled(!canSave || store.isBusy)
                }
            }
            .sheet(isPresented: $showPicker) {
                NavigationStack {
                    FoodPicker(pickedIds: Set(plate.entries.map(\.id))) { food in
                        plate.add(food)
                        showPicker = false
                    }
                    .navigationTitle("Add ingredient")
                    .navigationBarTitleDisplayMode(.inline)
                    .toolbar {
                        ToolbarItem(placement: .cancellationAction) { Button("Cancel") { showPicker = false } }
                    }
                }
            }
        }
        .interactiveDismissDisabled(id == nil ? !plate.isEmpty : false)
    }

    private func removeEntries(at offsets: IndexSet) {
        plate.remove(atOffsets: offsets)
    }
}
