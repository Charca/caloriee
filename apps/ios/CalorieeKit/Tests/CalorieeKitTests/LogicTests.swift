import Foundation
import XCTest
@testable import CalorieeKit

final class NutritionMathTests: XCTestCase {
    func testScalesPer100Basis() {
        let n = NutritionMath.scale(Nutrition(calories: 73, protein: 9.9, carbs: 3, fat: nil), quantity: 150)
        XCTAssertEqual(n.calories, 109.5)
        XCTAssertEqual(n.protein, 14.85)
        XCTAssertEqual(n.carbs, 4.5)
        XCTAssertNil(n.fat)
    }

    func testDecimalArithmeticAvoidsFloatingPointDrift() {
        let n = NutritionMath.scale(Nutrition(calories: 0.1, protein: 0.7, carbs: nil, fat: nil), quantity: 300)
        XCTAssertEqual(n.calories, 0.3)
        XCTAssertEqual(n.protein, 2.1)
    }

    func testTotalsMarkMissingNutrientsIncomplete() {
        let (n, incomplete) = NutritionMath.total([
            Nutrition(calories: 100, protein: 5, carbs: 10, fat: nil),
            Nutrition(calories: 50.5, protein: 1, carbs: 2, fat: 3),
        ])
        XCTAssertEqual(n.calories, 150.5)
        XCTAssertEqual(n.fat, 3)
        XCTAssertTrue(incomplete.fat)
        XCTAssertFalse(incomplete.calories)
        XCTAssertTrue(incomplete.any)
    }

    func testEmptyTotalIsCompleteZero() {
        let (n, incomplete) = NutritionMath.total([])
        XCTAssertEqual(n.calories, 0)
        XCTAssertFalse(incomplete.any)
    }

    func testSavedMealScaling() {
        XCTAssertEqual(NutritionMath.scaleQuantity(150, servings: 0.5, yieldCount: 1), 75)
        XCTAssertEqual(NutritionMath.scaleQuantity(600, servings: 1, yieldCount: 4), 150)
    }

    func testFormatting() {
        let locale = Locale(identifier: "en_US")
        XCTAssertEqual(NutritionFormat.whole(1239.5, locale: locale), "1,240")
        XCTAssertEqual(NutritionFormat.whole(nil, locale: locale), "—")
        XCTAssertEqual(NutritionFormat.quantity(37.5, locale: locale), "37.5")
        XCTAssertEqual(NutritionFormat.quantity(1500, locale: locale), "1500")
    }

    func testParsesUserInput() {
        XCTAssertEqual(NutritionFormat.parse("37.5"), 37.5)
        XCTAssertEqual(NutritionFormat.parse(" 37,5 "), 37.5)
        XCTAssertEqual(NutritionFormat.parse("1.234,5"), 1234.5)
        XCTAssertEqual(NutritionFormat.parse("120"), 120)
        XCTAssertNil(NutritionFormat.parse("  "))
        XCTAssertEqual(NutritionFormat.parse("12a")?.isNaN, true)
        XCTAssertEqual(NutritionFormat.editable(9.9), "9.9")
        XCTAssertEqual(NutritionFormat.editable(150), "150")
        XCTAssertEqual(NutritionFormat.editable(nil), "")
    }
}

final class DiaryDateTests: XCTestCase {
    func testParsesAndFormats() {
        XCTAssertEqual(DiaryDate("2026-12-01")?.description, "2026-12-01")
        XCTAssertNil(DiaryDate("2026-2-01"))
        XCTAssertNil(DiaryDate("2026-02-30"))
        XCTAssertNil(DiaryDate("not a date"))
        XCTAssertNotNil(DiaryDate("2028-02-29"))
    }

    func testAddsDaysAcrossBoundaries() {
        XCTAssertEqual(DiaryDate("2026-12-31")!.adding(days: 1).description, "2027-01-01")
        XCTAssertEqual(DiaryDate("2028-03-01")!.adding(days: -1).description, "2028-02-29")
        XCTAssertEqual(DiaryDate("2026-03-08")!.adding(days: -6).description, "2026-03-02")
    }

