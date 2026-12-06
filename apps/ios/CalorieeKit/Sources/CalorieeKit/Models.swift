import Foundation

public enum MeasureUnit: String, Codable, CaseIterable, Identifiable, Sendable {
    case g, ml
    public var id: String { rawValue }
    public var basisLabel: String { self == .g ? "per 100 g" : "per 100 ml" }
}

public enum MealCategory: String, Codable, CaseIterable, Identifiable, Sendable {
    case breakfast, lunch, dinner, snack
    public var id: String { rawValue }
    public var title: String { self == .snack ? "Snacks" : rawValue.capitalized }
    public var singularTitle: String { rawValue.capitalized }

    /// Category suggested for a new entry at the given local hour.
    public static func suggested(forHour hour: Int) -> MealCategory {
        switch hour {
        case 4..<11: .breakfast
        case 11..<15: .lunch
        case 17..<22: .dinner
        default: .snack
        }
    }
}

public enum Nutrient: String, CaseIterable, Identifiable, Sendable {
    case calories, protein, carbs, fat
    public var id: String { rawValue }
    public var title: String { rawValue.capitalized }
    public var unitLabel: String { self == .calories ? "kcal" : "g" }
    public static let macros: [Nutrient] = [.protein, .carbs, .fat]
}

/// Nutrient values; `nil` means unknown and is never treated as zero.
public struct Nutrition: Codable, Hashable, Sendable {
    public var calories: Double?
    public var protein: Double?
    public var carbs: Double?
    public var fat: Double?

    public init(calories: Double? = nil, protein: Double? = nil, carbs: Double? = nil, fat: Double? = nil) {
        self.calories = calories
        self.protein = protein
        self.carbs = carbs
        self.fat = fat
    }

    public subscript(_ nutrient: Nutrient) -> Double? {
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

    enum CodingKeys: String, CodingKey { case calories, protein, carbs, fat }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        calories = try c.decodeIfPresent(Double.self, forKey: .calories)
        protein = try c.decodeIfPresent(Double.self, forKey: .protein)
        carbs = try c.decodeIfPresent(Double.self, forKey: .carbs)
        fat = try c.decodeIfPresent(Double.self, forKey: .fat)
    }

    // The API requires every key, with explicit nulls for unknown values.
    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(calories, forKey: .calories)
        try c.encode(protein, forKey: .protein)
        try c.encode(carbs, forKey: .carbs)
        try c.encode(fat, forKey: .fat)
    }
}

public struct Incompleteness: Codable, Hashable, Sendable {
    public var calories: Bool
    public var protein: Bool
    public var carbs: Bool
    public var fat: Bool

    public init(calories: Bool = false, protein: Bool = false, carbs: Bool = false, fat: Bool = false) {
        self.calories = calories
        self.protein = protein
        self.carbs = carbs
        self.fat = fat
    }

    public subscript(_ nutrient: Nutrient) -> Bool {
        switch nutrient {
        case .calories: calories
        case .protein: protein
        case .carbs: carbs
        case .fat: fat
        }
    }

    public var any: Bool { calories || protein || carbs || fat }
}

