
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun MvRouteDialog(sheet: Boolean, close: () -> Unit, page: @Composable () -> Unit) {
    if (sheet) {
        val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
        ModalBottomSheet(
            onDismissRequest = close,
            sheetState = state,
            containerColor = MvBackground,
            contentColor = MvTextStyle.current.color,
            dragHandle = { BottomSheetDefaults.DragHandle(color = MvTextStyle.current.color.copy(alpha = 0.55f)) },
        ) { page() }
    } else {
        Dialog(onDismissRequest = close, properties = DialogProperties(usePlatformDefaultWidth = false)) {
            Surface(Modifier.fillMaxSize()) { page() }
        }
    }
}
