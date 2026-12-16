
@Composable
private fun MvRouteDialog(sheet: Boolean, close: () -> Unit, page: @Composable () -> Unit) {
    Dialog(onDismissRequest = close) { Surface { page() } }
}
