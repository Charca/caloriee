import Foundation
import XCTest
@testable import CalorieeKit

final class ModelTests: XCTestCase {
    func testDecodesDiaryResponse() throws {
        let diary = try JSONDecoder().decode(Diary.self, from: Data(Fixtures.diaryJSON.utf8))
        XCTAssertEqual(diary.user.displayName, "Maxi")
        XCTAssertEqual(diary.meals.count, 1)
        let meal = try XCTUnwrap(diary.meals.first)
        XCTAssertEqual(meal.category, .breakfast)
        XCTAssertEqual(meal.version, 2)
        XCTAssertEqual(meal.items[0].snapshot.brand, "Fage")
        XCTAssertNil(meal.items[0].estimateLabel)
        XCTAssertEqual(meal.items[1].estimateLabel, "Nutrition estimate")
        XCTAssertNil(meal.items[1].foodId)
        XCTAssertNil(meal.items[1].nutrition.fat)
        XCTAssertTrue(diary.incomplete.fat)
        XCTAssertEqual(diary.target?.calories, 2200)
        XCTAssertNil(diary.target?.carbs)
    }

    func testNutritionEncodesUnknownValuesAsNull() throws {
        let data = try JSONEncoder().encode(Nutrition(calories: 120, protein: nil, carbs: 3, fat: nil))
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
        XCTAssertEqual(Set(object.keys), ["calories", "protein", "carbs", "fat"])
        XCTAssertTrue(object["protein"] is NSNull)
        XCTAssertTrue(object["fat"] is NSNull)
    }

    func testNewFoodEncodesNullBrandAndOmitsMissingDerivation() throws {
        let food = NewFood(name: "Oat milk", unit: .ml, nutrition: Nutrition(calories: 46))
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(food)) as? [String: Any])
        XCTAssertTrue(object["brand"] is NSNull)
        XCTAssertNil(object["derivedFromFoodId"])
        XCTAssertEqual(object["source"] as? String, "user_entry")
        XCTAssertEqual(object["unit"] as? String, "ml")
    }

    func testCandidateRoundTripOmitsMissingBarcode() throws {
        let json = """
        {"name":"Rolled oats","brand":null,"unit":"g","emoji":"🌱","nutrition":{"calories":379,"protein":13.2,"carbs":67.7,"fat":6.5},
         "provider":"usda","externalId":"173904","sourceUrl":"https://fdc.nal.usda.gov/food-details/173904/nutrients","sourceLicense":"CC0-1.0"}
        """
        let candidate = try JSONDecoder().decode(FoodCandidate.self, from: Data(json.utf8))
        XCTAssertEqual(candidate.provider, .usda)
        let object = try XCTUnwrap(JSONSerialization.jsonObject(with: JSONEncoder().encode(candidate)) as? [String: Any])
        XCTAssertNil(object["barcode"])
        XCTAssertTrue(object["brand"] is NSNull)
    }

    func testBarcodeResultDecodesEitherShape() throws {
        let local = #"{"food":{"id":"f1","name":"Skyr","brand":null,"unit":"g","emoji":"📦","ownerUserId":null,"source":"open_food_facts","externalId":"123","sourceUrl":null,"sourceLicense":"ODbL-1.0","nutrition":{"calories":60,"protein":11,"carbs":4,"fat":0.2},"isDefault":false}}"#
        let remote = #"{"candidate":{"name":"Skyr","brand":"Arla","unit":"g","emoji":"📦","nutrition":{"calories":60,"protein":11,"carbs":4,"fat":null},"provider":"open_food_facts","externalId":"5701234567890","sourceUrl":"https://world.openfoodfacts.org/product/5701234567890","sourceLicense":"ODbL-1.0","barcode":"5701234567890"}}"#
        guard case .food(let food) = try JSONDecoder().decode(BarcodeResult.self, from: Data(local.utf8)) else {
            return XCTFail("Expected a local food")
        }
        XCTAssertEqual(food.sourceLabel, "Open Food Facts")
        guard case .candidate(let candidate) = try JSONDecoder().decode(BarcodeResult.self, from: Data(remote.utf8)) else {
            return XCTFail("Expected a candidate")
        }
        XCTAssertEqual(candidate.barcode, "5701234567890")
    }

    func testSavedMealDecodesStringNumerics() throws {
        let json = """
        {"id":"s1","name":"Yogurt bowl","description":null,"yieldCount":"2","emoji":"🥣",
         "items":[{"foodId":"f-yogurt","quantity":"150","food":{"id":"f-yogurt","name":"Yogurt","brand":null,"unit":"g","emoji":"🥣","ownerUserId":null,"source":"seed","externalId":null,"sourceUrl":null,"sourceLicense":null,"nutrition":{"calories":73,"protein":9.9,"carbs":3,"fat":2},"isDefault":true,"concept":"Greek yogurt"}}],
         "nutrition":{"calories":54.75,"protein":7.425,"carbs":2.25,"fat":1.5}}
        """
        let meal = try JSONDecoder().decode(SavedMeal.self, from: Data(json.utf8))
        XCTAssertEqual(meal.yieldCount, 2)
        XCTAssertEqual(meal.items[0].quantity, 150)
        XCTAssertTrue(meal.items[0].food.isDefault)
    }

    func testSuggestedConceptStripsQualifiers() {
        XCTAssertEqual(Fixtures.food.suggestedConcept, "Plain Greek yogurt")
        var withConcept = Fixtures.food
        withConcept.concept = "Greek yogurt"
        XCTAssertEqual(withConcept.suggestedConcept, "Greek yogurt")
    }

    func testSuggestedCategoryByHour() {
        XCTAssertEqual(MealCategory.suggested(forHour: 8), .breakfast)
        XCTAssertEqual(MealCategory.suggested(forHour: 12), .lunch)
        XCTAssertEqual(MealCategory.suggested(forHour: 16), .snack)
        XCTAssertEqual(MealCategory.suggested(forHour: 19), .dinner)
        XCTAssertEqual(MealCategory.suggested(forHour: 23), .snack)
    }
}
