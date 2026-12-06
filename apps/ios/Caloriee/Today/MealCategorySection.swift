import CalorieeKit
import SwiftUI

struct MealCategorySection: View {
    @Environment(AppStore.self) private var store
    let category: MealCategory
    let meals: [Meal]
    let calories: Double
    let onAdd: () -> Void
    let onEdit: (Meal, LogItem) -> Void
    let onReplace: (Meal, LogItem) -> Void
    let onSaveRecipe: (Meal) -> Void
    let onRemoveMeal: (Meal) -> Void

    var body: some View {
        Section {
            ForEach(meals) { meal in
                if meals.count > 1 || meal.name.lowercased() != category.rawValue {
                    MealHeaderRow(meal: meal, onSaveRecipe: { onSaveRecipe(meal) }, onRemove: { onRemoveMeal(meal) })
                }
                ForEach(meal.items) { item in
                    Button { onEdit(meal, item) } label: {
                        LoggedItemRow(item: item)
                    }
                    .buttonStyle(.plain)
                    .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                        Button(role: .destructive) {
                            Task { await store.remove(item, from: meal) }
                        } label: {
                            Label("Remove", systemImage: "trash")
                        }
                    }
                    .swipeActions(edge: .leading) {
                        Button { onReplace(meal, item) } label: {
                            Label("Replace", systemImage: "arrow.triangle.2.circlepath")
                        }
                        .tint(Palette.purple)
                    }
                    .contextMenu {
                        Button { onEdit(meal, item) } label: { Label("Edit quantity", systemImage: "slider.horizontal.3") }
                        Button { onReplace(meal, item) } label: { Label("Replace food", systemImage: "arrow.triangle.2.circlepath") }
                        Button { onSaveRecipe(meal) } label: { Label("Save this meal", systemImage: "bookmark") }
                        Divider()
                        Button(role: .destructive) {
                            Task { await store.remove(item, from: meal) }
                        } label: {
                            Label("Remove \(item.snapshot.name)", systemImage: "trash")
                        }
                        Button(role: .destructive) { onRemoveMeal(meal) } label: {
                            Label("Remove whole meal", systemImage: "trash.slash")
                        }
                    }
                }
            }
            Button(action: onAdd) {
                Label("Add to \(category.title.lowercased())", systemImage: "plus")
                    .font(.subheadline.weight(.medium))
            }
        } header: {
            HStack(spacing: 8) {
                Image(systemName: Palette.symbol(for: category))
                    .foregroundStyle(Palette.purple)
                Text(category.title)
                Spacer()
                Text(meals.isEmpty ? "Room for something good" : "\(NutritionFormat.whole(calories)) kcal")
                    .monospacedDigit()
                    .textCase(nil)
            }
            .font(.subheadline.weight(.semibold))
        }
    }
}

private struct MealHeaderRow: View {
    let meal: Meal
    let onSaveRecipe: () -> Void
    let onRemove: () -> Void

    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 2) {
                Text(meal.name.capitalizedFirst)
                    .font(.subheadline.weight(.semibold))
                NutritionLine(nutrition: meal.nutrition, incomplete: meal.incomplete)
            }
            Spacer()
            Menu {
                Button(action: onSaveRecipe) { Label("Save this meal", systemImage: "bookmark") }
                Button(role: .destructive, action: onRemove) { Label("Remove meal", systemImage: "trash") }
            } label: {
                Image(systemName: "ellipsis.circle")
                    .font(.title3)
                    .foregroundStyle(.secondary)
            }
            .accessibilityLabel("Actions for \(meal.name)")
        }
    }
}

struct LoggedItemRow: View {
    let item: LogItem

    var body: some View {
        HStack(spacing: 12) {
            EmojiTile(emoji: item.snapshot.emoji, size: 38)
            VStack(alignment: .leading, spacing: 3) {
                Text(item.snapshot.name)
                    .font(.body)
                    .lineLimit(2)
                HStack(spacing: 6) {
                    Text("\(NutritionFormat.quantity(item.quantity)) \(item.unit.rawValue)")
                        .monospacedDigit()
                    if let brand = item.snapshot.brand, !brand.isEmpty {
                        Text("· \(brand)").lineLimit(1)
                    }
                }
                .font(.caption)
                .foregroundStyle(.secondary)
                if let label = item.estimateLabel {
                    Badge(text: label, systemImage: "sparkle", tint: Palette.orange)
                }
            }
            Spacer(minLength: 8)
            VStack(alignment: .trailing, spacing: 0) {
                Text(NutritionFormat.whole(item.nutrition.calories))
                    .font(.body.weight(.semibold))
                    .monospacedDigit()
                Text("kcal").font(.caption2).foregroundStyle(.secondary)
            }
        }
        .contentShape(Rectangle())
        .accessibilityElement(children: .combine)
        .accessibilityHint("Edit quantity")
    }
}

/// One-tap logging of the first few saved meals.
struct QuickSavedSection: View {
    @Environment(AppStore.self) private var store
    let category: MealCategory

    var body: some View {
        Section {
            ForEach(store.savedMeals.prefix(3)) { meal in
                HStack(spacing: 12) {
                    EmojiTile(emoji: meal.emoji, size: 38)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(meal.name).font(.subheadline.weight(.semibold))
                        Text("\(NutritionFormat.whole(meal.nutrition.calories)) kcal · \(NutritionFormat.whole(meal.nutrition.protein)) g protein")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                    Spacer()
                    Button {
                        Task { await store.logSaved(meal, servings: 1, category: category) }
                    } label: {
                        Image(systemName: "plus.circle.fill")
                            .font(.title2)
                    }
                    .buttonStyle(.borderless)
                    .disabled(store.isBusy)
                    .accessibilityLabel("Log \(meal.name) to \(category.title.lowercased())")
                }
            }
        } header: {
            Text("Saved meals")
        } footer: {
            Text("Adds one serving to \(category.title.lowercased()).")
        }
    }
}

extension String {
    var capitalizedFirst: String { prefix(1).uppercased() + dropFirst() }
}