public struct Food: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var name: String
    public var brand: String?
    public var unit: MeasureUnit
    public var emoji: String
    public var ownerUserId: String?
    public var source: String
    public var externalId: String?
    public var sourceUrl: String?
    public var sourceLicense: String?
    public var nutrition: Nutrition
    public var isDefault: Bool
    public var concept: String?

    public init(
        id: String, name: String, brand: String? = nil, unit: MeasureUnit, emoji: String = "🥣",
        ownerUserId: String? = nil, source: String = "user_entry", externalId: String? = nil,
        sourceUrl: String? = nil, sourceLicense: String? = nil, nutrition: Nutrition,
        isDefault: Bool = false, concept: String? = nil
    ) {
        self.id = id
        self.name = name
        self.brand = brand
        self.unit = unit
        self.emoji = emoji
        self.ownerUserId = ownerUserId
        self.source = source
        self.externalId = externalId
        self.sourceUrl = sourceUrl
        self.sourceLicense = sourceLicense
        self.nutrition = nutrition
        self.isDefault = isDefault
        self.concept = concept
    }

    enum CodingKeys: String, CodingKey {
        case id, name, brand, unit, emoji, ownerUserId, source, externalId, sourceUrl, sourceLicense,
             nutrition, isDefault, concept
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
        brand = try c.decodeIfPresent(String.self, forKey: .brand)
        unit = try c.decode(MeasureUnit.self, forKey: .unit)
        emoji = try c.decodeIfPresent(String.self, forKey: .emoji) ?? "🥣"
        ownerUserId = try c.decodeIfPresent(String.self, forKey: .ownerUserId)
        source = try c.decodeIfPresent(String.self, forKey: .source) ?? "user_entry"
        externalId = try c.decodeIfPresent(String.self, forKey: .externalId)
        sourceUrl = try c.decodeIfPresent(String.self, forKey: .sourceUrl)
        sourceLicense = try c.decodeIfPresent(String.self, forKey: .sourceLicense)
        nutrition = try c.decode(Nutrition.self, forKey: .nutrition)
        isDefault = try c.decodeIfPresent(Bool.self, forKey: .isDefault) ?? false
        concept = try c.decodeIfPresent(String.self, forKey: .concept)
    }

    public var isPersonal: Bool { ownerUserId != nil }

    /// Human-readable provenance, matching the web library.
    public var sourceLabel: String { Food.sourceLabel(for: source) }

    public static func sourceLabel(for source: String) -> String {
        switch source {
        case "seed": "Sample data"
        case "usda": "USDA"
        case "open_food_facts": "Open Food Facts"
        case "user_entry": "Your entry"
        case "label_extraction": "Label"
        case "ai_estimate": "Estimate"
        default: source.replacingOccurrences(of: "_", with: " ")
        }
    }

    /// Concept name suggested when making this food a default, e.g. "Greek yogurt (2%)" → "Greek yogurt".
    public var suggestedConcept: String {
        if let concept, !concept.isEmpty { return concept }
        let stripped = name.replacingOccurrences(of: #"\s*\([^)]*\)"#, with: "", options: .regularExpression)
        return stripped.trimmingCharacters(in: .whitespaces)
    }
}

public enum FoodProvider: String, Codable, CaseIterable, Identifiable, Sendable {
    case openFoodFacts = "open_food_facts"
    case usda
    public var id: String { rawValue }
    public var title: String { self == .usda ? "USDA" : "Open Food Facts" }
}

/// An external search or barcode result that has not been retained locally yet.
public struct FoodCandidate: Codable, Hashable, Identifiable, Sendable {
    public var name: String
    public var brand: String?
    public var unit: MeasureUnit
    public var emoji: String
    public var nutrition: Nutrition
    public var provider: FoodProvider
    public var externalId: String
    public var sourceUrl: String
    public var sourceLicense: String
    public var barcode: String?

    public var id: String { "\(provider.rawValue):\(externalId)" }

    public init(
        name: String, brand: String? = nil, unit: MeasureUnit, emoji: String = "📦", nutrition: Nutrition,
        provider: FoodProvider, externalId: String, sourceUrl: String, sourceLicense: String, barcode: String? = nil
    ) {
        self.name = name
        self.brand = brand
        self.unit = unit
        self.emoji = emoji
        self.nutrition = nutrition
        self.provider = provider
        self.externalId = externalId
        self.sourceUrl = sourceUrl
        self.sourceLicense = sourceLicense
        self.barcode = barcode
    }

    enum CodingKeys: String, CodingKey {
        case name, brand, unit, emoji, nutrition, provider, externalId, sourceUrl, sourceLicense, barcode
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decode(String.self, forKey: .name)
        brand = try c.decodeIfPresent(String.self, forKey: .brand)
        unit = try c.decode(MeasureUnit.self, forKey: .unit)
        emoji = try c.decodeIfPresent(String.self, forKey: .emoji) ?? "📦"
        nutrition = try c.decode(Nutrition.self, forKey: .nutrition)
        provider = try c.decode(FoodProvider.self, forKey: .provider)
        externalId = try c.decode(String.self, forKey: .externalId)
        sourceUrl = try c.decode(String.self, forKey: .sourceUrl)
        sourceLicense = try c.decode(String.self, forKey: .sourceLicense)
        barcode = try c.decodeIfPresent(String.self, forKey: .barcode)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(name, forKey: .name)
        try c.encode(brand, forKey: .brand)
        try c.encode(unit, forKey: .unit)
        try c.encode(emoji, forKey: .emoji)
        try c.encode(nutrition, forKey: .nutrition)
        try c.encode(provider, forKey: .provider)
        try c.encode(externalId, forKey: .externalId)
        try c.encode(sourceUrl, forKey: .sourceUrl)
        try c.encode(sourceLicense, forKey: .sourceLicense)
        try c.encodeIfPresent(barcode, forKey: .barcode)
    }
}

