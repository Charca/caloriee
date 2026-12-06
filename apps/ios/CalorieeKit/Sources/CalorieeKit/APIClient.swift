import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

public enum APIError: LocalizedError, Equatable, Sendable {
    case unreachable
    case invalidResponse
    case server(status: Int, message: String)

    public var errorDescription: String? {
        switch self {
        case .unreachable:
            "Cannot reach the Caloriee API. Check that the server is running and the address in Settings is correct."
        case .invalidResponse:
            "The API is temporarily unavailable. Please try again."
        case let .server(_, message):
            message
        }
    }

    public var status: Int? {
        if case let .server(status, _) = self { return status }
        return nil
    }

    /// The diary entry changed elsewhere; refreshing and retrying resolves it.
    public var isConflict: Bool { status == 409 }
}

public protocol HTTPTransport: Sendable {
    func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse)
}

public struct URLSessionTransport: HTTPTransport {
    private let session: URLSession

    public init(session: URLSession = .shared) {
        self.session = session
    }

    public func send(_ request: URLRequest) async throws -> (Data, HTTPURLResponse) {
        try await withCheckedThrowingContinuation { continuation in
            session.dataTask(with: request) { data, response, error in
                if let error {
                    continuation.resume(throwing: error)
                } else if let response = response as? HTTPURLResponse {
                    continuation.resume(returning: (data ?? Data(), response))
                } else {
                    continuation.resume(throwing: APIError.invalidResponse)
                }
            }.resume()
        }
    }
}

/// Typed client for the Caloriee REST API (`/api/...`).
public struct CalorieeAPI: Sendable {
    public let baseURL: URL
    private let transport: HTTPTransport
    private let retryDelay: Duration

    /// - Parameter baseURL: Server origin, e.g. `http://127.0.0.1:3001`.
    public init(baseURL: URL, transport: HTTPTransport = URLSessionTransport(), retryDelay: Duration = .milliseconds(600)) {
        self.baseURL = baseURL
        self.transport = transport
        self.retryDelay = retryDelay
    }

    /// Parses a user-entered server address, adding `http://` when no scheme is given.
    public static func serverURL(from text: String) -> URL? {
        var trimmed = text.trimmingCharacters(in: .whitespacesAndNewlines)
        while trimmed.hasSuffix("/") { trimmed.removeLast() }
        if trimmed.hasSuffix("/api") { trimmed.removeLast(4) }
        guard !trimmed.isEmpty else { return nil }
        if !trimmed.contains("://") { trimmed = "http://" + trimmed }
        guard let url = URL(string: trimmed), let scheme = url.scheme?.lowercased(),
              scheme == "http" || scheme == "https", url.host != nil
        else { return nil }
        return url
    }

    // MARK: Reads

    public func health() async throws {
        let _: HealthResponse = try await get("health")
    }

    public func diary(on date: DiaryDate) async throws -> Diary {
        try await get("diary", query: ["date": date.description])
    }

    /// Diaries for logged days in the seven days ending on `end`.
    public func history(endingOn end: DiaryDate) async throws -> [Diary] {
        try await get("history", query: ["end": end.description])
    }

    public func meal(id: String) async throws -> Meal {
        try await get("meals/\(id)")
    }

    public func foods(matching query: String = "") async throws -> [Food] {
        try await get("foods", query: query.isEmpty ? [:] : ["q": String(query.prefix(180))])
    }

    public func search(_ provider: FoodProvider, query: String) async throws -> [FoodCandidate] {
        try await get("foods/search", query: ["provider": provider.rawValue, "q": query])
    }

    public func lookup(barcode: String) async throws -> BarcodeResult {
        let digits = barcode.filter { $0.isASCII && $0.isNumber }
        return try await get("foods/barcode/\(digits)")
    }

    public func defaults() async throws -> [FoodDefault] {
        try await get("defaults")
    }

    public func savedMeals() async throws -> [SavedMeal] {
        try await get("saved-meals")
    }

    // MARK: Foods and defaults

    public func createFood(_ food: NewFood, idempotencyKey: UUID = UUID()) async throws -> Food {
        try await send("POST", "foods", body: food, key: idempotencyKey)
    }

    /// Retains an external candidate in the local catalog and returns the durable food.
    public func importCandidate(_ candidate: FoodCandidate) async throws -> Food {
        try await send("POST", "foods/import", body: candidate, key: UUID())
    }

    public func setDefault(concept: String, foodId: String) async throws {
        let _: OK = try await send("POST", "defaults", body: DefaultBody(concept: concept, foodId: foodId), key: UUID())
    }

    public func clearDefault(conceptId: String) async throws {
        let _: OK = try await send("DELETE", "defaults/\(conceptId)", body: Empty?.none, key: UUID())
    }

    // MARK: Diary

    @discardableResult
    public func logMeal(
        date: DiaryDate, category: MealCategory, name: String? = nil, items: [NewMealItem],
        idempotencyKey: UUID = UUID()
    ) async throws -> String {
        let body = MealBody(date: date.description, category: category, name: name, items: items)
        let created: CreatedID = try await send("POST", "meals", body: body, key: idempotencyKey)
        return created.id
    }

    /// Changes a logged item's quantity, optionally replacing its food. `version` is the parent meal's version.
    public func updateItem(
        mealId: String, itemId: String, version: Int, quantity: Double, replacingWith foodId: String? = nil,
        idempotencyKey: UUID = UUID()
    ) async throws {
        let body = ItemPatch(quantity: quantity, version: version, foodId: foodId)
        let _: OK = try await send("PATCH", "meals/\(mealId)/items/\(itemId)", body: body, key: idempotencyKey)
    }

