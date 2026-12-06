import CalorieeKit
import Foundation
import Observation

/// App-wide state backed by the Caloriee API. Views read from it and call its actions.
@MainActor
@Observable
final class AppStore {
    static let defaultServer = "http://127.0.0.1:3001"
    private static let serverKey = "serverAddress"

    private(set) var api: CalorieeAPI
    private(set) var serverAddress: String

    private(set) var date: DiaryDate
    private(set) var diary: Diary?
    private(set) var foods: [Food] = []
    private(set) var savedMeals: [SavedMeal] = []
    private(set) var defaults: [FoodDefault] = []
    private(set) var week: WeeklySummary?

    private(set) var isLoading = false
    private(set) var isBusy = false
    /// Why the diary could not be loaded; shown in place of the diary.
    private(set) var loadError: String?
    /// An action failure to present as an alert.
    var actionError: String?
    /// Short confirmation shown after a successful action.
    private(set) var toast: Toast?

    struct Toast: Equatable, Identifiable {
        let id = UUID()
        let message: String
    }

    init(defaults userDefaults: UserDefaults = .standard) {
        let saved = userDefaults.string(forKey: Self.serverKey) ?? Self.defaultServer
        let url = CalorieeAPI.serverURL(from: saved) ?? URL(string: Self.defaultServer)!
        serverAddress = url.absoluteString
        api = CalorieeAPI(baseURL: url)
        date = .today()
    }

    var timeZone: TimeZone {
        diary.flatMap { TimeZone(identifier: $0.user.timezone) } ?? .current
    }

    var today: DiaryDate { .today(in: timeZone) }
    var isToday: Bool { date == today }
    var displayName: String { diary?.user.displayName ?? "there" }

    // MARK: Loading

    /// Loads the diary for the selected date along with the food library and saved meals.
    func loadAll() async {
        isLoading = true
        defer { isLoading = false }
        async let diaryTask: Void = loadDiary()
        async let libraryTask: Void = loadLibrary()
        _ = await (diaryTask, libraryTask)
    }

    func loadDiary() async {
        let requested = date
        do {
            let loaded = try await api.diary(on: requested)
            guard requested == date else { return }
            let wasToday = diary == nil && requested == .today()
            diary = loaded
            loadError = nil
            // The diary day follows the account's time zone, which can differ from the device's.
            if wasToday, let zone = TimeZone(identifier: loaded.user.timezone), DiaryDate.today(in: zone) != requested {
                await select(DiaryDate.today(in: zone))
            }
        } catch is CancellationError {
        } catch {
            guard requested == date else { return }
            if diary == nil || diary?.date != requested.description { diary = nil }
            loadError = error.localizedDescription
        }
    }

    func loadLibrary() async {
        do {
            async let foodsTask = api.foods()
            async let savedTask = api.savedMeals()
            async let defaultsTask = api.defaults()
            (foods, savedMeals, defaults) = try await (foodsTask, savedTask, defaultsTask)
        } catch {
            if loadError == nil, diary != nil { actionError = error.localizedDescription }
        }
    }

    func loadWeek() async {
        let end = date
        do {
            let history = try await api.history(endingOn: end)
            guard end == date else { return }
            week = WeeklySummary(diaries: history, endingOn: end)
        } catch {
            actionError = error.localizedDescription
        }
    }

    func select(_ newDate: DiaryDate) async {
        guard newDate != date else { return }
        date = newDate
        week = nil
        await loadDiary()
    }

    func shiftDate(by days: Int) async {
        await select(date.adding(days: days))
    }

    // MARK: Server

    @discardableResult
    func updateServer(_ text: String) -> Bool {
        guard let url = CalorieeAPI.serverURL(from: text) else { return false }
        serverAddress = url.absoluteString
        UserDefaults.standard.set(serverAddress, forKey: Self.serverKey)
        api = CalorieeAPI(baseURL: url)
        diary = nil
        foods = []
        savedMeals = []
        defaults = []
        week = nil
        return true
    }

    // MARK: Actions

    /// Runs a mutation, refreshes affected data and reports the outcome. Returns whether it succeeded.
    @discardableResult
    func perform(_ success: String? = nil, refreshLibrary: Bool = false, _ action: () async throws -> Void) async -> Bool {
        isBusy = true
        defer { isBusy = false }
        do {
            try await action()
            await refresh(library: refreshLibrary)
            if let success { show(success) }
            return true
        } catch {
            actionError = error.localizedDescription
            // A version conflict means the diary changed elsewhere; show the current state.
            if (error as? APIError)?.isConflict == true { await refresh(library: false) }
            return false
        }
    }

