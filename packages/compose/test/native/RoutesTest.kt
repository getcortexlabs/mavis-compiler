import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import com.example.routes.platform.routeParam
import com.example.routes.platform.routeStack
import com.example.routes.ui.App
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class RoutesTest {
    @get:Rule val ui = createComposeRule()

    @Test fun parentPathsKeepEscapedSegments() {
        val target = "/saved/A%2FB+C/map?x=1#top"
        val patterns = listOf("/saved", "/saved/:id", "/saved/:id/map")
        val parents = listOf("", "/saved", "/saved/:id")
        val stack = routeStack(listOf("/saved"), target, "push", patterns, parents, false)
        assertEquals(listOf("/saved", "/saved/A%2FB+C", target), stack)
        assertEquals("A/B+C", routeParam(target, patterns[2], "id"))
        assertEquals(stack, routeStack(stack, target, "push", patterns, emptyList(), false))
        assertEquals(stack, routeStack(stack, "/bad", "replace", patterns, emptyList(), true))
    }

    @Test fun eachFrameKeepsItsOwnHistory() = with(ui) {
        setContent { App() }
        fun see(text: String) { onNodeWithText(text).assertIsDisplayed() }
        fun tap(text: String) { onNodeWithText(text).performClick() }

        see("Explore places")
        tap("Visit Kyoto")
        see("Visiting Kyoto")
        tap("Saved")
        see("Saved places")
        tap("Visit Lisbon")
        see("Visiting Lisbon")
        tap("Explore")
        see("Visiting Kyoto")
        tap("Saved")
        see("Visiting Lisbon")
        tap("Show map")
        see("Map of Lisbon")
        onNodeWithText("Saved").assertDoesNotExist()
        tap("Back to place")
        see("Visiting Lisbon")
        tap("Start exploring")
        see("Explore places")
        tap("Saved")
        see("Visiting Lisbon")
        tap("Saved")
        see("Saved places")
        tap("Visit Lima")
        see("Visiting Lima")
        tap("Explore")
        tap("Open Porto map")
        see("Map of Porto")
        tap("Back to place")
        see("Visiting Porto")
        see("/saved/Porto")
        tap("Saved")
        see("Saved places")
        tap("Explore")
        tap("Replace home")
        see("Visiting Oslo")
        onAllNodesWithText("Back").onLast().performClick()
        see("Visiting Oslo")
    }
}
