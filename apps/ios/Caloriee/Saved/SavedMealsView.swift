import CalorieeKit
import SwiftUI

struct SavedMealsView: View {
    @Environment(AppStore.self) private var store
    @State private var showEditor = false

    var body: some View {
        NavigationStack {
            List {
                Section {
                    ForEach(store.savedMeals) { meal in
                        NavigationLink(value: meal.id) {
                            SavedMealRow(meal: meal)
                        }
                    }
                } footer: {
                    if !store.savedMeals.isEmpty {
                        Text("Nutrition is shown per serving. Logging copies the ingredients, so later edits never change past entries.")
                    }
                }
            }
            .overlay {
                if store.savedMeals.isEmpty {
                    ContentUnavailableView {
                        Label("Your favorites belong here", systemImage: "book")
                    } description: {
                        Text("Create a saved meal, or save one from your diary.")
                    } actions: {
                        Button("Create saved meal") { showEditor = true }
                            .buttonStyle(.borderedProminent)
                    }
                }
            }
            .navigationTitle("Saved meals")
            .navigationDestination(for: String.self) { id in
                SavedMealDetailView(mealId: id)
            }
            .refreshable { await store.loadLibrary() }
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showEditor = true } label: { Label("Create saved meal", systemImage: "plus") }
                }
            }
            .sheet(isPresented: $showEditor) {
                SavedMealEditor(name: "", yieldCount: 1, plate: Plate())
            }
        }
    }
}

private struct SavedMealRow: View {
    let meal: SavedMeal

    var body: some View {
        HStack(spacing: 12) {
            EmojiTile(emoji: meal.emoji, size: 44)
            VStack(alignment: .leading, spacing: 3) {
                Text(meal.name).font(.headline)
                Text("\(meal.items.count) ingredient\(meal.items.count == 1 ? "" : "s") · \(servingsText(meal.yieldCount)) per recipe")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            VStack(alignment: .trailing, spacing: 0) {
                Text(NutritionFormat.whole(meal.nutrition.calories))
                    .font(.subheadline.weight(.semibold))
                    .monospacedDigit()
                Text("kcal").font(.caption2).foregroundStyle(.secondary)
            }
        }
    }
}

func servingsText(_ count: Double) -> String {
    "\(NutritionFormat.quantity(count, maximumFractionDigits: 2)) serving\(count == 1 ? "" : "s")"
}

struct SavedMealDetailView: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    let mealId: String
    @State private var servings: Double = 1
    @State private var category: MealCategory = .suggested(forHour: Calendar.current.component(.hour, from: .now))
    @State private var showEditor = false
    @State private var confirmArchive = false

    var body: some View {
        if let meal = store.savedMeals.first(where: { $0.id == mealId }) {
            detail(meal)
        } else {
            ContentUnavailableView("Saved meal unavailable", systemImage: "book", description: Text("It may have been archived."))
        }
    }

    private func detail(_ meal: SavedMeal) -> some View {
        let perServing = meal.nutrition
        let scaled = Nutrition(
            calories: perServing.calories.map { $0 * servings },
            protein: perServing.protein.map { $0 * servings },
            carbs: perServing.carbs.map { $0 * servings },
            fat: perServing.fat.map { $0 * servings }
        )
        return List {
            Section {
                HStack(spacing: 14) {
                    EmojiTile(emoji: meal.emoji, size: 56)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(meal.name).font(.title3.weight(.semibold))
                        Text(meal.description ?? "A favorite worth keeping.")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                }
                .padding(.vertical, 4)
            }

            Section {
                ForEach(meal.items, id: \.foodId) { item in
                    HStack {
                        Text("\(item.food.emoji)  \(item.food.name)")
                        Spacer()
                        Text("\(NutritionFormat.quantity(item.quantity)) \(item.food.unit.rawValue)")
                            .monospacedDigit()
                            .foregroundStyle(.secondary)
                    }
                }
            } header: {
                Text("Ingredients")
            } footer: {
                Text("Makes \(servingsText(meal.yieldCount)).")
            }

            Section {
                Picker("Meal", selection: $category) {
                    ForEach(MealCategory.allCases) { Text($0.singularTitle).tag($0) }
                }
                Stepper(value: $servings, in: 0.25...20, step: 0.25) {
                    LabeledContent("Servings", value: NutritionFormat.quantity(servings, maximumFractionDigits: 2))
                }
                NutritionGrid(nutrition: scaled)
                Button {
                    Task { await store.logSaved(meal, servings: servings, category: category) }
                } label: {
                    HStack {
                        Spacer()
                        Label("Log \(NutritionFormat.quantity(servings, maximumFractionDigits: 2)) serving\(servings == 1 ? "" : "s")", systemImage: "plus.circle.fill")
                            .fontWeight(.semibold)
                        Spacer()
                    }
                }
                .disabled(store.isBusy || store.diary == nil)
            } header: {
                Text("Log to \(store.isToday ? "today" : store.date.date(in: .current).formatted(.dateTime.month(.abbreviated).day()))")
            } footer: {
                Text("Every ingredient is scaled by servings ÷ recipe yield.")
            }
        }
        .navigationTitle(meal.name)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Menu {
                    Button { showEditor = true } label: { Label("Edit", systemImage: "pencil") }
                    Button(role: .destructive) { confirmArchive = true } label: { Label("Archive", systemImage: "archivebox") }
                } label: {
                    Image(systemName: "ellipsis.circle")
                }
                .accessibilityLabel("Saved meal actions")
            }
        }
        .sheet(isPresented: $showEditor) {
            SavedMealEditor(id: meal.id, name: meal.name, yieldCount: meal.yieldCount, plate: Plate(savedMeal: meal))
        }
        .confirmationDialog("Archive \(meal.name)?", isPresented: $confirmArchive, titleVisibility: .visible) {
            Button("Archive", role: .destructive) {
                Task {
                    if await store.archive(meal) { dismiss() }
                }
            }
        } message: {
            Text("It disappears from your saved meals. Past diary entries stay as they are.")
        }
    }
}
