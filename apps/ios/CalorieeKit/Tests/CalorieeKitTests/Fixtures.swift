import Foundation
@testable import CalorieeKit
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

enum Fixtures {
    /// A `/api/diary` response as produced by the API, including row fields the app ignores.
    static let diaryJSON = """
    {
      "user": {"id": "00000000-0000-4000-8000-000000000001", "displayName": "Maxi", "timezone": "America/Los_Angeles"},
      "date": "2026-12-01",
      "meals": [{
        "id": "6f1c0c7e-1111-4a0e-9a59-000000000001",
        "name": "Yogurt bowl",
        "category": "breakfast",
        "localDate": "2026-12-01",
        "version": 2,
        "items": [{
          "id": "a1", "mealLogId": "6f1c0c7e-1111-4a0e-9a59-000000000001", "foodId": "f-yogurt",
          "sourceSavedMealId": null, "quantity": 150, "unit": "g", "quantitySource": "user_provided",
          "quantityNotes": null, "position": 0, "createdAt": "2026-12-01T16:00:00.000Z",
          "snapshot": {"name": "Plain Greek yogurt", "brand": "Fage", "unit": "g", "emoji": "🥣",
                       "nutrition": {"calories": 73, "protein": 9.9, "carbs": 3, "fat": 2},
                       "source": "seed", "sourceUrl": null, "sourceLicense": null, "externalId": null},
          "nutritionEstimated": false,
          "nutrition": {"calories": 109.5, "protein": 14.85, "carbs": 4.5, "fat": 3}
        }, {
          "id": "a2", "foodId": null, "sourceSavedMealId": null, "quantity": 30, "unit": "g",
          "quantitySource": "ai_estimated", "quantityNotes": "About a handful",
          "snapshot": {"name": "Mixed berries", "brand": null, "unit": "g", "emoji": "🫐",
                       "nutrition": {"calories": 50, "protein": 0.7, "carbs": 12, "fat": null},
                       "source": "ai_estimate", "sourceUrl": null, "sourceLicense": null, "externalId": null},
          "nutritionEstimated": true,
          "nutrition": {"calories": 15, "protein": 0.21, "carbs": 3.6, "fat": null}
        }],
        "nutrition": {"calories": 124.5, "protein": 15.06, "carbs": 8.1, "fat": 3},
        "incomplete": {"calories": false, "protein": false, "carbs": false, "fat": true}
      }],
      "totals": {"calories": 124.5, "protein": 15.06, "carbs": 8.1, "fat": 3},
      "incomplete": {"calories": false, "protein": false, "carbs": false, "fat": true},
      "target": {"calories": 2200, "protein": 150, "carbs": null, "fat": 70, "effectiveFromDate": "2026-11-01"},
      "assistantMode": "local"
    }
    """

    static let food = Food(
        id: "f-yogurt", name: "Plain Greek yogurt (2%)", brand: "Fage", unit: .g, emoji: "🥣",
        source: "seed", nutrition: Nutrition(calories: 73, protein: 9.9, carbs: 3, fat: 2)
    )

    static func diary(_ date: String, calories: Double, goal: Double?) -> Diary {
        let item = LogItem(
            id: "i-\(date)", foodId: "f", quantity: 100, unit: .g,
            snapshot: FoodSnapshot(name: "Food", unit: .g, nutrition: Nutrition(calories: calories, protein: 10, carbs: 0, fat: 0), source: "seed"),
            nutrition: Nutrition(calories: calories, protein: 10, carbs: 0, fat: 0)
        )
        let meal = Meal(id: "m-\(date)", name: "Lunch", category: .lunch, localDate: date, version: 1, items: [item])
        return Diary(
            user: DiaryUser(id: "u", displayName: "Maxi", timezone: "UTC"), date: date, meals: [meal],
            target: goal.map { Target(calories: $0, effectiveFromDate: "2026-01-01") }
        )
    }
}

/// Records requests and replies with queued responses.
final class MockTransport: HTTPTransport, @unchecked Sendable {
    enum Reply {
        case json(Int, String)
        case failure(Error)
    }

    private let lock = NSLock()
    private var replies: [Reply]
    private(set) var requests: [URLRequest] = []

    init(_ replies: [Reply]) {
        self.replies = replies
    }

    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        let reply: Reply = lock.withLock {
            requests.append(request)
            return replies.isEmpty ? .json(500, #"{"error":"No reply queued"}"#) : replies.removeFirst()
        }
        switch reply {
        case let .failure(error):
            throw error
        case let .json(status, body):
            let response = HTTPURLResponse(url: request.url!, statusCode: status, httpVersion: nil, headerFields: nil)!
            return (Data(body.utf8), response)
        }
    }

    var recorded: [URLRequest] { lock.withLock { requests } }
}

extension URLRequest {
    var jsonBody: [String: Any]? {
        httpBody.flatMap { try? JSONSerialization.jsonObject(with: $0) as? [String: Any] }
    }
}
