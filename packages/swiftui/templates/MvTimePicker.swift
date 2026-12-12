import SwiftUI

/// A time of day kept as `09:30`, picked with the hours and minutes of the platform's picker.
struct MvTimePicker: View {
    @Binding var value: String
    let label: String

    static func parse(_ value: String) -> Date? {
        let parts = value.split(separator: ":").compactMap { Int($0) }
        guard parts.count == 2, (0..<24).contains(parts[0]), (0..<60).contains(parts[1]) else { return nil }
        return Calendar.current.date(bySettingHour: parts[0], minute: parts[1], second: 0, of: Date())
    }

    static func format(_ date: Date) -> String {
        let time = Calendar.current.dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", time.hour ?? 0, time.minute ?? 0)
    }

    var body: some View {
        DatePicker(
            selection: Binding(get: { Self.parse(value) ?? Date() }, set: { value = Self.format($0) }),
            displayedComponents: [.hourAndMinute]
        ) { Text(verbatim: label) }
    }
}