public enum BarcodeResult: Sendable, Hashable {
    case food(Food)
    case candidate(FoodCandidate)
}

extension BarcodeResult: Decodable {
    enum CodingKeys: String, CodingKey { case food, candidate }
    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        if let food = try c.decodeIfPresent(Food.self, forKey: .food) {
            self = .food(food)
        } else {
            self = .candidate(try c.decode(FoodCandidate.self, forKey: .candidate))
        }
    }
}

public struct FoodSnapshot: Codable, Hashable, Sendable {
    public var name: String
    public var brand: String?
    public var unit: MeasureUnit
    public var nutrition: Nutrition
    public var source: String
    public var sourceUrl: String?
    public var sourceLicense: String?
    public var externalId: String?
    public var emoji: String

    public init(
        name: String, brand: String? = nil, unit: MeasureUnit, nutrition: Nutrition, source: String,
        sourceUrl: String? = nil, sourceLicense: String? = nil, externalId: String? = nil, emoji: String = "🥣"
    ) {
        self.name = name
        self.brand = brand
        self.unit = unit
        self.nutrition = nutrition
        self.source = source
        self.sourceUrl = sourceUrl
        self.sourceLicense = sourceLicense
        self.externalId = externalId
        self.emoji = emoji
    }

    enum CodingKeys: String, CodingKey {
        case name, brand, unit, nutrition, source, sourceUrl, sourceLicense, externalId, emoji
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        name = try c.decode(String.self, forKey: .name)
        brand = try c.decodeIfPresent(String.self, forKey: .brand)
        unit = try c.decode(MeasureUnit.self, forKey: .unit)
        nutrition = try c.decode(Nutrition.self, forKey: .nutrition)
        source = try c.decodeIfPresent(String.self, forKey: .source) ?? "user_entry"
        sourceUrl = try c.decodeIfPresent(String.self, forKey: .sourceUrl)
        sourceLicense = try c.decodeIfPresent(String.self, forKey: .sourceLicense)
        externalId = try c.decodeIfPresent(String.self, forKey: .externalId)
        emoji = try c.decodeIfPresent(String.self, forKey: .emoji) ?? "🥣"
    }
}

public struct LogItem: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var foodId: String?
    public var quantity: Double
    public var unit: MeasureUnit
    public var quantitySource: String
    public var quantityNotes: String?
    public var snapshot: FoodSnapshot
    public var nutritionEstimated: Bool
    public var sourceSavedMealId: String?
    public var nutrition: Nutrition

    public init(
        id: String, foodId: String?, quantity: Double, unit: MeasureUnit, quantitySource: String = "user_provided",
        quantityNotes: String? = nil, snapshot: FoodSnapshot, nutritionEstimated: Bool = false,
        sourceSavedMealId: String? = nil, nutrition: Nutrition
    ) {
        self.id = id
        self.foodId = foodId
        self.quantity = quantity
        self.unit = unit
        self.quantitySource = quantitySource
        self.quantityNotes = quantityNotes
        self.snapshot = snapshot
        self.nutritionEstimated = nutritionEstimated
        self.sourceSavedMealId = sourceSavedMealId
        self.nutrition = nutrition
    }

    enum CodingKeys: String, CodingKey {
        case id, foodId, quantity, unit, quantitySource, quantityNotes, snapshot, nutritionEstimated,
             sourceSavedMealId, nutrition
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        foodId = try c.decodeIfPresent(String.self, forKey: .foodId)
        quantity = try c.decodeFlexibleDouble(forKey: .quantity)
        unit = try c.decode(MeasureUnit.self, forKey: .unit)
        quantitySource = try c.decodeIfPresent(String.self, forKey: .quantitySource) ?? "user_provided"
        quantityNotes = try c.decodeIfPresent(String.self, forKey: .quantityNotes)
        snapshot = try c.decode(FoodSnapshot.self, forKey: .snapshot)
        nutritionEstimated = try c.decodeIfPresent(Bool.self, forKey: .nutritionEstimated) ?? false
        sourceSavedMealId = try c.decodeIfPresent(String.self, forKey: .sourceSavedMealId)
        nutrition = try c.decodeIfPresent(Nutrition.self, forKey: .nutrition)
            ?? NutritionMath.scale(snapshot.nutrition, quantity: quantity)
    }

    public var isQuantityEstimated: Bool { quantitySource == "ai_estimated" }

    /// Label shown for estimated values, or `nil` when the entry is measured.
    public var estimateLabel: String? {
        if nutritionEstimated { return "Nutrition estimate" }
        if isQuantityEstimated { return "Quantity estimate" }
        return nil
    }
}

