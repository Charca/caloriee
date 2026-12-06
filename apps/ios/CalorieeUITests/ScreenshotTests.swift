import XCTest

/// Walks through the main screens against a running, seeded API and captures screenshots.
/// Set `SCREENSHOT_DIR` (for xcodebuild, `TEST_RUNNER_SCREENSHOT_DIR`) to also write PNG files.
final class ScreenshotTests: XCTestCase {
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = true
    }

    func testLightModeTour() throws {
        launch(appearance: "light")

        snap("01-today")
        app.swipeUp()
        snap("02-today-meals")

        let chicken = app.buttons.containing(NSPredicate(format: "label CONTAINS 'Chicken breast'")).firstMatch
        XCTAssertTrue(chicken.waitForExistence(timeout: 10))
        chicken.tap()
        XCTAssertTrue(app.navigationBars["Edit entry"].waitForExistence(timeout: 5))
        snap("03-edit-entry")
        app.buttons["Cancel"].tap()

        app.swipeDown()
        app.buttons["Add food"].firstMatch.tap()
        let apple = app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'Apple'")).firstMatch
        XCTAssertTrue(apple.waitForExistence(timeout: 10))
        apple.tap()
        app.buttons.containing(NSPredicate(format: "label BEGINSWITH 'Egg, cooked'")).firstMatch.tap()
        snap("04-add-food")
        let plate = app.buttons.containing(NSPredicate(format: "label CONTAINS 'Your plate'")).firstMatch
        XCTAssertTrue(plate.waitForExistence(timeout: 5))
        plate.tap()
        XCTAssertTrue(app.navigationBars["Review plate"].waitForExistence(timeout: 5))
        snap("05-review-plate")
        app.navigationBars["Review plate"].buttons.element(boundBy: 0).tap()
        app.buttons["Cancel"].firstMatch.tap()

        app.tabBars.buttons["Insights"].tap()
        XCTAssertTrue(app.navigationBars["A week of nourishment"].waitForExistence(timeout: 10))
        _ = app.staticTexts.containing(NSPredicate(format: "label CONTAINS[c] 'daily energy'")).firstMatch.waitForExistence(timeout: 5)
        snap("06-insights")

        app.tabBars.buttons["Foods"].tap()
        XCTAssertTrue(app.navigationBars["Food library"].waitForExistence(timeout: 5))
        snap("07-foods")
        app.buttons.containing(NSPredicate(format: "label CONTAINS 'Greek yogurt'")).firstMatch.tap()
        snap("08-food-detail")

        app.tabBars.buttons["Saved"].tap()
        XCTAssertTrue(app.navigationBars["Saved meals"].waitForExistence(timeout: 5))
        snap("09-saved-meals")
        app.buttons.containing(NSPredicate(format: "label CONTAINS 'My yogurt bowl'")).firstMatch.tap()
        snap("10-saved-meal-detail")

        app.tabBars.buttons["Settings"].tap()
        snap("11-settings")
    }

    func testDarkModeToday() throws {
        launch(appearance: "dark")
        snap("12-today-dark")
        app.swipeUp()
        snap("13-today-meals-dark")
    }

    private func launch(appearance: String) {
        app = XCUIApplication()
        app.launchArguments = ["-appearance", appearance]
        app.launch()
        let breakfast = app.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] 'breakfast'")).firstMatch
        XCTAssertTrue(breakfast.waitForExistence(timeout: 20), "Diary did not load; is the API running?")
    }

    private func snap(_ name: String) {
        sleep(1)
        let screenshot = XCUIScreen.main.screenshot()
        let attachment = XCTAttachment(screenshot: screenshot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
        if let dir = ProcessInfo.processInfo.environment["SCREENSHOT_DIR"] {
            try? screenshot.pngRepresentation.write(to: URL(fileURLWithPath: dir).appendingPathComponent("\(name).png"))
        }
    }
}
