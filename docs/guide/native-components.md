---
title: 'Native components'
description: 'The Mavis Compiler elements available to Vue, React and Dart, with their SwiftUI and Compose implementations.'
---

# Native components

Use these elements in a Vue template, import them from `@rafaelaugusto/mavis-compiler-react/ui` in TSX, or construct them from `package:mavis_compiler/mavis_compiler.dart` in Dart. The SwiftUI column applies to iOS and macOS. The Compose column applies to Android and JVM desktop.

## Screens and navigation

| Element      | Use it to                                                                                                                 | SwiftUI                                                         | Compose                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `Tabs`       | Switch top-level destinations using an optional string selection.                                                         | `TabView`                                                       | Material navigation bar on Android or tab row on desktop                         |
| `Tab`        | Name a destination and give it an independent navigation stack.                                                           | Tagged tab item                                                 | Keyed content and tab selector                                                   |
| `Search`     | Edit a screen's search query.                                                                                             | `searchable`                                                    | Material search input                                                            |
| `Navigation` | Open screens from a path of IDs or route models. Back pops the last entry.                                                | `NavigationStack` with `navigationDestination` for a bound path | A stack that retains previous entries and handles Android Back or desktop Escape |
| `Screen`     | Give a screen one content element and an optional toolbar. An imported screen component can be the root or a destination. | Content with title, background and toolbar modifiers            | Full-size `Column` with a content `Box`                                          |
| `Toolbar`    | Set the screen title and place actions at the start or end.                                                               | Navigation title and toolbar items                              | A `Row` of actions and title text, with a separate line for a large title        |
| `Action`     | Put a named action, text or icon in a toolbar and handle its click.                                                       | `ToolbarItem` containing a `Button`                             | Clickable text or icon with button semantics                                     |
| `Alert`      | Ask for confirmation and handle the confirmed action.                                                                     | `alert(isPresented:)`                                           | Material `AlertDialog`                                                           |
| `Sheet`      | Present an app-defined screen with its own controls.                                                                      | `sheet(isPresented:)`                                           | Android `ModalBottomSheet` or a desktop `Dialog`                                 |

