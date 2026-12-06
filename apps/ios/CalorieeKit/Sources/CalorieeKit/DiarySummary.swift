import Foundation

/// Progress of one nutrient against its daily goal.
public struct NutrientProgress: Hashable, Sendable {
    public let nutrient: Nutrient
    public let consumed: Double
    public let goal: Double?
    /// Some logged items lack this nutrient, so `consumed` is only a known subtotal.
    public let incomplete: Bool

    public init(nutrient: Nutrient, consumed: Double, goal: Double?, incomplete: Bool) {
        self.nutrient = nutrient
        self.consumed = consumed
        self.goal = goal
        self.incomplete = incomplete
    }

    /// Fraction of the goal in `0...1` for progress bars.
    public var fraction: Double {
        guard let goal, goal > 0 else { return 0 }
        return min(max(consumed / goal, 0), 1)
    }

    /// Whole-number percentage of the goal, or `nil` without a goal.
    public var percent: Int? {
        guard let goal, goal > 0 else { return nil }
        return Int((consumed / goal * 100).rounded())
    }

    /// Goal minus intake; negative when above goal. `nil` without a goal.
    public var remaining: Double? {
        goal.map { $0 - consumed }
    }
}

extension Diary {
    public func progress(_ nutrient: Nutrient) -> NutrientProgress {
        NutrientProgress(
            nutrient: nutrient,
            consumed: totals[nutrient] ?? 0,
            goal: target?[nutrient],
            incomplete: incomplete[nutrient]
        )
    }

    public func calories(in category: MealCategory) -> Double {
        NutritionMath.total(meals(in: category).map(\.nutrition)).nutrition.calories ?? 0
    }

    public var isEmpty: Bool { meals.isEmpty }
}

/// One day in the weekly insights chart.
public struct DayIntake: Hashable, Identifiable, Sendable {
    public let date: DiaryDate
    public let nutrition: Nutrition
    public let goalCalories: Double?
    public let logged: Bool
    public var id: DiaryDate { date }
}

/// Seven-day overview built from `/history` diaries.
public struct WeeklySummary: Hashable, Sendable {
    public let days: [DayIntake]

    /// - Parameters:
    ///   - diaries: Diaries for logged days; days without logs are filled in as empty.
    ///   - end: Last day of the window.
    public init(diaries: [Diary], endingOn end: DiaryDate) {
        let byDate = Dictionary(diaries.map { ($0.date, $0) }, uniquingKeysWith: { first, _ in first })
        days = (0..<7).reversed().map { offset in
            let date = end.adding(days: -offset)
            if let diary = byDate[date.description] {
                return DayIntake(date: date, nutrition: diary.totals, goalCalories: diary.target?.calories, logged: !diary.meals.isEmpty)
            }
            return DayIntake(date: date, nutrition: Nutrition(calories: 0, protein: 0, carbs: 0, fat: 0), goalCalories: nil, logged: false)
        }
    }

    public var loggedDays: [DayIntake] { days.filter(\.logged) }

    /// Mean over logged days only, so unlogged days do not drag the average down.
    public func average(_ nutrient: Nutrient) -> Double? {
        let logged = loggedDays
        guard !logged.isEmpty else { return nil }
        return logged.reduce(0) { $0 + ($1.nutrition[nutrient] ?? 0) } / Double(logged.count)
    }

    /// Logged days that had a calorie goal and stayed at or under it.
    public var daysWithinGoal: Int {
        loggedDays.filter { day in
            guard let goal = day.goalCalories else { return false }
            return (day.nutrition.calories ?? 0) <= goal
        }.count
    }

    public var daysWithGoal: Int { loggedDays.filter { $0.goalCalories != nil }.count }
}
