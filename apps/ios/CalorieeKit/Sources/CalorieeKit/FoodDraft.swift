import Foundation

/// Editable text state for the personal food form, validated with the API's limits.
public struct FoodDraft: Hashable, Sendable {
    public var name: String
    public var brand: String
    public var emoji: String
    public var unit: MeasureUnit
    public var calories: String
    public var protein: String
    public var carbs: String
    public var fat: String
    /// Set when correcting an existing food; the correction becomes a new personal food.
    public var derivedFromFoodId: String?

    public init(
        name: String = "", brand: String = "", emoji: String = "🥣", unit: MeasureUnit = .g,
        calories: String = "", protein: String = "", carbs: String = "", fat: String = "",
        derivedFromFoodId: String? = nil
    ) {
        self.name = name
        self.brand = brand
        self.emoji = emoji
        self.unit = unit
        self.calories = calories
        self.protein = protein
        self.carbs = carbs
        self.fat = fat
        self.derivedFromFoodId = derivedFromFoodId
    }

    /// A correction draft prefilled from an existing food.
    public init(correcting food: Food) {
        self.init(
            name: food.name, brand: food.brand ?? "", emoji: food.emoji, unit: food.unit,
            calories: NutritionFormat.editable(food.nutrition.calories),
            protein: NutritionFormat.editable(food.nutrition.protein),
            carbs: NutritionFormat.editable(food.nutrition.carbs),
            fat: NutritionFormat.editable(food.nutrition.fat),
            derivedFromFoodId: food.id
        )
    }

    public subscript(_ nutrient: Nutrient) -> String {
        get {
            switch nutrient {
            case .calories: calories
            case .protein: protein
            case .carbs: carbs
            case .fat: fat
            }
        }
        set {
            switch nutrient {
            case .calories: calories = newValue
            case .protein: protein = newValue
            case .carbs: carbs = newValue
            case .fat: fat = newValue
            }
        }
    }

    public enum ValidationError: LocalizedError, Equatable {
        case missingName
        case tooLong(String)
        case invalid(Nutrient)

        public var errorDescription: String? {
            switch self {
            case .missingName: "Enter a food name."
            case let .tooLong(field): "\(field) is too long."
            case let .invalid(nutrient):
                "Enter \(nutrient.title.lowercased()) between 0 and \(nutrient == .calories ? "10,000 kcal" : "1,000 g"), or leave it blank if unknown."
            }
        }
    }

    public func validated() throws -> NewFood {
        let name = name.trimmingCharacters(in: .whitespacesAndNewlines)
        let brand = brand.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !name.isEmpty else { throw ValidationError.missingName }
        guard name.count <= 180 else { throw ValidationError.tooLong("Name") }
        guard brand.count <= 120 else { throw ValidationError.tooLong("Brand") }
        var nutrition = Nutrition()
        for nutrient in Nutrient.allCases {
            let limit: Double = nutrient == .calories ? 10_000 : 1_000
            let value = NutritionFormat.parse(self[nutrient])
            if let value, value.isNaN || value < 0 || value > limit { throw ValidationError.invalid(nutrient) }
            nutrition[nutrient] = value
        }
        let trimmedEmoji = emoji.trimmingCharacters(in: .whitespaces)
        let emoji = trimmedEmoji.isEmpty ? "🥣" : String(trimmedEmoji.prefix(1))
        return NewFood(
            name: name, brand: brand.isEmpty ? nil : brand, unit: unit,
            emoji: emoji.utf8.count <= 12 ? emoji : "🥣", nutrition: nutrition,
            derivedFromFoodId: derivedFromFoodId
        )
    }
}

/// Editable text state for daily goals.
public struct GoalDraft: Hashable, Sendable {
    public var effectiveFrom: DiaryDate
    public var calories: String
    public var protein: String
    public var carbs: String
    public var fat: String

    public init(effectiveFrom: DiaryDate, current: Target?) {
        self.effectiveFrom = effectiveFrom
        calories = NutritionFormat.editable(current?.calories)
        protein = NutritionFormat.editable(current?.protein)
        carbs = NutritionFormat.editable(current?.carbs)
        fat = NutritionFormat.editable(current?.fat)
    }

    public enum ValidationError: LocalizedError, Equatable {
        case calories
        case macro(Nutrient)

        public var errorDescription: String? {
            switch self {
            case .calories: "Enter a daily calorie goal between 1 and 20,000 kcal."
            case let .macro(n): "Enter a \(n.title.lowercased()) goal between 0 and 2,000 g, or leave it blank."
            }
        }
    }

    public func validated() throws -> Target {
        guard let calories = NutritionFormat.parse(calories), !calories.isNaN, calories > 0, calories <= 20_000 else {
            throw ValidationError.calories
        }
        func macro(_ text: String, _ nutrient: Nutrient) throws -> Double? {
            let value = NutritionFormat.parse(text)
            if let value, value.isNaN || value < 0 || value > 2_000 { throw ValidationError.macro(nutrient) }
            return value
        }
        return Target(
            calories: calories, protein: try macro(protein, .protein), carbs: try macro(carbs, .carbs),
            fat: try macro(fat, .fat), effectiveFromDate: effectiveFrom.description
        )
    }
}