[Tabbed navigation](/guide/tabs) · [Search](/guide/search) · [Declare your own screens in Vue, React and Dart](/guide/screens#choosing-between-screen-components)

## Layout

| Element    | Use it to                                                                                          | SwiftUI                                                | Compose                                           |
| ---------- | -------------------------------------------------------------------------------------------------- | ------------------------------------------------------ | ------------------------------------------------- |
| `Column`   | Arrange children vertically.                                                                       | `VStack`                                               | `Column`                                          |
| `Row`      | Arrange children horizontally.                                                                     | `HStack`                                               | `Row`                                             |
| `Stack`    | Choose a vertical or horizontal layout with `axis`.                                                | `VStack` or `HStack`                                   | `Column` or `Row`                                 |
| `Box`      | Overlay children in the same space.                                                                | `ZStack`                                               | `Box`                                             |
| `Grid`     | Lay out a single row of columns or a single column of rows. With no tracks, children overlap.      | `HStack`, `VStack` or `ZStack` according to the tracks | `Row`, `Column` or `Box` according to the tracks  |
| `Scroll`   | Scroll one content element along an axis. Put multiple children inside a layout.                   | `ScrollView`                                           | `Box` with `verticalScroll` or `horizontalScroll` |
| `List`     | Scroll keyed rows, preserve the reading position and jump to an anchor. Dart spells it `ListView`. | `List` or anchored `ScrollView` with `LazyVStack`      | `LazyColumn` with keyed items                     |
| `ListItem` | The row of a `List` that is swiped to delete and held for a menu.                                  | `.swipeActions` and `.contextMenu`                     | `SwipeToDismissBox` and a `DropdownMenu`          |

[List position and anchors](/guide/list-position) · [Swipe, hold, reorder and load more](/guide/list-actions) · [Pressable content and feedback](/guide/pressable) · [Layout sizes, alignment and grid tracks](/guide/layout-and-style)

## Text and controls

| Element      | Use it to                                                                                | SwiftUI                                       | Compose                                                  |
| ------------ | ---------------------------------------------------------------------------------------- | --------------------------------------------- | -------------------------------------------------------- |
| `Text`       | Display literal text or a value from state.                                              | `Text(verbatim:)`                             | `BasicText`                                              |
| `Pressable`  | Make a composed row or other content one accessible action with press feedback.          | `Button` with a custom label and button style | Clickable layout with a button role and touch indication |
| `Button`     | Run a click handler from a text label.                                                   | `Button`                                      | Clickable `Box` with a label and button semantics        |
| `Input`      | Edit a single line, mask a password, choose a keyboard, submit and show an inline error. | TextField or SecureField                      | BasicTextField or Material OutlinedTextField             |
| `TextArea`   | Edit multiline text with focus control and optional line limits.                         | `TextEditor` or vertical `TextField`          | Multiline `BasicTextField`                               |
| `DatePicker` | Select a calendar day.                                                                   | Graphical `DatePicker`                        | Material date picker dialog                              |
| `Image`      | Load a bundled bitmap, a per-item asset choice or a URI.                                 | ImageIO and SwiftUI `Image`                   | Decoded bitmap and Compose `Image`                       |
| `Toggle`     | Bind a switch to a Boolean.                                                              | `Toggle`                                      | A toggleable control with switch semantics               |
| `Transition` | Animate the views of a condition as they come and go, as they fade, slide or grow.       | `.transition` with `.animation(_:value:)`     | `AnimatedVisibility`, or `AnimatedContent` with an else  |
| `Icon`       | Draw a symbol such as `add`, `edit` or `bookmark`.                                       | `Image(systemName:)` using SF Symbols         | Semantic vector drawn on a `Canvas`                      |
| `Picker`     | Select one string from a labeled set of choices.                                         | `Picker`                                      | A single-choice dialog with radio buttons                |
| `TimePicker` | Select a time of day, as `09:30`.                                                        | `DatePicker` with hours and minutes           | Material time picker dialog                              |
| `Slider`     | Drag a number between a minimum and a maximum.                                           | `Slider`                                      | Material `Slider`                                        |
| `Menu`       | Open a menu of named actions from a button.                                              | `Menu`                                        | `DropdownMenu`                                           |
| `WebView`    | Show a web page.                                                                         | `WKWebView`                                   | Android `WebView`; the browser on a desktop              |
| `Video`      | Play a video with the controls of the platform.                                          | AVKit `VideoPlayer`                           | Media3 player; the browser on a desktop                  |
| `Map`        | Show a place on a map, with a pin. Dart spells it `GeoMap`.                              | MapKit `Map`                                  | Google Maps; the browser on a desktop                    |

[Store component state across launches](/guide/storage) · [Build a persistent reading list with these controls](/guide/reading-list)

[Text fields and disabled buttons or actions](/guide/inputs) · [DatePicker](/guide/dates) · [Sliders, menus, web, video and maps](/guide/controls) · [Images](/guide/images) · [Available icon names](/guide/screens)

## Network and forms

| Element    | Use it to                                                                                  | SwiftUI                    | Compose                             |
| ---------- | ------------------------------------------------------------------------------------------ | -------------------------- | ----------------------------------- |
| `Request`  | Load or write typed JSON, retry and pull to refresh from a screen.                         | URLSession and refreshable | OkHttp and Material pull to refresh |
| `Socket`   | Keep a [WebSocket](/guide/sockets) open while a screen shows, with its messages as events. | URLSessionWebSocketTask    | OkHttp WebSocket                    |
| `Progress` | Show indeterminate progress with an optional label.                                        | ProgressView               | CircularProgressIndicator           |
| `Form`     | Group editable controls in a scrolling form.                                               | Form                       | Scrollable column                   |
| `Section`  | Give related form fields a heading.                                                        | Section                    | Column with heading semantics       |

[HTTP, request lifecycle and errors](/guide/http) · [Form controls and validation](/guide/forms)

## Glass surfaces

| Element      | Use it to                                               | SwiftUI                                                                     | Compose                                                   |
| ------------ | ------------------------------------------------------- | --------------------------------------------------------------------------- | --------------------------------------------------------- |
| `Glass`      | Put content inside a shaped, optionally tinted surface. | Liquid Glass on iOS/macOS 26+, material on earlier systems                  | Clipped translucent background                            |
| `GlassGroup` | Lay out neighbouring glass surfaces together.           | `GlassEffectContainer` on iOS/macOS 26+, ordinary layout on earlier systems | The group layout renders each glass surface independently |

[Glass options and platform behaviour](/guide/glass)

## A counter in each language

All three versions use `Column`, `Text` and `Button`. Clicking **Increment** updates the count displayed above the button.

::: code-group

<<< ../../fixtures/counter/vue/Counter.vue [Vue]

<<< ../../fixtures/counter/react/Counter.tsx [React]

<<< ../../fixtures/counter/dart/counter.dart [Dart]

:::
