import CalorieeKit
import SwiftUI

struct DailySummaryCard: View {
    let diary: Diary
    let onGoals: () -> Void

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(spacing: 20) {
                CalorieRing(progress: diary.progress(.calories))
                    .frame(width: 132, height: 132)
                calorieDetail
            }
            Divider()
            VStack(spacing: 14) {
                ForEach(Nutrient.macros) { nutrient in
                    MacroRow(progress: diary.progress(nutrient))
                }
            }
            if diary.incomplete.any {
                Label("* Known subtotals; some nutrition is missing.", systemImage: "info.circle")
                    .font(.caption)
                    .foregroundStyle(.secondary)
            }
        }
        .padding(18)
    }

    private var calorieDetail: some View {
        let progress = diary.progress(.calories)
        return VStack(alignment: .leading, spacing: 6) {
            if let remaining = progress.remaining {
                Text("\(NutritionFormat.whole(abs(remaining))) kcal")
                    .font(.title2.weight(.bold))
                    .monospacedDigit()
                    .contentTransition(.numericText())
                Text(remaining >= 0 ? "remaining today" : "above your goal")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                if let percent = progress.percent {
                    Badge(text: "\(percent)% of goal", tint: remaining >= 0 ? Palette.purple : Palette.orange)
                }
            } else {
                Text("No daily goal")
                    .font(.headline)
                Text("Set one to see what's left.")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            Button(action: onGoals) {
                Label(progress.goal == nil ? "Set goals" : "Daily goals", systemImage: "target")
                    .font(.subheadline.weight(.semibold))
            }
            .buttonStyle(.borderless)
            .padding(.top, 2)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

struct CalorieRing: View {
    let progress: NutrientProgress

    var body: some View {
        ZStack {
            Circle()
                .stroke(Palette.track, lineWidth: 14)
            Circle()
                .trim(from: 0, to: progress.fraction)
                .stroke(
                    AngularGradient(colors: [Palette.ringStart, Palette.ringEnd, Palette.ringStart], center: .center),
                    style: StrokeStyle(lineWidth: 14, lineCap: .round)
                )
                .rotationEffect(.degrees(-90))
                .animation(.snappy(duration: 0.6), value: progress.fraction)
            VStack(spacing: 0) {
                Image(systemName: "flame.fill")
                    .foregroundStyle(Palette.purple)
                    .font(.subheadline)
                Text(NutritionFormat.whole(progress.consumed))
                    .font(.title.weight(.bold))
                    .monospacedDigit()
                    .contentTransition(.numericText())
                    .minimumScaleFactor(0.6)
                    .lineLimit(1)
                Text(caption)
                    .font(.caption2)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            }
            .padding(.horizontal, 18)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Calories")
        .accessibilityValue(accessibilityValue)
    }

    private var caption: String {
        if progress.incomplete { return "known kcal" }
        if let goal = progress.goal { return "of \(NutritionFormat.whole(goal)) kcal" }
        return "kcal logged"
    }

    private var accessibilityValue: String {
        var text = "\(NutritionFormat.whole(progress.consumed)) kilocalories"
        if let goal = progress.goal { text += " of \(NutritionFormat.whole(goal))" }
        if progress.incomplete { text += ", some values unknown" }
        return text
    }
}

struct MacroRow: View {
    let progress: NutrientProgress

    var body: some View {
        let tint = Palette.color(for: progress.nutrient)
        HStack(spacing: 12) {
            Image(systemName: Palette.symbol(for: progress.nutrient))
                .font(.subheadline)
                .foregroundStyle(tint)
                .frame(width: 32, height: 32)
                .background(tint.opacity(0.14), in: RoundedRectangle(cornerRadius: 9, style: .continuous))
            VStack(alignment: .leading, spacing: 6) {
                HStack {
                    Text(progress.nutrient.title).font(.subheadline.weight(.semibold))
                    Spacer()
                    Text(amount)
                        .font(.subheadline)
                        .monospacedDigit()
                        .foregroundStyle(.secondary)
                }
                ProgressBar(fraction: progress.fraction, tint: tint)
            }
            Text(progress.percent.map { "\($0)%" } ?? "—")
                .font(.caption.weight(.semibold))
                .monospacedDigit()
                .foregroundStyle(.secondary)
                .frame(width: 40, alignment: .trailing)
        }
        .accessibilityElement(children: .combine)
    }

    private var amount: String {
        var text = "\(NutritionFormat.whole(progress.consumed)) g"
        if let goal = progress.goal { text += " / \(NutritionFormat.whole(goal)) g" }
        if progress.incomplete { text += " *" }
        return text
    }
}
