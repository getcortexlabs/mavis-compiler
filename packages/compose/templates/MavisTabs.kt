package mavis.generated

import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.semantics.clearAndSetSemantics
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.TextUnit
import androidx.compose.ui.unit.dp

internal data class MvTabBar(
    val initial: Int = 0,
    val selected: Color = Color.Unspecified,
    val normal: Color = Color.Unspecified,
    val background: Color = Color.Unspecified,
    val size: TextUnit = TextUnit.Unspecified,
) {
    @Composable
    fun Title(tab: MvTab, current: String) {
        Text(tab.title, color = if (current == tab.id) selected else normal, fontSize = size)
    }
}

internal data class MvTab(val id: String, val title: String, val icon: String?)

@Composable
internal fun MvTabs(tabs: List<MvTab>, selection: String?, change: ((String) -> Unit)?, modifier: Modifier, bar: MvTabBar = MvTabBar(), screen: @Composable (String) -> Unit) {
    var local by rememberSaveable { mutableStateOf(tabs[bar.initial].id) }
    val current = tabs.firstOrNull { it.id == (selection ?: local) }?.id ?: tabs.first().id
    val visited = remember { mutableStateListOf<String>() }
    SideEffect { if (current !in visited) visited.add(current) }
    val parentActive = MvActive.current
    /* tab bar */(tabs, current, { id -> if (change == null) local = id else change(id) }, modifier, bar) { bodyModifier ->
        // Keep the visited compositions, including their navigation and lazy-list state.
        Layout(modifier = bodyModifier, content = {
            for (tab in tabs) if (tab.id == current || tab.id in visited) key(tab.id) {
                val active = tab.id == current
                Box(Modifier.layoutId(tab.id).then(if (active) Modifier else Modifier.clearAndSetSemantics {})) {
                    CompositionLocalProvider(MvActive provides (parentActive && active)) { screen(tab.id) }
                }
            }
        }) { entries, constraints ->
            val visible = entries.first { it.layoutId == current }.measure(constraints)
            layout(visible.width, visible.height) { visible.placeRelative(0, 0) }
        }
    }
}

@Composable
private fun BottomTabs(tabs: List<MvTab>, current: String, select: (String) -> Unit, modifier: Modifier, bar: MvTabBar, body: @Composable (Modifier) -> Unit) {
    Column(modifier.fillMaxSize()) {
        body(Modifier.weight(1f).fillMaxWidth())
        NavigationBar(containerColor = if (bar.background == Color.Unspecified) NavigationBarDefaults.containerColor else bar.background) {
            for (tab in tabs) NavigationBarItem(selected = tab.id == current, onClick = { select(tab.id) },
                icon = { if (tab.icon != null) MvIcon(tab.icon, Modifier.size(24.dp), MvAccent, null) else bar.Title(tab, current) },
                label = if (tab.icon == null) null else { { bar.Title(tab, current) } })
        }
    }
}

@Composable
private fun TopTabs(tabs: List<MvTab>, current: String, select: (String) -> Unit, modifier: Modifier, bar: MvTabBar, body: @Composable (Modifier) -> Unit) {
    Column(modifier.fillMaxSize()) {
        PrimaryTabRow(selectedTabIndex = tabs.indexOfFirst { it.id == current },
            containerColor = if (bar.background == Color.Unspecified) TabRowDefaults.primaryContainerColor else bar.background) {
            for (tab in tabs) Tab(selected = tab.id == current, onClick = { select(tab.id) },
                text = { bar.Title(tab, current) }, icon = tab.icon?.let { name -> { MvIcon(name, Modifier.size(20.dp), MvAccent, null) } })
        }
        body(Modifier.weight(1f).fillMaxWidth())
    }
}
