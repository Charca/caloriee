import CalorieeKit
import SwiftUI

enum TodaySheet: Identifiable {
    case add(MealCategory)
    case edit(Meal, LogItem)
    case replace(Meal, LogItem)
    case saveRecipe(Meal)
    case goals
    case calendar

    var id: String {
        switch self {
        case let .add(category): "add-\(category.rawValue)"
        case let .edit(meal, item): "edit-\(meal.id)-\(item.id)"
        case let .replace(meal, item): "replace-\(meal.id)-\(item.id)"
        case let .saveRecipe(meal): "save-\(meal.id)"
        case .goals: "goals"
        case .calendar: "calendar"
        }
    }
}

struct TodayView: View {
    @Environment(AppStore.self) private var store
    @State private var sheet: TodaySheet?
    @State private var pendingMealRemoval: Meal?

    var body: some View {
        NavigationStack {
            content
                .navigationTitle(title)
                .navigationBarTitleDisplayMode(.inline)
                .toolbar { toolbar }
                .sheet(item: $sheet) { sheet in
                    sheetContent(sheet)
                }
                .confirmationDialog(
                    "Remove this meal?",
                    isPresented: Binding(get: { pendingMealRemoval != nil }, set: { if !$0 { pendingMealRemoval = nil } }),
                    titleVisibility: .visible,
                    presenting: pendingMealRemoval
                ) { meal in
                    Button("Remove \(meal.name)", role: .destructive) {
                        Task { await store.remove(meal) }
                    }
                } message: { meal in
                    Text("All \(meal.items.count) item\(meal.items.count == 1 ? "" : "s") will be removed from your diary.")
                }
        }
    }

    @ViewBuilder
    private var content: some View {
        if let diary = store.diary, diary.date == store.date.description {
            diaryList(diary)
        } else if let error = store.loadError {
            ConnectionProblemView(message: error)
        } else {
            ProgressView("Getting your day ready…")
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }

    private func diaryList(_ diary: Diary) -> some View {
        List {
            Section {
                GreetingHeader(name: store.displayName, isToday: store.isToday)
                    .listRowBackground(Color.clear)
                    .listRowInsets(EdgeInsets(top: 4, leading: 4, bottom: 4, trailing: 4))
            }
            .listSectionSpacing(4)

            Section {
                DailySummaryCard(diary: diary) { sheet = .goals }
                    .listRowInsets(EdgeInsets())
            }
            .listRowSeparator(.hidden)

            ForEach(MealCategory.allCases) { category in
                MealCategorySection(
                    category: category,
                    meals: diary.meals(in: category),
                    calories: diary.calories(in: category),
                    onAdd: { sheet = .add(category) },
                    onEdit: { meal, item in sheet = .edit(meal, item) },
                    onReplace: { meal, item in sheet = .replace(meal, item) },
                    onSaveRecipe: { meal in sheet = .saveRecipe(meal) },
                    onRemoveMeal: { meal in pendingMealRemoval = meal }
                )
            }

            if !store.savedMeals.isEmpty {
                QuickSavedSection(category: suggestedCategory)
            }
        }
        .listStyle(.insetGrouped)
        .refreshable { await store.loadAll() }
        .animation(.default, value: diary)
    }

    @ToolbarContentBuilder
    private var toolbar: some ToolbarContent {
        ToolbarItemGroup(placement: .topBarLeading) {
            Button {
                Task { await store.shiftDate(by: -1) }
            } label: {
                Image(systemName: "chevron.left")
            }
            .accessibilityLabel("Previous day")
            Button {
                Task { await store.shiftDate(by: 1) }
            } label: {
                Image(systemName: "chevron.right")
            }
            .accessibilityLabel("Next day")
        }
        ToolbarItem(placement: .principal) {
            Button { sheet = .calendar } label: {
                HStack(spacing: 4) {
                    Text(title).font(.headline)
                    Image(systemName: "chevron.down").font(.caption.weight(.semibold))
                }
                .foregroundStyle(.primary)
            }
            .accessibilityLabel("Diary date, \(title)")
            .accessibilityHint("Choose another day")
        }
        ToolbarItemGroup(placement: .topBarTrailing) {
            if !store.isToday {
                Button("Today") {
                    Task { await store.select(store.today) }
                }
            }
            Button { sheet = .add(suggestedCategory) } label: {
                Image(systemName: "plus.circle.fill")
            }
            .accessibilityLabel("Add food")
            .disabled(store.diary == nil)
        }
    }

    @ViewBuilder
    private func sheetContent(_ sheet: TodaySheet) -> some View {
        switch sheet {
        case let .add(category):
            AddFoodSheet(mode: .log(category))
        case let .edit(meal, item):
            ItemEditorSheet(meal: meal, item: item) { self.sheet = .replace(meal, item) }
        case let .replace(meal, item):
            AddFoodSheet(mode: .replace(meal, item))
        case let .saveRecipe(meal):
            SavedMealEditor(name: meal.name, yieldCount: 1, plate: Plate(meal: meal, foods: store.foods), skippedEstimates: meal.items.filter { $0.foodId == nil }.count)
        case .goals:
            GoalsView()
        case .calendar:
            CalendarSheet()
        }
    }

    private var title: String {
        let date = store.date.date(in: .current)
        let label = date.formatted(.dateTime.month(.abbreviated).day())
        if store.isToday { return "Today, \(label)" }
        if store.date == store.today.adding(days: -1) { return "Yesterday, \(label)" }
        return date.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day())
    }

    private var suggestedCategory: MealCategory {
        store.isToday ? .suggested(forHour: Calendar.current.component(.hour, from: .now)) : .snack
    }
}

private struct GreetingHeader: View {
    let name: String
    let isToday: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("A LITTLE BETTER, EVERY DAY")
                .font(.caption2.weight(.bold))
                .tracking(1.2)
                .foregroundStyle(Palette.purple)
            Text(isToday ? "\(greeting), \(name)" : "Looking back, \(name)")
                .font(.title2.weight(.bold))
            Text("A little clarity for your everyday nutrition.")
                .font(.subheadline)
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var greeting: String {
        let hour = Calendar.current.component(.hour, from: .now)
        return hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening"
    }
}

private struct CalendarSheet: View {
    @Environment(AppStore.self) private var store
    @Environment(\.dismiss) private var dismiss
    @State private var selection = Date()

    var body: some View {
        NavigationStack {
            DatePicker("Diary date", selection: $selection, displayedComponents: .date)
                .datePickerStyle(.graphical)
                .padding()
                .navigationTitle("Choose a day")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Go") {
                            let chosen = DiaryDate(selection, timeZone: .current)
                            dismiss()
                            Task { await store.select(chosen) }
                        }
                    }
                }
                .onAppear { selection = store.date.date(in: .current) }
        }
        .presentationDetents([.medium, .large])
    }
}
