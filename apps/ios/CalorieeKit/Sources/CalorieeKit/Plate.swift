import Foundation

/// Foods chosen for logging or for a saved-meal recipe, each with a quantity in the food's unit.
public struct Plate: Hashable, Sendable {
    public struct Entry: Hashable, Identifiable, Sendable {
        public var food: Food
        public var quantity: Double
        public var id: String { food.id }

        public init(food: Food, quantity: Double) {
            self.food = food
            self.quantity = quantity
        }

        public var nutrition: Nutrition { NutritionMath.scale(food.nutrition, quantity: quantity) }
        public var isValid: Bool { quantity > 0 && quantity <= 100_000 }
    }

    public static let defaultQuantity: Double = 100

    public private(set) var entries: [Entry]

    public init(entries: [Entry] = []) {
        self.entries = entries
    }

    public var isEmpty: Bool { entries.isEmpty }
    public var count: Int { entries.count }

    public func contains(_ food: Food) -> Bool {
        entries.contains { $0.food.id == food.id }
    }

    /// Adds a food once; adding a food that is already present keeps its quantity.
    public mutating func add(_ food: Food, quantity: Double = Plate.defaultQuantity) {
        guard !contains(food) else { return }
        entries.append(Entry(food: food, quantity: quantity))
    }

    public mutating func remove(foodId: String) {
        entries.removeAll { $0.food.id == foodId }
    }

    public mutating func remove(atOffsets offsets: IndexSet) {
        for index in offsets.sorted(by: >) where entries.indices.contains(index) {
            entries.remove(at: index)
        }
    }

    public mutating func setQuantity(_ quantity: Double, for foodId: String) {
        guard let index = entries.firstIndex(where: { $0.food.id == foodId }) else { return }
        entries[index].quantity = quantity
    }

    public var totals: (nutrition: Nutrition, incomplete: Incompleteness) {
        NutritionMath.total(entries.map(\.nutrition))
    }

    public var canSubmit: Bool { !entries.isEmpty && entries.count <= 50 && entries.allSatisfy(\.isValid) }

    public var mealItems: [NewMealItem] {
        entries.map { NewMealItem(foodId: $0.food.id, quantity: $0.quantity, unit: $0.food.unit) }
    }

    public var ingredients: [SavedMealIngredient] {
        entries.map { SavedMealIngredient(foodId: $0.food.id, quantity: $0.quantity) }
    }
}

extension Plate {
    /// A recipe draft from a logged meal. Estimated items have no catalog food and are skipped.
    public init(meal: Meal, foods: [Food]) {
        let byId = Dictionary(foods.map { ($0.id, $0) }, uniquingKeysWith: { first, _ in first })
        var plate = Plate()
        for item in meal.items {
            guard let foodId = item.foodId else { continue }
            let food = byId[foodId] ?? Food(
                id: foodId, name: item.snapshot.name, brand: item.snapshot.brand, unit: item.unit,
                emoji: item.snapshot.emoji, source: item.snapshot.source, nutrition: item.snapshot.nutrition
            )
            plate.add(food, quantity: item.quantity)
        }
        self = plate
    }

    public init(savedMeal: SavedMeal) {
        self.init(entries: savedMeal.items.map { Entry(food: $0.food, quantity: $0.quantity) })
    }
}
