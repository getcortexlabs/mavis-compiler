import SwiftUI

/// What a slider drags, as the Double that SwiftUI's Slider takes: a whole number is rounded.
func mvDoubles(_ value: Binding<Double>) -> Binding<Double> { value }

func mvDoubles(_ value: Binding<Int>) -> Binding<Double> {
    Binding(get: { Double(value.wrappedValue) }, set: { value.wrappedValue = Int($0.rounded()) })
}
