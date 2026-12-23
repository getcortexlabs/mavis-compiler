
/**
 * The window of a cover dims nothing and moves in no way of its own. A window that dims what is
 * behind it has the system draw the icons of the status bar in white, whatever is under them.
 * It makes room for the keyboard as the app does, where a dialog would only slide up to its field.
 */
@Composable
private fun MvCoverWindow() {
    val window = (androidx.compose.ui.platform.LocalView.current.parent as? androidx.compose.ui.window.DialogWindowProvider)?.window ?: return
    SideEffect {
        window.clearFlags(android.view.WindowManager.LayoutParams.FLAG_DIM_BEHIND)
        window.setWindowAnimations(0)
        @Suppress("DEPRECATION")
        window.setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE)
    }
}

private fun mvCoverProperties() = DialogProperties(usePlatformDefaultWidth = false, dismissOnClickOutside = false)
