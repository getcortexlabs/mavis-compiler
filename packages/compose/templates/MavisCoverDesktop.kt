
@Composable
private fun MvCoverWindow() {}

/** A dialog of a desktop darkens what is behind it unless it is told not to. */
@OptIn(androidx.compose.ui.ExperimentalComposeUiApi::class)
private fun mvCoverProperties() = DialogProperties(usePlatformDefaultWidth = false, dismissOnClickOutside = false, scrimColor = Color.Transparent)