    public func removeItem(mealId: String, itemId: String, version: Int, idempotencyKey: UUID = UUID()) async throws {
        let _: OK = try await send(
            "DELETE", "meals/\(mealId)/items/\(itemId)", query: ["version": String(version)],
            body: Empty?.none, key: idempotencyKey
        )
    }

    public func removeMeal(mealId: String, version: Int, idempotencyKey: UUID = UUID()) async throws {
        let _: OK = try await send(
            "DELETE", "meals/\(mealId)", query: ["version": String(version)], body: Empty?.none, key: idempotencyKey
        )
    }

    // MARK: Saved meals

    @discardableResult
    public func createSavedMeal(
        name: String, yieldCount: Double, items: [SavedMealIngredient], idempotencyKey: UUID = UUID()
    ) async throws -> String {
        let body = SavedMealBody(name: name, yieldCount: yieldCount, items: items)
        let created: CreatedID = try await send("POST", "saved-meals", body: body, key: idempotencyKey)
        return created.id
    }

    public func updateSavedMeal(
        id: String, name: String, yieldCount: Double, items: [SavedMealIngredient], idempotencyKey: UUID = UUID()
    ) async throws {
        let body = SavedMealBody(name: name, yieldCount: yieldCount, items: items)
        let _: CreatedID = try await send("PATCH", "saved-meals/\(id)", body: body, key: idempotencyKey)
    }

    public func archiveSavedMeal(id: String) async throws {
        let _: OK = try await send("DELETE", "saved-meals/\(id)", body: Empty?.none, key: UUID())
    }

    @discardableResult
    public func logSavedMeal(
        id: String, date: DiaryDate, category: MealCategory, servings: Double, idempotencyKey: UUID = UUID()
    ) async throws -> String {
        let body = LogSavedBody(date: date.description, category: category, servings: servings)
        let created: CreatedID = try await send("POST", "saved-meals/\(id)/log", body: body, key: idempotencyKey)
        return created.id
    }

    // MARK: Goals

    public func setTarget(_ target: Target, idempotencyKey: UUID = UUID()) async throws {
        let _: OK = try await send("POST", "targets", body: target, key: idempotencyKey)
    }

    // MARK: Transport

    private func get<T: Decodable>(_ path: String, query: [String: String] = [:]) async throws -> T {
        let request = makeRequest("GET", path, query: query, body: nil, key: nil)
        return try await perform(request, retries: 1)
    }

    private func send<Body: Encodable, T: Decodable>(
        _ method: String, _ path: String, query: [String: String] = [:], body: Body?, key: UUID
    ) async throws -> T {
        let data = try body.map { try JSONEncoder.caloriee.encode($0) }
        let request = makeRequest(method, path, query: query, body: data, key: key)
        // Retrying with the same idempotency key is safe: the server replays the original result.
        return try await perform(request, retries: 2)
    }

    private func makeRequest(_ method: String, _ path: String, query: [String: String], body: Data?, key: UUID?) -> URLRequest {
        var components = URLComponents(url: baseURL.appendingPathComponent("api/" + path), resolvingAgainstBaseURL: false)!
        if !query.isEmpty {
            components.queryItems = query.sorted { $0.key < $1.key }.map { URLQueryItem(name: $0.key, value: $0.value) }
        }
        var request = URLRequest(url: components.url!)
        request.httpMethod = method
        request.timeoutInterval = 20
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let body {
            request.httpBody = body
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        if let key {
            request.setValue(key.uuidString.lowercased(), forHTTPHeaderField: "Idempotency-Key")
        }
        return request
    }

    private func perform<T: Decodable>(_ request: URLRequest, retries: Int) async throws -> T {
        var attempt = 0
        while true {
            let data: Data
            let response: HTTPURLResponse
            do {
                (data, response) = try await transport.send(request)
            } catch let error as APIError {
                throw error
            } catch is CancellationError {
                throw CancellationError()
            } catch {
                if attempt < retries, !Task.isCancelled {
                    attempt += 1
                    try await Task.sleep(for: retryDelay)
                    continue
                }
                throw APIError.unreachable
            }
            return try Self.decode(data, response: response)
        }
    }

    static func decode<T: Decodable>(_ data: Data, response: HTTPURLResponse) throws -> T {
        guard (200..<300).contains(response.statusCode) else {
            let message = (try? JSONDecoder().decode(ErrorBody.self, from: data))?.error
            throw APIError.server(
                status: response.statusCode,
                message: message ?? "Request failed (\(response.statusCode)). Please try again."
            )
        }
        do {
            return try JSONDecoder().decode(T.self, from: data)
        } catch {
            throw APIError.invalidResponse
        }
    }
}

private struct HealthResponse: Decodable { let status: String }
private struct OK: Decodable {}
private struct Empty: Encodable {}
private struct ErrorBody: Decodable { let error: String }
private struct DefaultBody: Encodable { let concept: String; let foodId: String }
private struct ItemPatch: Encodable { let quantity: Double; let version: Int; let foodId: String? }
private struct LogSavedBody: Encodable { let date: String; let category: MealCategory; let servings: Double }
private struct SavedMealBody: Encodable { let name: String; let yieldCount: Double; let items: [SavedMealIngredient] }
private struct MealBody: Encodable {
    let date: String
    let category: MealCategory
    let name: String?
    let items: [NewMealItem]
}

extension JSONEncoder {
    static var caloriee: JSONEncoder {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.sortedKeys]
        return encoder
    }
}
