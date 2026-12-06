import Foundation

/// A calendar day in the diary, serialized as `YYYY-MM-DD`.
public struct DiaryDate: Hashable, Comparable, Codable, Sendable, CustomStringConvertible {
    public let year: Int
    public let month: Int
    public let day: Int

    public init(year: Int, month: Int, day: Int) {
        self.year = year
        self.month = month
        self.day = day
    }

    public init?(_ string: String) {
        let parts = string.split(separator: "-")
        guard parts.count == 3, parts[0].count == 4, parts[1].count == 2, parts[2].count == 2,
              let y = Int(parts[0]), let m = Int(parts[1]), let d = Int(parts[2]),
              (1...12).contains(m), (1...31).contains(d)
        else { return nil }
        let candidate = DiaryDate(year: y, month: m, day: d)
        // Reject impossible dates such as 2026-02-30.
        guard DiaryDate(candidate.noon, calendar: DiaryDate.utcCalendar) == candidate else { return nil }
        self = candidate
    }

    /// The day containing `instant` in the given time zone.
    public init(_ instant: Date, timeZone: TimeZone) {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        self.init(instant, calendar: calendar)
    }

    init(_ instant: Date, calendar: Calendar) {
        let c = calendar.dateComponents([.year, .month, .day], from: instant)
        self.init(year: c.year!, month: c.month!, day: c.day!)
    }

    public static func today(in timeZone: TimeZone = .current) -> DiaryDate {
        DiaryDate(Date(), timeZone: timeZone)
    }

    public var description: String {
        String(format: "%04d-%02d-%02d", year, month, day)
    }

    public func adding(days: Int) -> DiaryDate {
        let shifted = DiaryDate.utcCalendar.date(byAdding: .day, value: days, to: noon)!
        return DiaryDate(shifted, calendar: DiaryDate.utcCalendar)
    }

    /// Noon on this day in the given time zone, a stable instant for display and pickers.
    public func date(in timeZone: TimeZone = .current) -> Date {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = timeZone
        return calendar.date(from: DateComponents(year: year, month: month, day: day, hour: 12))!
    }

    public static func < (lhs: DiaryDate, rhs: DiaryDate) -> Bool {
        (lhs.year, lhs.month, lhs.day) < (rhs.year, rhs.month, rhs.day)
    }

    public init(from decoder: Decoder) throws {
        let text = try decoder.singleValueContainer().decode(String.self)
        guard let date = DiaryDate(text) else {
            throw DecodingError.dataCorrupted(.init(codingPath: decoder.codingPath, debugDescription: "Invalid date \(text)"))
        }
        self = date
    }

    public func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        try c.encode(description)
    }

    private var noon: Date {
        DiaryDate.utcCalendar.date(from: DateComponents(year: year, month: month, day: day, hour: 12))!
    }

    private static let utcCalendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "UTC")!
        return calendar
    }()
}
