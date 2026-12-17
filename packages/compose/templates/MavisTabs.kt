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
import androidx.compose.ui.unit.Dp

internal data class MvTabBar(
    val initial: Int = 0,
    val selected: Color = Color.Unspecified,
    val normal: Color = Color.Unspecified,
    val background: Color = Color.Unspecified,
    val size: TextUnit = TextUnit.Unspecified,
    val rail: Dp = 0.dp,
) {
    @Composable
    fun Title(tab: MvTab, current: String) {
        Text(tab.title, color = if (current == tab.id) selected else normal, fontSize = size)
    }
}

internal fun mvTabBadge(value: Any?): String? = when (value) {
    null, "", 0, 0L, 0.0, -0.0 -> null
    is Double -> value.toString().removeSuffix(".0")
    else -> value.toString()
}

internal data class MvTab(
    val id: String, val title: String, val icon: String?,
    val drawable: String? = null, val badge: String? = null, val hidden: Boolean = false,
)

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
    val hidden = tabs.first { it.id == current }.hidden
    val background = if (bar.background == Color.Unspecified) NavigationBarDefaults.containerColor else bar.background
    BoxWithConstraints(modifier.fillMaxSize()) {
        val rail = bar.rail > 0.dp && maxWidth >= bar.rail
        Row(Modifier.fillMaxSize()) {
            if (rail && !hidden) NavigationRail(containerColor = background) {
                for (tab in tabs) NavigationRailItem(selected = tab.id == current, onClick = { select(tab.id) },
                    icon = { WithBadge(tab) { TabIcon(tab, current, bar) } },
                    label = if (tab.icon == null && tab.drawable == null) null else { { bar.Title(tab, current) } })
            }
            Column(Modifier.weight(1f).fillMaxHeight()) {
                body(Modifier.weight(1f).fillMaxWidth())
                if (!rail && !hidden) NavigationBar(containerColor = background) {
                    for (tab in tabs) NavigationBarItem(selected = tab.id == current, onClick = { select(tab.id) },
                        icon = { WithBadge(tab) { TabIcon(tab, current, bar) } },
                        label = if (tab.icon == null && tab.drawable == null) null else { { bar.Title(tab, current) } })
                }
            }
        }
    }
}

@Composable
private fun WithBadge(tab: MvTab, content: @Composable () -> Unit) {
    val count = tab.badge
    if (count == null) content()
    else BadgedBox(badge = { Badge { Text(count) } }) { content() }
}

@Composable
private fun TabIcon(tab: MvTab, current: String, bar: MvTabBar) {
    /* android icon */
    if (tab.icon != null) MvIcon(tab.icon, Modifier.size(24.dp), MvAccent, null)
    else bar.Title(tab, current)
}

@Composable
private fun TopTabs(tabs: List<MvTab>, current: String, select: (String) -> Unit, modifier: Modifier, bar: MvTabBar, body: @Composable (Modifier) -> Unit) {
    Column(modifier.fillMaxSize()) {
        if (!tabs.first { it.id == current }.hidden) PrimaryTabRow(selectedTabIndex = tabs.indexOfFirst { it.id == current },
            containerColor = if (bar.background == Color.Unspecified) TabRowDefaults.primaryContainerColor else bar.background) {
            for (tab in tabs) Tab(selected = tab.id == current, onClick = { select(tab.id) },
                text = { WithBadge(tab) { bar.Title(tab, current) } }, icon = tab.icon?.let { name -> { MvIcon(name, Modifier.size(20.dp), MvAccent, null) } })
        }
        body(Modifier.weight(1f).fillMaxWidth())
    }
}
