import MapKit
import SwiftUI

/// A map around a place, with a pin on it when it has a title. A zoom of 1 shows the whole world.
struct MvMapView: View {
    let latitude: Double
    let longitude: Double
    let zoom: Double
    let title: String?
    @State private var position: MapCameraPosition = .automatic

    private var center: CLLocationCoordinate2D {
        CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
    }

    private var region: MKCoordinateRegion {
        let span = 360 / pow(2, max(1, min(zoom, 20)))
        return MKCoordinateRegion(center: center, span: MKCoordinateSpan(latitudeDelta: span, longitudeDelta: span))
    }

    var body: some View {
        Map(position: $position) {
            if let title { Marker(title, coordinate: center) }
        }
        .onAppear { position = .region(region) }
        .onChange(of: [latitude, longitude, zoom]) { position = .region(region) }
    }
}
