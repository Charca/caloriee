import Foundation

/// Decimal nutrition arithmetic matching `@caloriee/core`. Values are rounded only for display.
public enum NutritionMath {
    /// Nutrition for `quantity` units of a food described per 100 units.
    public static func scale(_ per100: Nutrition, quantity: Double) -> Nutrition {
        var result = Nutrition()
        for nutrient in Nutrient.allCases {
            guard let value = per100[nutrient] else { continue }
            result[nutrient] = (decimal(value) * decimal(quantity) / 100).doubleValue
        }
        return result
    }

    /// Sums nutrition; a nutrient unknown for any input is reported as incomplete.
    public static func total(_ items: [Nutrition]) -> (nutrition: Nutrition, incomplete: Incompleteness) {
        var totals = Nutrition(calories: 0, protein: 0, carbs: 0, fat: 0)
        var incomplete = Incompleteness()
        for nutrient in Nutrient.allCases {
            var sum = Decimal(0)
            var missing = false
            for item in items {
                if let value = item[nutrient] { sum += decimal(value) } else { missing = true }
            }
            totals[nutrient] = sum.doubleValue
            switch nutrient {
            case .calories: incomplete.calories = missing
            case .protein: incomplete.protein = missing
            case .carbs: incomplete.carbs = missing
            case .fat: incomplete.fat = missing
            }
        }
        return (totals, incomplete)
    }

    /// Ingredient quantity for `servings` of a recipe yielding `yieldCount` servings.
    public static func scaleQuantity(_ quantity: Double, servings: Double, yieldCount: Double) -> Double {
        guard yieldCount > 0 else { return quantity }
        return (decimal(quantity) * decimal(servings) / decimal(yieldCount)).doubleValue
    }

    static func decimal(_ value: Double) -> Decimal {
        // Going through the shortest decimal description avoids binary floating-point artifacts.
        Decimal(string: String(value), locale: Locale(identifier: "en_US_POSIX")) ?? Decimal(value)
    }
}

extension Decimal {
    var doubleValue: Double { NSDecimalNumber(decimal: self).doubleValue }
}