    func testTodayRespectsTimeZone() {
        // 2026-12-02 05:30 UTC is still December 1 in Los Angeles.
        let instant = Date(timeIntervalSince1970: 1_796_189_400)
        XCTAssertEqual(DiaryDate(instant, timeZone: TimeZone(identifier: "UTC")!).description, "2026-12-02")
        XCTAssertEqual(DiaryDate(instant, timeZone: TimeZone(identifier: "America/Los_Angeles")!).description, "2026-12-01")
    }

    func testCodableAsString() throws {
        let data = try JSONEncoder().encode([DiaryDate("2026-12-01")!])
        XCTAssertEqual(String(decoding: data, as: UTF8.self), #"["2026-12-01"]"#)
        XCTAssertEqual(try JSONDecoder().decode([DiaryDate].self, from: data), [DiaryDate("2026-12-01")!])
    }
}

final class SummaryTests: XCTestCase {
    func testProgressAgainstGoals() throws {
        let diary = try JSONDecoder().decode(Diary.self, from: Data(Fixtures.diaryJSON.utf8))
        let calories = diary.progress(.calories)
        XCTAssertEqual(calories.percent, 6)
        XCTAssertEqual(calories.remaining, 2075.5)
        XCTAssertFalse(calories.incomplete)
        XCTAssertNil(diary.progress(.carbs).percent)
        XCTAssertEqual(diary.progress(.carbs).fraction, 0)
        XCTAssertTrue(diary.progress(.fat).incomplete)
        XCTAssertEqual(diary.calories(in: .breakfast), 124.5)
        XCTAssertEqual(diary.calories(in: .dinner), 0)
    }

    func testProgressCapsFractionAboveGoal() {
        let progress = NutrientProgress(nutrient: .calories, consumed: 2500, goal: 2000, incomplete: false)
        XCTAssertEqual(progress.fraction, 1)
        XCTAssertEqual(progress.percent, 125)
        XCTAssertEqual(progress.remaining, -500)
    }

    func testWeeklySummaryFillsGapsAndAveragesLoggedDays() {
        let end = DiaryDate("2026-12-07")!
        let summary = WeeklySummary(
            diaries: [
                Fixtures.diary("2026-12-01", calories: 1800, goal: 2000),
                Fixtures.diary("2026-12-05", calories: 2400, goal: 2000),
                Fixtures.diary("2026-12-07", calories: 1500, goal: nil),
            ],
            endingOn: end
        )
        XCTAssertEqual(summary.days.count, 7)
        XCTAssertEqual(summary.days.first?.date.description, "2026-12-01")
        XCTAssertEqual(summary.days.last?.date, end)
        XCTAssertEqual(summary.loggedDays.count, 3)
        XCTAssertEqual(summary.average(.calories), 1900)
        XCTAssertEqual(summary.average(.protein), 10)
        XCTAssertEqual(summary.daysWithGoal, 2)
        XCTAssertEqual(summary.daysWithinGoal, 1)
        XCTAssertNil(WeeklySummary(diaries: [], endingOn: end).average(.calories))
    }
}

final class PlateTests: XCTestCase {
    func testAddsFoodsOnceAndBuildsRequests() {
        var plate = Plate()
        plate.add(Fixtures.food)
        plate.add(Fixtures.food, quantity: 300)
        XCTAssertEqual(plate.count, 1)
        plate.setQuantity(150, for: Fixtures.food.id)
        XCTAssertEqual(plate.totals.nutrition.calories, 109.5)
        XCTAssertEqual(plate.mealItems, [NewMealItem(foodId: "f-yogurt", quantity: 150, unit: .g)])
        XCTAssertEqual(plate.ingredients, [SavedMealIngredient(foodId: "f-yogurt", quantity: 150)])
        XCTAssertTrue(plate.canSubmit)
        plate.setQuantity(0, for: Fixtures.food.id)
        XCTAssertFalse(plate.canSubmit)
        plate.remove(foodId: Fixtures.food.id)
        XCTAssertTrue(plate.isEmpty)
        XCTAssertFalse(plate.canSubmit)
    }

    func testRecipeFromMealSkipsEstimates() throws {
        let diary = try JSONDecoder().decode(Diary.self, from: Data(Fixtures.diaryJSON.utf8))
        let plate = Plate(meal: diary.meals[0], foods: [Fixtures.food])
        XCTAssertEqual(plate.count, 1)
        XCTAssertEqual(plate.entries[0].food.name, "Plain Greek yogurt (2%)")
        XCTAssertEqual(plate.entries[0].quantity, 150)
    }
}