    private func refresh(library: Bool) async {
        await loadDiary()
        if library { await loadLibrary() }
        if week != nil { await loadWeek() }
    }

    func show(_ message: String) {
        let toast = Toast(message: message)
        self.toast = toast
        Task {
            try? await Task.sleep(for: .seconds(2.5))
            if self.toast == toast { self.toast = nil }
        }
    }

    @discardableResult
    func log(_ plate: Plate, category: MealCategory) async -> Bool {
        let items = plate.mealItems
        let key = UUID()
        return await perform(plate.count == 1 ? "Added to \(category.title.lowercased())" : "\(plate.count) foods added to \(category.title.lowercased())") {
            try await api.logMeal(date: date, category: category, items: items, idempotencyKey: key)
        }
    }

    @discardableResult
    func updateQuantity(of item: LogItem, in meal: Meal, to quantity: Double) async -> Bool {
        await perform {
            try await api.updateItem(mealId: meal.id, itemId: item.id, version: meal.version, quantity: quantity)
        }
    }

    @discardableResult
    func replace(_ item: LogItem, in meal: Meal, with food: Food, quantity: Double) async -> Bool {
        await perform("Food replaced") {
            try await api.updateItem(mealId: meal.id, itemId: item.id, version: meal.version, quantity: quantity, replacingWith: food.id)
        }
    }

    @discardableResult
    func remove(_ item: LogItem, from meal: Meal) async -> Bool {
        await perform("\(item.snapshot.name) removed") {
            try await api.removeItem(mealId: meal.id, itemId: item.id, version: meal.version)
        }
    }

    @discardableResult
    func remove(_ meal: Meal) async -> Bool {
        await perform("Meal removed") {
            try await api.removeMeal(mealId: meal.id, version: meal.version)
        }
    }

    @discardableResult
    func logSaved(_ meal: SavedMeal, servings: Double, category: MealCategory) async -> Bool {
        let key = UUID()
        return await perform("\(meal.name) added to \(category.title.lowercased())") {
            try await api.logSavedMeal(id: meal.id, date: date, category: category, servings: servings, idempotencyKey: key)
        }
    }

    @discardableResult
    func saveRecipe(id: String?, name: String, yieldCount: Double, plate: Plate) async -> Bool {
        let ingredients = plate.ingredients
        let key = UUID()
        return await perform(id == nil ? "Saved meal created" : "Saved meal updated", refreshLibrary: true) {
            if let id {
                try await api.updateSavedMeal(id: id, name: name, yieldCount: yieldCount, items: ingredients, idempotencyKey: key)
            } else {
                try await api.createSavedMeal(name: name, yieldCount: yieldCount, items: ingredients, idempotencyKey: key)
            }
        }
    }

    @discardableResult
    func archive(_ meal: SavedMeal) async -> Bool {
        await perform("\(meal.name) archived", refreshLibrary: true) {
            try await api.archiveSavedMeal(id: meal.id)
        }
    }

    @discardableResult
    func setGoals(_ target: Target) async -> Bool {
        let key = UUID()
        return await perform("Daily goals saved") {
            try await api.setTarget(target, idempotencyKey: key)
        }
    }

    @discardableResult
    func setDefault(_ food: Food, concept: String) async -> Bool {
        await perform("\(food.name) is now your usual \(concept.lowercased())", refreshLibrary: true) {
            try await api.setDefault(concept: concept, foodId: food.id)
        }
    }

    @discardableResult
    func clearDefault(_ entry: FoodDefault) async -> Bool {
        await perform("Default cleared", refreshLibrary: true) {
            try await api.clearDefault(conceptId: entry.conceptId)
        }
    }

    /// Creates a personal food and returns it, or `nil` after reporting the failure.
    func createFood(_ food: NewFood) async -> Food? {
        var created: Food?
        let key = UUID()
        await perform(refreshLibrary: true) {
            created = try await api.createFood(food, idempotencyKey: key)
        }
        return created
    }

    /// Retains an external candidate locally so it can be logged.
    func retain(_ candidate: FoodCandidate) async throws -> Food {
        let food = try await api.importCandidate(candidate)
        Task { await loadLibrary() }
        return food
    }

    func food(id: String?) -> Food? {
        guard let id else { return nil }
        return foods.first { $0.id == id }
    }

    func defaultEntry(for food: Food) -> FoodDefault? {
        defaults.first { $0.foodId == food.id }
    }
}
