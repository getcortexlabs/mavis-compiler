import androidx.compose.ui.test.*
import androidx.compose.ui.test.junit4.createComposeRule
import com.example.routes.util.mvLimitedText
import com.example.routes.model.MvSavedStacks
import com.example.routes.platform.MvRouteIndices
import com.example.routes.platform.routeLink
import com.example.routes.model.RouterStore
import com.example.routes.model.MvRouteDiagnostics
import com.example.routes.platform.routeQuery
import com.example.routes.platform.routeNavigate
import com.example.routes.platform.routeParam
import com.example.routes.platform.routeStack
import com.example.routes.ui.App
import org.junit.Assert.assertEquals
import org.junit.Rule
import org.junit.Test

class RoutesTest {
    @get:Rule val ui = createComposeRule()

    @Test fun inputNeverLeavesHalfAnEmoji() {
        var value = ""
        val edit = mvLimitedText(2) { value = it }
        edit("a😀")
        assertEquals("a", value)
        edit("😀a")
        assertEquals("😀", value)
    }

    @Test fun onlyValidCustomLinksOpenKnownPaths() {
        val patterns = listOf("/saved", "/saved/:id")
        assertEquals("/saved/A%2FB?x=1#y", routeLink("ROUTES://saved/A%2FB?x=1#y", "routes", patterns))
        for (url in listOf("bad://saved", "routes://me@saved", "routes://saved/%FF", "routes://saved/%",
                           "routes://saved/%C0", "routes://saved/a b", "routes://not-a-route"))
            assertEquals("", routeLink(url, "routes", patterns))
    }

    @Test fun savedStacksExpireAndRecheckTheSession() {
        val history = MvSavedStacks(listOf("/", "/saved", "/trip/:id", "/login"), listOf("/login"), listOf("/trip/:id"), 100)
        val saved = history.save(mapOf("a" to listOf("/", "/trip/1", "/login?next=private"), "b" to listOf("/saved")), 100)
        check(!saved.contains("private"))
        assertEquals(mapOf("a" to listOf("/"), "b" to listOf("/saved")), history.load(saved, false, 200))
        assertEquals(listOf("/", "/trip/1"), history.load(saved, true, 200)["a"])
        check(history.load(saved, true, 201).isEmpty())
        check(history.load("invalid", true, 200).isEmpty())
        check(history.load(saved.replace("/saved", "/old"), true, 200)["b"] == null)
        check(history.load(saved.replace("\"/saved\"", "1"), true, 200).isEmpty())
    }

    @Test fun draftIsScopedToFrameAndDepthAndRemovedOnPop() {
        val history = MvSavedStacks(listOf("/", "/saved"), emptyList(), emptyList(), 100)
        val first = MvSavedStacks.key("a", 1, "/saved")
        val second = MvSavedStacks.key("b", 0, "/saved")
        history.write(first, "note", "body", "draft")
        history.writeOffset(first, "position", 124.5)
        history.writeOffset(first, "position", -1.0)
        history.writeOffset(first, "position", Double.NaN)
        history.write(second, "note", "body", "other")
        val saved = history.save(mapOf("a" to listOf("/", "/saved"), "b" to listOf("/saved")), 100)
        history.load(saved, true, 101)
        assertEquals(124.5, history.readOffset(first, "position"))
        assertEquals(null, history.readOffset(first, "note"))
        assertEquals("dra", history.read(first, "note", "body", 3))
        history.save(mapOf("a" to listOf("/"), "b" to listOf("/saved")), 102)
        assertEquals(null, history.readOffset(first, "position"))
        assertEquals(null, history.read(first, "note", "body", 500))
        assertEquals("other", history.read(second, "note", "body", 500))
    }

    @Test fun preparationHonorsCapacityAndTtl() {
        val indices = MvRouteIndices()
        indices.put(listOf("a"), 0, 1, 100, 0)
        indices.put(listOf("b"), 1, 1, 100, 0)
        assertEquals(null, indices.get(listOf("a"), 1))
        assertEquals(1, indices.get(listOf("b"), 99))
        assertEquals(null, indices.get(listOf("b"), 100))
    }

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

    @Test fun redirectCannotRebuildProtectedParents() {
        val target = "/trips/A%2FB+C/plan?note=1+2&x=#top"
        val stack = listOf("/", "/saved")
        val guarded = routeNavigate(stack, target, "replace",
            listOf("/login", "/trips/:id", "/trips/:id/plan"), listOf("", "", "/trips/:id"),
            true, listOf("/login"), listOf("/trips/:id", "/trips/:id/plan"), false, "/login", "next")
        assertEquals(stack, guarded.dropLast(1))
        assertEquals(target, routeQuery(guarded.last(), "next"))
        assertEquals(null, routeQuery("/?v=a&v=b", "v"))
        assertEquals("é a+", routeQuery("/?v=%C3%A9+a%2B#end", "v"))
    }

    @Test fun boundedRecordingKeepsPatternsOnly() {
        val buffer = MvRouteDiagnostics(listOf("/trip/:id"), 1, 2, 1024)
        repeat(3) { buffer.event("main", "/trip/secret?note=private") }
        assertEquals(listOf("/trip/:id"), buffer.events.toList())
        assertEquals(1L, buffer.droppedRecords)
        buffer.capture("manual", listOf(Triple("main", List(200) { "/trip/secret" }, true)))
        assertEquals(2, buffer.records.size)
        assertEquals(3 + buffer.records.sumOf { it.size }, buffer.retainedBytes)
        check(buffer.records.last().decodeToString().contains("oversized"))
        check(buffer.records.none { it.decodeToString().contains("secret") })
    }

    @Test fun eachFrameKeepsItsOwnHistory() = with(ui) {
        System.setProperty("mavis.storage.dir", java.nio.file.Files.createTempDirectory("routes").toString())
        setContent { App() }
        fun see(text: String) { onNodeWithText(text).assertIsDisplayed() }
        fun tap(text: String) { onNodeWithText(text).performClick() }

        see("Explore places")
        tap("My trip")
        see("Sign in to see your trip")
        see("/trips/Rio%20de%20Janeiro/plan?day=1#train")
        onNodeWithText("Your trip to Rio de Janeiro").assertDoesNotExist()
        tap("Cancel")
        see("Explore places")
        tap("My trip")
        tap("Continue as demo guest")
        see("Your trip to Rio de Janeiro")
        tap("Trip notes")
        see("Before you leave")
        tap("Done")
        see("Notes reviewed")
        see("Your trip to Rio de Janeiro")
        runOnIdle { RouterStore.path2 = listOf("/saved", "/trips/Lima/plan", "/notes") }
        tap("Sign out")
        see("Explore places")
        runOnIdle { assertEquals(listOf("/saved"), RouterStore.path2) }
        tap("My trip")
        see("Sign in to see your trip")
        tap("Cancel")
        tap("Visit Kyoto")
        see("Visiting Kyoto")
        see("Fushimi Inari")
        tap("Saved")
        see("Saved places")
        runOnIdle {
            val records = RouterStore.diagnostics.records.map { it.decodeToString() }
            check(records.last().contains("manual"))
            check(records.none { it.contains("Kyoto") || it.contains("train") || it.contains("Janeiro") })
        }
        tap("Visit Lisbon")
        see("Visiting Lisbon")
        see("Belém Tower")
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
        see("No landmark listed")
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
