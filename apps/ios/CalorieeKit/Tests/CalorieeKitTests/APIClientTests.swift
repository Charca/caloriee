import Foundation
import XCTest
@testable import CalorieeKit
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

final class APIClientTests: XCTestCase {
    private func client(_ transport: MockTransport) -> CalorieeAPI {
        CalorieeAPI(baseURL: URL(string: "http://127.0.0.1:3001")!, transport: transport, retryDelay: .zero)
    }

    func testDiaryRequestUsesDateQueryWithoutIdempotencyKey() async throws {
        let transport = MockTransport([.json(200, Fixtures.diaryJSON)])
        let diary = try await client(transport).diary(on: DiaryDate("2026-12-01")!)
        XCTAssertEqual(diary.meals.count, 1)
        let request = try XCTUnwrap(transport.recorded.first)
        XCTAssertEqual(request.httpMethod, "GET")
        XCTAssertEqual(request.url?.absoluteString, "http://127.0.0.1:3001/api/diary?date=2026-12-01")
        XCTAssertNil(request.value(forHTTPHeaderField: "Idempotency-Key"))
    }

    func testLogMealSendsBodyAndIdempotencyKey() async throws {
        let transport = MockTransport([.json(201, #"{"id":"m1"}"#)])
        let key = UUID()
        let id = try await client(transport).logMeal(
            date: DiaryDate("2026-12-01")!, category: .breakfast,
            items: [NewMealItem(foodId: "f1", quantity: 150, unit: .g)], idempotencyKey: key
        )
        XCTAssertEqual(id, "m1")
        let request = try XCTUnwrap(transport.recorded.first)
        XCTAssertEqual(request.httpMethod, "POST")
        XCTAssertEqual(request.url?.path, "/api/meals")
        XCTAssertEqual(request.value(forHTTPHeaderField: "Idempotency-Key"), key.uuidString.lowercased())
        XCTAssertEqual(request.value(forHTTPHeaderField: "Content-Type"), "application/json")
        let body = try XCTUnwrap(request.jsonBody)
        XCTAssertEqual(body["date"] as? String, "2026-12-01")
        XCTAssertEqual(body["category"] as? String, "breakfast")
        XCTAssertNil(body["name"])
        let items = try XCTUnwrap(body["items"] as? [[String: Any]])
        XCTAssertEqual(items.first?["foodId"] as? String, "f1")
        XCTAssertEqual(items.first?["quantity"] as? Double, 150)
        XCTAssertEqual(items.first?["unit"] as? String, "g")
    }

    func testNetworkFailureRetriesWithSameKey() async throws {
        let transport = MockTransport([.failure(URLError(.networkConnectionLost)), .json(200, #"{"ok":true}"#)])
        try await client(transport).updateItem(mealId: "m1", itemId: "i1", version: 3, quantity: 175)
        let requests = transport.recorded
        XCTAssertEqual(requests.count, 2)
        XCTAssertEqual(requests[0].value(forHTTPHeaderField: "Idempotency-Key"), requests[1].value(forHTTPHeaderField: "Idempotency-Key"))
        XCTAssertEqual(requests[0].httpMethod, "PATCH")
        let body = try XCTUnwrap(requests[0].jsonBody)
        XCTAssertEqual(body["version"] as? Int, 3)
        XCTAssertNil(body["foodId"])
    }

    func testServerErrorsSurfaceAPIMessage() async {
        let transport = MockTransport([.json(409, #"{"error":"This meal changed. Refresh and try again."}"#)])
        do {
            try await client(transport).removeMeal(mealId: "m1", version: 1)
            XCTFail("Expected a conflict")
        } catch let error as APIError {
            XCTAssertTrue(error.isConflict)
            XCTAssertEqual(error.localizedDescription, "This meal changed. Refresh and try again.")
        } catch {
            XCTFail("Unexpected error \(error)")
        }
        XCTAssertEqual(transport.recorded.first?.url?.query, "version=1")
        XCTAssertEqual(transport.recorded.first?.httpMethod, "DELETE")
    }

    func testServerErrorsAreNotRetried() async {
        let transport = MockTransport([.json(400, #"{"error":"Use ml for Oat milk"}"#), .json(201, #"{"id":"x"}"#)])
        await XCTAssertThrowsAsync(try await client(transport).logMeal(date: DiaryDate("2026-12-01")!, category: .snack, items: []))
        XCTAssertEqual(transport.recorded.count, 1)
    }

    func testUnreachableAfterRetries() async {
        let transport = MockTransport(Array(repeating: .failure(URLError(.cannotConnectToHost)), count: 3))
        do {
            _ = try await client(transport).savedMeals()
            XCTFail("Expected failure")
        } catch {
            XCTAssertEqual(error as? APIError, .unreachable)
        }
        XCTAssertEqual(transport.recorded.count, 2)
    }

    func testInvalidJSONIsReported() async {
        let transport = MockTransport([.json(200, "<html>proxy error</html>")])
        do {
            _ = try await client(transport).foods()
            XCTFail("Expected failure")
        } catch {
            XCTAssertEqual(error as? APIError, .invalidResponse)
        }
    }

    func testSearchAndBarcodePaths() async throws {
        let transport = MockTransport([.json(200, "[]"), .json(200, #"{"candidate":{"name":"Skyr","brand":null,"unit":"g","emoji":"📦","nutrition":{"calories":60,"protein":11,"carbs":4,"fat":0.2},"provider":"open_food_facts","externalId":"40123455","sourceUrl":"https://world.openfoodfacts.org/product/40123455","sourceLicense":"ODbL-1.0","barcode":"40123455"}}"#)])
        let api = client(transport)
        _ = try await api.search(.openFoodFacts, query: "greek yogurt")
        _ = try await api.lookup(barcode: " 4012-3455 ")
        let urls = transport.recorded.map { $0.url!.absoluteString }
        XCTAssertEqual(urls[0], "http://127.0.0.1:3001/api/foods/search?provider=open_food_facts&q=greek%20yogurt")
        XCTAssertEqual(urls[1], "http://127.0.0.1:3001/api/foods/barcode/40123455")
    }

    func testTargetEncodesNullMacros() async throws {
        let transport = MockTransport([.json(200, #"{"ok":true}"#)])
        try await client(transport).setTarget(Target(calories: 2100, protein: 140, carbs: nil, fat: nil, effectiveFromDate: "2026-12-06"))
        let body = try XCTUnwrap(transport.recorded.first?.jsonBody)
        XCTAssertEqual(body["calories"] as? Double, 2100)
        XCTAssertTrue(body["carbs"] is NSNull)
        XCTAssertEqual(body["effectiveFromDate"] as? String, "2026-12-06")
    }

    func testServerURLParsing() {
        XCTAssertEqual(CalorieeAPI.serverURL(from: "192.168.1.20:3001")?.absoluteString, "http://192.168.1.20:3001")
        XCTAssertEqual(CalorieeAPI.serverURL(from: " https://caloriee.example.com/api/ ")?.absoluteString, "https://caloriee.example.com")
        XCTAssertNil(CalorieeAPI.serverURL(from: ""))
        XCTAssertNil(CalorieeAPI.serverURL(from: "ftp://example.com"))
    }
}

func XCTAssertThrowsAsync<T>(_ expression: @autoclosure () async throws -> T, file: StaticString = #filePath, line: UInt = #line) async {
    do {
        _ = try await expression()
        XCTFail("Expected an error", file: file, line: line)
    } catch {}
}