public struct Meal: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var name: String
    public var category: MealCategory
    public var localDate: String
    public var version: Int
    public var items: [LogItem]
    public var nutrition: Nutrition
    public var incomplete: Incompleteness

    public init(
        id: String, name: String, category: MealCategory, localDate: String, version: Int, items: [LogItem],
        nutrition: Nutrition? = nil, incomplete: Incompleteness? = nil
    ) {
        self.id = id
        self.name = name
        self.category = category
        self.localDate = localDate
        self.version = version
        self.items = items
        let total = NutritionMath.total(items.map(\.nutrition))
        self.nutrition = nutrition ?? total.nutrition
        self.incomplete = incomplete ?? total.incomplete
    }

    enum CodingKeys: String, CodingKey {
        case id, name, category, localDate, version, items, nutrition, incomplete
    }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        category = (try? c.decodeIfPresent(MealCategory.self, forKey: .category)) ?? .snack
        name = try c.decodeIfPresent(String.self, forKey: .name) ?? category.singularTitle
        localDate = try c.decode(String.self, forKey: .localDate)
        version = try c.decode(Int.self, forKey: .version)
        items = try c.decode([LogItem].self, forKey: .items)
        let total = NutritionMath.total(items.map(\.nutrition))
        nutrition = try c.decodeIfPresent(Nutrition.self, forKey: .nutrition) ?? total.nutrition
        incomplete = try c.decodeIfPresent(Incompleteness.self, forKey: .incomplete) ?? total.incomplete
    }
}

public struct SavedMealItem: Codable, Hashable, Sendable {
    public var foodId: String
    public var quantity: Double
    public var food: Food

    public init(foodId: String, quantity: Double, food: Food) {
        self.foodId = foodId
        self.quantity = quantity
        self.food = food
    }

    enum CodingKeys: String, CodingKey { case foodId, quantity, food }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        foodId = try c.decode(String.self, forKey: .foodId)
        quantity = try c.decodeFlexibleDouble(forKey: .quantity)
        food = try c.decode(Food.self, forKey: .food)
    }
}

public struct SavedMeal: Codable, Hashable, Identifiable, Sendable {
    public var id: String
    public var name: String
    public var description: String?
    public var yieldCount: Double
    public var emoji: String
    public var items: [SavedMealItem]
    /// Nutrition for one serving.
    public var nutrition: Nutrition

    public init(
        id: String, name: String, description: String? = nil, yieldCount: Double = 1, emoji: String = "🥣",
        items: [SavedMealItem], nutrition: Nutrition
    ) {
        self.id = id
        self.name = name
        self.description = description
        self.yieldCount = yieldCount
        self.emoji = emoji
        self.items = items
        self.nutrition = nutrition
    }

    enum CodingKeys: String, CodingKey { case id, name, description, yieldCount, emoji, items, nutrition }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        id = try c.decode(String.self, forKey: .id)
        name = try c.decode(String.self, forKey: .name)
        description = try c.decodeIfPresent(String.self, forKey: .description)
        yieldCount = try c.decodeFlexibleDouble(forKey: .yieldCount)
        emoji = try c.decodeIfPresent(String.self, forKey: .emoji) ?? "🥣"
        items = try c.decode([SavedMealItem].self, forKey: .items)
        nutrition = try c.decode(Nutrition.self, forKey: .nutrition)
    }
}

public struct Target: Codable, Hashable, Sendable {
    public var calories: Double
    public var protein: Double?
    public var carbs: Double?
    public var fat: Double?
    public var effectiveFromDate: String

    public init(calories: Double, protein: Double? = nil, carbs: Double? = nil, fat: Double? = nil, effectiveFromDate: String) {
        self.calories = calories
        self.protein = protein
        self.carbs = carbs
        self.fat = fat
        self.effectiveFromDate = effectiveFromDate
    }

    public subscript(_ nutrient: Nutrient) -> Double? {
        switch nutrient {
        case .calories: calories
        case .protein: protein
        case .carbs: carbs
        case .fat: fat
        }
    }

    enum CodingKeys: String, CodingKey { case calories, protein, carbs, fat, effectiveFromDate }

