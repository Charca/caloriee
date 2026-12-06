import CalorieeKit
import Charts
import SwiftUI

struct InsightsView: View {
    @Environment(AppStore.self) private var store

    var body: some View {
        NavigationStack {
            Group {
                if let week = store.week {
                    content(week)
                } else if let error = store.loadError, store.diary == nil {
                    ConnectionProblemView(message: error)
                } else {
                    ProgressView("Looking at your week…")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            }
            .navigationTitle("A week of nourishment")
            .navigationBarTitleDisplayMode(.inline)
            .task(id: store.date) { await store.loadWeek() }
            .refreshable { await store.loadWeek() }
        }
    }

    private func content(_ week: WeeklySummary) -> some View {
        List {
            Section {
                Text("Small, consistent steps add up. Here's the seven days ending \(endLabel).")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 0, trailing: 4))
            }
            Section {
                HStack(spacing: 12) {
                    StatTile(title: "Avg. energy", value: week.average(.calories), unit: "kcal", tint: Palette.purple)
                    StatTile(title: "Avg. protein", value: week.average(.protein), unit: "g", tint: Palette.purple)
                    StatTile(
                        title: "Within goal",
                        text: week.daysWithGoal == 0 ? "—" : "\(week.daysWithinGoal)/\(week.daysWithGoal)",
                        unit: "days",
                        tint: Palette.orange
                    )
                }
                .listRowBackground(Color.clear)
                .listRowInsets(EdgeInsets())
            } footer: {
                Text("Averages use the \(week.loggedDays.count) day\(week.loggedDays.count == 1 ? "" : "s") with logged food.")
            }

            Section("Daily energy") {
                CaloriesChart(week: week)
                    .frame(height: 220)
                    .padding(.vertical, 8)
            }

            Section("Macros per day") {
                ForEach(week.days.reversed()) { day in
                    HStack {
                        VStack(alignment: .leading, spacing: 2) {
                            Text(day.date.date(in: .current).formatted(.dateTime.weekday(.wide).month(.abbreviated).day()))
                                .font(.subheadline.weight(.medium))
                            if day.logged {
                                NutritionLine(nutrition: day.nutrition)
                            } else {
                                Text("Nothing logged").font(.caption).foregroundStyle(.secondary)
                            }
                        }
                        Spacer()
                        if day.logged {
                            Text("\(NutritionFormat.whole(day.nutrition.calories)) kcal")
                                .font(.subheadline.weight(.semibold))
                                .monospacedDigit()
                        }
                    }
                    .contentShape(Rectangle())
                    .onTapGesture {
                        Task { await store.select(day.date) }
                    }
                }
            }
        }
        .listStyle(.insetGrouped)
    }

    private var endLabel: String {
        store.isToday ? "today" : store.date.date(in: .current).formatted(.dateTime.month(.wide).day())
    }
}

private struct StatTile: View {
    let title: String
    var value: Double?
    var text: String?
    let unit: String
    let tint: Color

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(title).font(.caption).foregroundStyle(.secondary)
            HStack(alignment: .firstTextBaseline, spacing: 3) {
                Text(text ?? NutritionFormat.whole(value))
                    .font(.title3.weight(.bold))
                    .monospacedDigit()
                    .foregroundStyle(tint)
                Text(unit).font(.caption).foregroundStyle(.secondary)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(Color(.secondarySystemGroupedBackground), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .accessibilityElement(children: .combine)
    }
}

private struct CaloriesChart: View {
    let week: WeeklySummary

    private var goal: Double? { week.days.last(where: { $0.goalCalories != nil })?.goalCalories }

    var body: some View {
        Chart {
            ForEach(week.days) { day in
                BarMark(
                    x: .value("Day", day.date.date(in: .current), unit: .day),
                    y: .value("Calories", day.nutrition.calories ?? 0)
                )
                .foregroundStyle(
                    LinearGradient(colors: [Palette.ringStart, Palette.ringEnd], startPoint: .top, endPoint: .bottom)
                )
                .cornerRadius(6)
                .opacity(day.logged ? 1 : 0.25)
            }
            if let goal {
                RuleMark(y: .value("Goal", goal))
                    .lineStyle(StrokeStyle(lineWidth: 1.5, dash: [5, 4]))
                    .foregroundStyle(Palette.orange)
                    .annotation(position: .top, alignment: .leading) {
                        Text("Goal \(NutritionFormat.whole(goal))")
                            .font(.caption2.weight(.semibold))
                            .foregroundStyle(Palette.orange)
                    }
            }
        }
        .chartXAxis {
            AxisMarks(values: .stride(by: .day)) { _ in
                AxisValueLabel(format: .dateTime.weekday(.narrow), centered: true)
            }
        }
        .accessibilityLabel("Calories for the last seven days")
    }
}
