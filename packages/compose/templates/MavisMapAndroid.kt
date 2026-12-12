package mavis.generated

import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import com.google.android.gms.maps.model.CameraPosition
import com.google.android.gms.maps.model.LatLng
import com.google.maps.android.compose.GoogleMap
import com.google.maps.android.compose.Marker
import com.google.maps.android.compose.MarkerState
import com.google.maps.android.compose.rememberCameraPositionState

/** A map around a place, with a pin on it when it has a title. A zoom of 1 shows the whole world. */
@Composable
internal fun MvMapView(latitude: Double, longitude: Double, zoom: Double, title: String?, modifier: Modifier) {
    val place = LatLng(latitude, longitude)
    val camera = rememberCameraPositionState { position = CameraPosition.fromLatLngZoom(place, zoom.toFloat()) }
    LaunchedEffect(latitude, longitude, zoom) {
        camera.position = CameraPosition.fromLatLngZoom(place, zoom.toFloat())
    }
    GoogleMap(modifier = modifier, cameraPositionState = camera) {
        if (title != null) Marker(state = remember(place) { MarkerState(position = place) }, title = title)
    }
}
