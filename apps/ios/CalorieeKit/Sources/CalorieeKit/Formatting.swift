import Foundation

public enum NutritionFormat {
    /// Whole-number display with grouping, e.g. `1,240`. Unknown values show as `—`.
    public static func whole(_ value: Double?, locale: Locale = .current) -> String {
        guard let value else { return "—" }
        let formatter = NumberFormatter()
        formatter.locale = locale
        formatter.numberStyle = .decimal
        formatter.maximumFractionDigits = 0
        formatter.roundingMode = .halfUp
        return formatter.string(from: NSNumber(value: value)) ?? String(Int(value.rounded()))
    }

    /// Quantity display with limited decimals, e.g. `150` or `37.5`.
    public static func quantity(_ value: Double, maximumFractionDigits: Int = 1, locale: Locale = .current) -> String {
        let formatter = NumberFormatter()
        formatter.locale = locale
        formatter.numberStyle = .decimal
        formatter.usesGroupingSeparator = false
        formatter.maximumFractionDigits = maximumFractionDigits
        formatter.minimumFractionDigits = 0
        return formatter.string(from: NSNumber(value: value)) ?? String(value)
    }

    /// Parses user input such as `37.5`, `37,5` or `1.234,5`; the last separator is the decimal point.
    /// Blank input is `nil`; invalid input is `.nan`.
    public static func parse(_ text: String) -> Double? {
        let trimmed = text.trimmingCharacters(in: .whitespaces)
        guard !trimmed.isEmpty else { return nil }
        var normalized = trimmed
        if let last = trimmed.lastIndex(where: { $0 == "." || $0 == "," }) {
            let whole = trimmed[..<last].filter { $0 != "." && $0 != "," }
            normalized = whole + "." + trimmed[trimmed.index(after: last)...]
        }
        guard let value = Double(normalized), value.isFinite else { return .nan }
        return value
    }

    /// Text for editing an existing value; unknown values are blank.
    public static func editable(_ value: Double?) -> String {
        guard let value else { return "" }
        let rounded = (value * 1000).rounded() / 1000
        return rounded == rounded.rounded() ? String(Int(rounded)) : String(rounded)
    }

    public static func amount(_ value: Double?, _ nutrient: Nutrient, incomplete: Bool = false) -> String {
        "\(whole(value)) \(nutrient.unitLabel)\(incomplete ? "*" : "")"
    }
}