    public init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        calories = try c.decodeFlexibleDouble(forKey: .calories)
        protein = try c.decodeIfPresent(Double.self, forKey: .protein)
        carbs = try c.decodeIfPresent(Double.self, forKey: .carbs)
        fat = try c.decodeIfPresent(Double.self, forKey: .fat)
        effectiveFromDate = try c.decode(String.self, forKey: .effectiveFromDate)
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(calories, forKey: .calories)
        try c.encode(protein, forKey: .protein)
        try c.encode(carbs, forKey: .carbs)
        try c.encode(fat, forKey: .fat)
        try c.encode(effectiveFromDate, forKey: .effectiveFromDate)
    }
}

public struct DiaryUser: Codable, Hashable, Sendable {
    public var id: String
    public var displayName: String?
    public var timezone: String

    public init(id: String, displayName: String?, timezone: String) {
        self.id = id
        self.displayName = displayName
        self.timezone = timezone
    }
}

public struct Diary: Codable, Hashable, Sendable {
    public var user: DiaryUser
    public var date: String
    public var meals: [Meal]
    public var totals: Nutrition
    public var incomplete: Incompleteness
    public var target: Target?

    public init(user: DiaryUser, date: String, meals: [Meal], target: Target? = nil) {
        self.user = user
        self.date = date
        self.meals = meals
        let total = NutritionMath.total(meals.flatMap { $0.items.map(\.nutrition) })
        self.totals = total.nutrition
        self.incomplete = total.incomplete
        self.target = target
    }

    public func meals(in category: MealCategory) -> [Meal] {
        meals.filter { $0.category == category }
    }
}

public struct FoodDefault: Codable, Hashable, Identifiable, Sendable {
    public var foodId: String
    public var conceptId: String
    public var name: String
    public var id: String { conceptId }

    public init(foodId: String, conceptId: String, name: String) {
        self.foodId = foodId
        self.conceptId = conceptId
        self.name = name
    }
}

/// Input for creating a personal food.
public struct NewFood: Codable, Hashable, Sendable {
    public enum Source: String, Codable, Sendable { case userEntry = "user_entry" }

    public var name: String
    public var brand: String?
    public var unit: MeasureUnit
    public var emoji: String
    public var nutrition: Nutrition
    public var source: Source
    public var derivedFromFoodId: String?

    public init(
        name: String, brand: String? = nil, unit: MeasureUnit, emoji: String = "🥣", nutrition: Nutrition,
        derivedFromFoodId: String? = nil
    ) {
        self.name = name
        self.brand = brand
        self.unit = unit
        self.emoji = emoji
        self.nutrition = nutrition
        self.source = .userEntry
        self.derivedFromFoodId = derivedFromFoodId
    }

    enum CodingKeys: String, CodingKey { case name, brand, unit, emoji, nutrition, source, derivedFromFoodId }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.container(keyedBy: CodingKeys.self)
        try c.encode(name, forKey: .name)
        try c.encode(brand, forKey: .brand)
        try c.encode(unit, forKey: .unit)
        try c.encode(emoji, forKey: .emoji)
        try c.encode(nutrition, forKey: .nutrition)
        try c.encode(source, forKey: .source)
        try c.encodeIfPresent(derivedFromFoodId, forKey: .derivedFromFoodId)
    }
}

public struct NewMealItem: Codable, Hashable, Sendable {
    public var foodId: String
    public var quantity: Double
    public var unit: MeasureUnit

    public init(foodId: String, quantity: Double, unit: MeasureUnit) {
        self.foodId = foodId
        self.quantity = quantity
        self.unit = unit
    }
}

public struct SavedMealIngredient: Codable, Hashable, Sendable {
    public var foodId: String
    public var quantity: Double

    public init(foodId: String, quantity: Double) {
        self.foodId = foodId
        self.quantity = quantity
    }
}

public struct CreatedID: Codable, Hashable, Sendable {
    public var id: String
}

extension KeyedDecodingContainer {
    /// Decodes a number that PostgreSQL numerics may deliver as a JSON string.
    func decodeFlexibleDouble(forKey key: Key) throws -> Double {
        if let value = try? decode(Double.self, forKey: key) { return value }
        let text = try decode(String.self, forKey: key)
        guard let value = Double(text) else {
            throw DecodingError.dataCorruptedError(forKey: key, in: self, debugDescription: "Expected a number")
        }
        return value
    }
}
