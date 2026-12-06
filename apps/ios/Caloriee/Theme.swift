import CalorieeKit
import SwiftUI
import UIKit

enum Palette {
    static let purple = dynamic(light: 0x8750DB, dark: 0xB680F0)
    static let soft = dynamic(light: 0xF5EFFF, dark: 0x362645)
    static let orange = Color(hex: 0xF5A35C)
    static let blue = Color(hex: 0x6EABF1)
    static let ringStart = Color(hex: 0xD294F5)
    static let ringEnd = Color(hex: 0x8853F0)
    static let track = dynamic(light: 0xEEEBF2, dark: 0x342D3E)

    static func color(for nutrient: Nutrient) -> Color {
        switch nutrient {
        case .calories, .protein: purple
        case .carbs: orange
        case .fat: blue
        }
    }

    static func symbol(for nutrient: Nutrient) -> String {
        switch nutrient {
        case .calories: "flame.fill"
        case .protein: "dumbbell.fill"
        case .carbs: "leaf.fill"
        case .fat: "drop.fill"
        }
    }

    static func symbol(for category: MealCategory) -> String {
        switch category {
        case .breakfast: "sunrise.fill"
        case .lunch: "sun.max.fill"
        case .dinner: "moon.stars.fill"
        case .snack: "carrot.fill"
        }
    }

    private static func dynamic(light: UInt32, dark: UInt32) -> Color {
        Color(UIColor { traits in
            UIColor(hex: traits.userInterfaceStyle == .dark ? dark : light)
        })
    }
}

extension Color {
    init(hex: UInt32) {
        self.init(UIColor(hex: hex))
    }
}

extension UIColor {
    convenience init(hex: UInt32) {
        self.init(
            red: CGFloat((hex >> 16) & 0xFF) / 255,
            green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255,
            alpha: 1
        )
    }
}

enum Appearance: String, CaseIterable, Identifiable {
    case system, light, dark
    var id: String { rawValue }
    var title: String { rawValue.capitalized }
    var colorScheme: ColorScheme? {
        switch self {
        case .system: nil
        case .light: .light
        case .dark: .dark
        }
    }
}

/// Emoji in a rounded tile, used for foods and meals.
struct EmojiTile: View {
    let emoji: String
    var size: CGFloat = 40

    var body: some View {
        Text(emoji)
            .font(.system(size: size * 0.5))
            .frame(width: size, height: size)
            .background(Palette.soft, in: RoundedRectangle(cornerRadius: size * 0.3, style: .continuous))
            .accessibilityHidden(true)
    }
}

/// Small capsule label, e.g. "Your usual" or an estimate marker.
struct Badge: View {
    let text: String
    var systemImage: String?
    var tint: Color = Palette.purple

    var body: some View {
        HStack(spacing: 3) {
            if let systemImage { Image(systemName: systemImage).imageScale(.small) }
            Text(text)
        }
        .font(.caption2.weight(.semibold))
        .padding(.horizontal, 7)
        .padding(.vertical, 3)
        .foregroundStyle(tint)
        .background(tint.opacity(0.12), in: Capsule())
    }
}

struct ProgressBar: View {
    let fraction: Double
    let tint: Color

    var body: some View {
        GeometryReader { proxy in
            ZStack(alignment: .leading) {
                Capsule().fill(Palette.track)
                Capsule().fill(tint).frame(width: max(0, proxy.size.width * fraction))
            }
        }
        .frame(height: 7)
        .animation(.snappy, value: fraction)
    }
}

/// Inline nutrition line such as "110 kcal · 15 g P · 5 g C · 3 g F".
struct NutritionLine: View {
    let nutrition: Nutrition
    var incomplete: Incompleteness = Incompleteness()

    var body: some View {
        Text(text)
            .font(.caption)
            .foregroundStyle(.secondary)
            .monospacedDigit()
    }

    private var text: String {
        let calories = NutritionFormat.amount(nutrition.calories, .calories, incomplete: incomplete.calories)
        let macros = Nutrient.macros.map { nutrient in
            "\(NutritionFormat.whole(nutrition[nutrient])) g \(nutrient.title.prefix(1))\(incomplete[nutrient] ? "*" : "")"
        }
        return ([calories] + macros).joined(separator: " · ")
    }
}

/// A labeled numeric text field with a unit suffix that accepts locale decimal separators.
struct NumberField: View {
    let title: String
    @Binding var text: String
    var unit: String
    var prompt: String = "Unknown"

    var body: some View {
        LabeledContent(title) {
            HStack(spacing: 6) {
                TextField(title, text: $text, prompt: Text(prompt))
                    .keyboardType(.decimalPad)
                    .multilineTextAlignment(.trailing)
                    .monospacedDigit()
                Text(unit).foregroundStyle(.secondary)
            }
        }
    }
}
