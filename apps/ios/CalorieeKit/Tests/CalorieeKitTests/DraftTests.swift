import Foundation
import XCTest
@testable import CalorieeKit

final class DraftTests: XCTestCase {
    func testFoodDraftKeepsUnknownNutrientsNull() throws {
        let draft = FoodDraft(name: "  Oat milk ", brand: " ", unit: .ml, calories: "46", protein: "", carbs: "6,7", fat: "")
        let food = try draft.validated()
        XCTAssertEqual(food.name, "Oat milk")
        XCTAssertNil(food.brand)
        XCTAssertEqual(food.unit, .ml)
        XCTAssertEqual(food.nutrition, Nutrition(calories: 46, protein: nil, carbs: 6.7, fat: nil))
    }

    func testFoodDraftRejectsInvalidInput() {
        XCTAssertThrowsError(try FoodDraft(name: " ").validated()) { error in
            XCTAssertEqual(error as? FoodDraft.ValidationError, .missingName)
        }
        XCTAssertThrowsError(try FoodDraft(name: "Oats", protein: "abc").validated()) { error in
            XCTAssertEqual(error as? FoodDraft.ValidationError, .invalid(.protein))
        }
        XCTAssertThrowsError(try FoodDraft(name: "Oats", calories: "-1").validated())
        XCTAssertThrowsError(try FoodDraft(name: "Oats", fat: "1001").validated())
    }

    func testCorrectionDraftReferencesOriginal() throws {
        let draft = FoodDraft(correcting: Fixtures.food)
        XCTAssertEqual(draft.protein, "9.9")
        let food = try draft.validated()
        XCTAssertEqual(food.derivedFromFoodId, "f-yogurt")
        XCTAssertEqual(food.brand, "Fage")
        XCTAssertEqual(food.nutrition, Fixtures.food.nutrition)
    }

    func testGoalDraft() throws {
        let date = DiaryDate("2026-12-06")!
        var draft = GoalDraft(effectiveFrom: date, current: Target(calories: 2200, protein: 150, effectiveFromDate: "2026-11-01"))
        XCTAssertEqual(draft.calories, "2200")
        XCTAssertEqual(draft.carbs, "")
        let target = try draft.validated()
        XCTAssertEqual(target.effectiveFromDate, "2026-12-06")
        XCTAssertEqual(target.protein, 150)
        XCTAssertNil(target.carbs)
        draft.calories = "0"
        XCTAssertThrowsError(try draft.validated())
        draft.calories = "2000"
        draft.fat = "-5"
        XCTAssertThrowsError(try draft.validated()) { error in
            XCTAssertEqual(error as? GoalDraft.ValidationError, .macro(.fat))
        }
    }
}
