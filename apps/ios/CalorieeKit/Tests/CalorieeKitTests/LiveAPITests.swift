import Foundation
import XCTest
@testable import CalorieeKit

/// End-to-end checks against a running, seeded API. They write data, so point them at a disposable database:
/// `CALORIEE_API_URL=http://127.0.0.1:3001 swift test --filter LiveAPITests`
final class LiveAPITests: XCTestCase {
    private var api: CalorieeAPI!
    private let date = DiaryDate("2031-01-15")!

    override func setUpWithError() throws {
        guard let text = ProcessInfo.processInfo.environment["CALORIEE_API_URL"], let url = CalorieeAPI.serverURL(from: text) else {
            throw XCTSkip("Set CALORIEE_API_URL to run live API tests")
        }
        api = CalorieeAPI(baseURL: url)
    }

    func testDiaryLifecycle() async throws {
        try await api.health()
        let foods = try await api.foods()
        XCTAssertFalse(foods.isEmpty, "Seed the database first")
        let grams = try XCTUnwrap(foods.first { $0.unit == .g && $0.nutrition.calories != nil })

        // Logging is idempotent per key.
        let key = UUID()
        let items = [NewMealItem(foodId: grams.id, quantity: 150, unit: .g)]
        let mealId = try await api.logMeal(date: date, category: .breakfast, items: items, idempotencyKey: key)
        let replayed = try await api.logMeal(date: date, category: .breakfast, items: items, idempotencyKey: key)
        XCTAssertEqual(mealId, replayed)

        var meal = try await api.meal(id: mealId)
        XCTAssertEqual(meal.category, .breakfast)
        XCTAssertEqual(meal.items.count, 1)
        let expected = NutritionMath.scale(grams.nutrition, quantity: 150).calories!
        XCTAssertEqual(meal.items[0].nutrition.calories!, expected, accuracy: 0.0001)

        // Quantity edits bump the version; a stale version is a conflict.
        try await api.updateItem(mealId: mealId, itemId: meal.items[0].id, version: meal.version, quantity: 175)
        do {
            try await api.updateItem(mealId: mealId, itemId: meal.items[0].id, version: meal.version, quantity: 180)
            XCTFail("Expected a stale version conflict")
        } catch let error as APIError {
            XCTAssertTrue(error.isConflict)
        }
        meal = try await api.meal(id: mealId)
        XCTAssertEqual(meal.items[0].quantity, 175)

        // Replace the food with a new personal food measured in ml.
        let drink = try await api.createFood(NewFood(name: "iOS test oat drink", unit: .ml, emoji: "🥛", nutrition: Nutrition(calories: 46, protein: 1, carbs: 6.7, fat: nil)))
        XCTAssertTrue(drink.isPersonal)
        try await api.updateItem(mealId: mealId, itemId: meal.items[0].id, version: meal.version, quantity: 250, replacingWith: drink.id)
        meal = try await api.meal(id: mealId)
        XCTAssertEqual(meal.items[0].unit, .ml)
        XCTAssertEqual(meal.items[0].snapshot.name, "iOS test oat drink")
        XCTAssertTrue(meal.incomplete.fat)

        var diary = try await api.diary(on: date)
        XCTAssertTrue(diary.meals.contains { $0.id == mealId })
        XCTAssertTrue(diary.incomplete.fat)

        // Saved meals: create, log half a serving, edit, archive.
        let savedId = try await api.createSavedMeal(name: "iOS test bowl", yieldCount: 1, items: [SavedMealIngredient(foodId: grams.id, quantity: 200)])
        let loggedId = try await api.logSavedMeal(id: savedId, date: date, category: .snack, servings: 0.5)
        let logged = try await api.meal(id: loggedId)
        XCTAssertEqual(logged.items[0].quantity, 100)
        XCTAssertEqual(logged.items[0].quantitySource, "saved_meal")
        try await api.updateSavedMeal(id: savedId, name: "iOS test bowl v2", yieldCount: 2, items: [SavedMealIngredient(foodId: grams.id, quantity: 300)])
        let saved = try await api.savedMeals().first { $0.id == savedId }
        XCTAssertEqual(saved?.name, "iOS test bowl v2")
        XCTAssertEqual(saved?.yieldCount, 2)
        let afterEdit = try await api.meal(id: loggedId)
        XCTAssertEqual(afterEdit.items[0].quantity, 100, "Template edits must not change past logs")
        try await api.archiveSavedMeal(id: savedId)
        let remaining = try await api.savedMeals()
        XCTAssertFalse(remaining.contains { $0.id == savedId })

        // Goals and history.
        try await api.setTarget(Target(calories: 2100, protein: 140, carbs: nil, fat: 70, effectiveFromDate: date.description))
        diary = try await api.diary(on: date)
        XCTAssertEqual(diary.target?.calories, 2100)
        XCTAssertNil(diary.target?.carbs)
        let history = try await api.history(endingOn: date)
        XCTAssertEqual(history.last?.date, date.description)
        XCTAssertEqual(WeeklySummary(diaries: history, endingOn: date).loggedDays.last?.date, date)

        // Removal: deleting the only item removes the meal.
        meal = try await api.meal(id: loggedId)
        try await api.removeItem(mealId: loggedId, itemId: meal.items[0].id, version: meal.version)
        meal = try await api.meal(id: mealId)
        try await api.removeMeal(mealId: mealId, version: meal.version)
        diary = try await api.diary(on: date)
        XCTAssertFalse(diary.meals.contains { $0.id == mealId || $0.id == loggedId })
    }

    func testDefaultsAndLookups() async throws {
        let foods = try await api.foods()
        let food = try XCTUnwrap(foods.first)
        try await api.setDefault(concept: "iOS test concept", foodId: food.id)
        let defaults = try await api.defaults()
        let entry = try XCTUnwrap(defaults.first { $0.name == "iOS test concept" })
        XCTAssertEqual(entry.foodId, food.id)
        let matches = try await api.foods(matching: food.name)
        XCTAssertTrue(matches.first { $0.id == food.id }?.isDefault == true)
        try await api.clearDefault(conceptId: entry.conceptId)
        let cleared = try await api.defaults()
        XCTAssertFalse(cleared.contains { $0.conceptId == entry.conceptId })

        do {
            _ = try await api.lookup(barcode: "123")
            XCTFail("Expected invalid barcode")
        } catch let error as APIError {
            XCTAssertEqual(error.status, 400)
            XCTAssertEqual(error.localizedDescription, "Enter a barcode with 8–14 digits")
        }

        do {
            _ = try await api.search(.usda, query: "oats")
        } catch let error as APIError {
            // Without USDA_API_KEY the API explains how to enable it.
            XCTAssertTrue([502, 503].contains(error.status ?? 0), "\(error)")
            XCTAssertFalse(error.localizedDescription.isEmpty)
        }
    }
}
