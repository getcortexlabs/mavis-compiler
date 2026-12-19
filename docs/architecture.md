# Architecture

Mavis Compiler is built for several source frameworks and several targets. A source never knows which
target its code is going to, and a target never knows where the code came from. They meet in an
intermediate representation (IR).

```
source files
  │  frontend: one per source framework
  ▼
IR: components with their models, state, computed values, functions, watchers and view tree, as plain data
  │  backend: one per target
  ▼
target source files
```

With N sources and M targets there are N frontends and M backends to write, not N × M translators.

## Packages

| Package                                    | What it holds                                                                                                | May import                           |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------ | ------------------------------------ |
| `@getcortexlabs/mavis-compiler-ir`         | The IR, spans, diagnostics, the `Frontend` and `Backend` contracts                                           | nothing                              |
| `@getcortexlabs/mavis-compiler-typescript` | Typed TypeScript lowered to IR, for any frontend written in it                                               | `ir`                                 |
| `@getcortexlabs/mavis-compiler-frontend`   | Shared component graph, models and layout resolution                                                         | `ui`, `ir`, `typescript`             |
| `@getcortexlabs/mavis-compiler-dart`       | Dart analyzer, component declarations and typed native views                                                 | `frontend`, `ui`, `ir`, `typescript` |
| `@getcortexlabs/mavis-compiler-react`      | TSX, React hooks and typed JSX primitives                                                                    | `frontend`, `ui`, `ir`, `typescript` |
| `@getcortexlabs/mavis-compiler-vue`        | Vue SFC syntax and type checking                                                                             | `frontend`, `ui`, `ir`, `typescript` |
| `@getcortexlabs/mavis-compiler-ui`         | Portable components, layout and style                                                                        | `ir`                                 |
| `@getcortexlabs/mavis-compiler-compose`    | Kotlin and Gradle hosts                                                                                      | `ir`                                 |
| `@getcortexlabs/mavis-compiler-swiftui`    | Backend: SwiftUI                                                                                             | `ir`                                 |
| `@getcortexlabs/mavis-compiler`            | The pipeline and the command line                                                                            | all of the above                     |
| `@getcortexlabs/create-mavis-compiler`     | The starter run by `pnpm create @getcortexlabs/mavis-compiler`: the questions, and what a project is made of | nothing                              |

`test/layers.test.ts` fails when a package imports one it may not, and when a new package is not
listed there.

## The IR

`packages/ir/src` is the whole contract between frontends and backends.

- **Plain data.** A module is JSON, with a `version` that changes whenever the shape of the IR
  does. A frontend can be written in another language and hand its module over as a file.
- **Nothing implicit.** A value that changes what is shown is written in the IR. A `stack` carries
  its `spacing`, because Mavis Compiler stacks default to zero and a SwiftUI `VStack` has some by
  default.
- **Typed.** Every expression carries its type. JavaScript's one number type is already split into
  `integer` and `double` (see [Numbers](#numbers)), so a backend only spells what it is given.
- **A closed set of views.** `View` is a union. A backend that does not handle a new kind does not
  compile. The same holds for statements and expressions.
- **Conditions and repetitions are views.** A `when` shows one of two lists of views, and an `each`
  shows its children once per element of an array. An `else if` is a `when` alone in an `else`.
- **Components by name.** A module holds components, each under a name of its own. One shows
  another with an `instance` view that names it, gives a value for each of its `props` and a
  handler for the `events` it listens to. A prop with a `default` may be left out. A component
  assigns only a `bound` prop, which the instance gives a place instead of a value, and an `emit`
  statement raises one of its events with the values the event declares.
- **Slots belong to who fills them.** A `slot` view shows what an instance gives for it in `slots`,
  or its `fallback`. A component lists its `slots`. What an instance gives reads the state of the
  component that holds the instance, and is laid out in the room of the `slot` it fills.
- **Four kinds of names.** An expression reads `state`, a `computed` value, a `prop` or a `local`.
  A local is bound by what surrounds the expression: the item and the position of an `each` or of
  a `traverse`, the new and the previous value of a watcher, the parameter of a function or of a
  handler, and a `let` for the statements after it.
- **Variables say whether they change.** A `let` carries `mutable`, so a backend that tells a
  constant from a variable does not have to look for the assignments.
- **Objects are shared.** A model is a name with its fields, and an `object` type names one. A
  module declares the models that every component knows, which is what lets an object be a prop
  or the value of an event, and a component declares its own, one of which hides a model of the
  module that has its name. Two holders of an object hold the same one, as in JavaScript, and two
  objects are compared by identity. An array is a value: each holder has its own.
- **Places.** What is assigned, appended to, taken from or bound to an input is a `Place`: a state,
  a variable, or a `member` of an object, however deep.
- **Array methods are few nodes.** `filter`, `map`, `some`, `every` and `findIndex` are one
  `traverse`: an array, the names of the element and of its position, and the expression worked
  out for each. `reduce` is a `fold`, which also names what the elements before came to and has
  the value it starts from. `includes` and `indexOf` are a `search`, and an array literal with a spread is a
  `concat` of arrays. A position that is not found is -1 in the IR, as in JavaScript. `push` is an
  `append` and `splice` a `remove`, both statements, with JavaScript's rules for a start or a count
  outside the array.
- **JavaScript's own functions are nodes.** `trim` and the two cases are a `rewrite`, `includes`,
  `startsWith` and `endsWith` on a string a `match`, `Number(text)` a `parse`, `toFixed` a `fixed`
  and `Math`'s ways to a whole number a `round`. Each means what the function does in JavaScript,
  at the edges too, so a backend that has a function of the same name still has to check what its
  own does with an empty string, a half or a string that spells no number.
- **Layout is said, not left to the target.** A view has a `style`: along each axis it fills the
  room it is given, or is as large as it is told or as what it holds needs, and then stands at one
  end of that room or in its middle. A stack gives each child its whole extent across its axis for
  room, and what fills along its axis shares what the others leave. No target lays its views out
  that way by itself, and no source framework has those defaults either, so a frontend writes out
  what its framework does without being asked and a backend adds whatever its own layouts leave
  out. Colors, fonts, padding and margin are in the same `style`, in points and sRGB.
- **A screen is a view, and its bar is data.** A `screen` holds what it shows, with the whole
  screen for room, and a `bar`: a title, whether it is large, and items that each have a label, an
  icon, a side and an action, any of them under a condition. A `navigation` is the screens one over another, and shows the one it
  starts with. A screen that is the root of its component is in no navigation of its own, so that
  another screen can come over it in the one that shows it. An icon is a symbol by name or a
  `standard` action, `close` or `add`, which each target draws its own way.
- **Glass is a material, not an effect of one system.** `style.glass` says what a view is drawn
  over: its variant, its tint, its corners and whether it answers to touch. `glassSpacing` on what
  holds such views says how near they come before they join. A backend with no such material draws
  the nearest thing it has.
- **Functions have signatures.** A function declares its parameters and the type of its result. A
  call that uses the result is an `invoke` expression, and one that drops it is a `call` statement.
- **Watchers and effects.** A watcher lists its sources and runs its body when any of them changes.
  An effect is only a body: what makes it run again is what the body reads, and a backend works
  that out.
- **Identity is said.** An `each` carries the `key` that tells its elements apart between updates,
  as an expression over its locals. Without one, they are told apart by position.
- **Located.** Components, state, functions, statements and views carry the span of the source they
  came from.

## Refusals

Mavis Compiler translates a subset. For everything outside it, the build stops at the construct with its
file, line and column. It never writes code that behaves differently from the source.

- A frontend throws a `Refusal` where it meets the construct. `recover` catches it at the nearest
  statement, declaration or attribute, so one build reports every refusal of a component.
- A component with a refusal is left out of the module.
- A backend records what it cannot spell in its `Site` and writes no files when it recorded
  anything.

A diagnostic has a stable `code` (`unsupported-directive`, `unknown-element`), a message and a span.

## A frontend

`packages/vue/src/vue/` reads SFCs, script setup, imports, templates, text interpolation and directives. Component bindings and Vue state are type-checked against the project's Vue types. Its output is a tree of elements, instances, branches and loops. The adapter passes these and the scoped stylesheet to `@getcortexlabs/mavis-compiler-ui`.

`packages/dart/lib/src/` resolves imported Dart libraries and lowers component classes. The Node adapter reads scoped CSS, places the resulting views and applies the shared purity and alias checks.

`packages/ui/src/element.ts` defines that input contract. `elements/` resolves each component's attributes, children and events. `Toolbar` and `Action` are interpreted within a `Screen`. `style/` resolves scoped CSS and layout properties. `vocabulary.ts` types the attributes of every element. The React primitives and the Vue editor typings (`@getcortexlabs/mavis-compiler/vue`) are built from it. The React adapter in `packages/react/src` supplies the same nodes from JSX. Both adapters share graph discovery, model resolution and the UI package. React callbacks capture the values of a render. A functional state updater reads the pending value. The IR records these distinctions so both backends preserve them.

### Layout

What an element declares is not yet how it is laid out. `horizontalAlignment` is `stretch` unless
it is given, and what stretching does depends on the layout around the element: across a
`Stack` it fills, along it there is nothing to fill, and in a `1fr` column it takes the column.
So every definition resolves its children with the `Room` it offers them (`elements/room.ts`), and
`ElementReader.box()` turns what was declared, in that room, into the `style` of the IR: an extent
and a placement for each axis. An element
that is given a size and told to stretch keeps its size and stands in the middle, and an alignment
along a stack is ignored.

A `Grid` with one row or one column is a stack whose `1fr` children fill along it. With no
rows and no columns it is `layers`: its children one over another, each with the whole of it for
room. A grid with both is neither, and is refused until the IR has a view for it.

A `Scroll` offers what it holds its own extent across the way it scrolls and only what that
needs along it, so it has to have an extent of its own there: the definition refuses one that
would require measuring unbounded content along its scroll axis.

A `Navigation` root or destination accepts an inline `Screen` or a component whose root resolves to `Screen`. Each bound path contains strings, numbers or instances of one route model. The element resolver binds the current entry and requires every conditional branch to provide one screen. A second placement pass checks imported screen roots. Props and events use the ordinary frontend type checks.

The root of a component has the room of whatever shows it. `packages/frontend/src/index.ts` therefore gives the tags
their meaning in a second pass, each component after the ones that show it: a draft holds what the
script declares and what the template says, and it is finished once the room is known. A component
that nothing shows has the screen. One that is shown in rooms that differ would need a view for
each, and is refused.

What a component is given for a slot waits until the room of that slot is known, and a component
that it shows waits with it. A slot shown in rooms that differ is refused as a component is. So is
a slot whose room depends on more than the layout around it: one at the root of its component, or
in a view that holds a single view or rows of its own. A backend that decides how a layout hugs
from its children asks the same question of every filling of a slot among them (`viewAnswers` in
`packages/ir/src/slots.ts`), and refuses when the answers differ.

### Several components

`packages/frontend/src/index.ts` starts from the files it is given and reads every component they import, from one to
the next. Each file is read first without types (`src/vue/source.ts`): its blocks, the structure of
its template, and an outline of its script (`src/vue/outline.ts`) with the names it declares, the
`.vue` files it imports and where the types given to `defineProps` and `defineEmits` are written.
That is enough to write its TypeScript module, so one program holds the modules of all the
components, and one import resolves to another.

TypeScript reads the other files that the components import on its own. Those of the app that are
not components are where the shared models come from: every interface in them is declared before
any component is lowered, and a component's own models fall back on them. A module keeps the ones
that some component holds, itself or in a field of another, and only those can be refused, so a
file of types may hold what Mavis Compiler does not support as long as no component uses it.

A component is lowered after the ones it shows, against the props and events they were lowered to.
One that was refused stands in the program as a module that takes anything, and whatever shows it
is left out of the result without a refusal of its own. Components that import each other in a
circle are refused, and so are two with one name, since the name is how the IR and a target know a
component.

### How a component is typed

The template is read twice. `src/vue/template-tree.ts` reads its structure first, with no types:
which elements there are, which `v-if`, `v-else-if` and `v-else` form one chain, what each `v-for`
names. What is wrong or unsupported in the structure is reported there.

The TypeScript checker has to see template expressions too. `src/vue/virtual.ts` writes one
TypeScript module per component: the script as written, then each template expression inside a
function where the script's names are unwrapped as a template unwraps them. A `v-for` is a loop in
that function, so the checker gives its item and its position their types, and what is inside the
`v-for` sees them. Every piece copied from the `.vue` file is recorded, so a node of the virtual
module maps back to its line in the file. Type errors are reported as refusals.

The module's default export has the types of the component's props and events, copied from what
`defineProps` and `defineEmits` were given. Where a template shows a component, each value it gives
is the argument of a function that expects the prop's type, and each handler the argument of one
that expects a function of the event's values, so the checker reports a wrong one where it is
written. A `v-model` given to a component assigns a value of the model's type to its place. A name that the component does not declare is typed `any` there and refused afterwards,
by name.

`@getcortexlabs/mavis-compiler-typescript` lowers the nodes. It does not know Vue: the frontend gives it `Bindings`,
which say which nodes read state, a computed value or a prop (`count.value` and `props.title` in
the script, `count` and `title` in the template), which name a function, and which calls raise an
event. Locals are declared by whoever lowers the construct that binds
them, and are found again by their TypeScript symbol, so a name that hides another is never
confused with it.

A condition has to be a boolean. JavaScript asks any value whether it is truthy, and the answer for
a number, a string or an array is a rule of its own each time, so `lowerCondition` refuses and
leaves the comparison to be written.

### Objects

An interface, a `type` written as an object, and the object given to a `ref` with no type each
declare a model. `Models` (`packages/typescript/src/lower/models.ts`) finds the model of a
TypeScript type again wherever it shows up. That is not always the declared type: Vue unwraps the
refs inside a `ref`, so the item of a `ref<Todo[]>` is an anonymous type with the fields of `Todo`.
A type is a model when all its properties were declared at that model's declaration and the two are
assignable both ways.

TypeScript is structural and the IR is not. `conform` checks every value against the type of the
place it goes to, and refuses an object of one model where another is expected, even when
TypeScript takes it.

`sharedArrays` covers the other side of sharing. Two holders of a JavaScript array see each other's
changes, and an IR array belongs to its holder. The two only differ once an array is changed in
place. An array goes from one component to another as a prop or with an event, so once any
component of the module appends to an array or takes elements out of one, storing an array that
something else already holds is refused in all of them. A new array is one that was just written: a literal,
a `concat`, what `filter` or `map` gives, what a function makes and gives back. A variable that
made its array hands it on when the store is the last time the variable is read.

`changingReads` keeps reads apart from changes. A computed value, a watcher's source, what a view
shows and the function given to an array method may run any number of times in a backend, and in an
order it does not choose, so none of them can call a function that changes state.

The package uses the TypeScript 6 compiler API. TypeScript 7 does not offer `createProgram` and the
checker to JavaScript, so the version is pinned until its own API is stable.

### Numbers

`narrowIntegers` runs on the IR once every component is lowered. A number starts as a `double`.
What holds a number becomes an `integer` when every value it is given is one. The holders are a
state, a computed value, a prop, a value of an event, a field of a model, a parameter of a
function, the result of a function and a variable that is assigned again: a field is given a value
by every object written and every assignment to it, a parameter by every call, a prop by its
default and every component that shows its own, and a value of an event by every `emit`. A bound
prop and the place it is given hold the same values. A field of a model of the
module is given its values by all the components. That is why a module is narrowed as a whole. A
variable that is never assigned again is no holder, it has the type of its first value. An array is narrowed by its elements, and the item of an `each`
or of a `traverse` follows its array. What a `fold` comes to is an integer when it starts from one
and every step gives one, taking the steps before for integers. A length, a position and the item
of a counted `each` are integers from the start.

One holder depends on another, as when a state is assigned a computed value, so the pass starts
from the guess that every number is an integer, rewrites the component, drops the holders that the
rewrite refuted and starts again until none is. Where an integer meets a double, the pass inserts a
conversion, also inside a comparison.

## A backend

`@getcortexlabs/mavis-compiler-compose` reads the same IR. `src/kotlin.ts` emits expressions and statements. `src/view.ts` maps layout and controls. `src/index.ts` emits composables with their state holders, observable models and effects. `src/layout.ts` names the package of each file: the app's own package for its entry, and `ui`, `model`, `designsystem`, `data` and `util` below it. `src/project.ts` adds the Android or desktop host and Gradle Wrapper. Foundation controls live in the Kotlin templates shipped with the backend. Shared watcher analysis lives in `packages/ir/src/trace.ts`.

`@getcortexlabs/mavis-compiler-swiftui` walks the IR and writes Swift, one file per component under `Views/` and one per shared model under `Models/`. `src/emit/` has one
module per IR family (component, model, view, statement, expression, place, watcher, effect);
`src/swift.ts` holds what is about Swift itself: names, keywords, literals, escaping.

`emit` takes the module and what it is asked for with it. A `Platform` is where the views are to
run, `mobile` or `desktop`, in words that are not Swift's: each backend says what they are for its
target, and for SwiftUI they are iOS and macOS. The views of the two differ where a bar and its
controls do, and `src/emit/view.ts` holds every one of those differences.

An `App` is what the app is called, the component it opens on and its identifier. The files are
then a project of the target instead of its views alone. For SwiftUI on mobile that is
`<Name>.swiftpm`, a Swift package with an app for a product, which Xcode opens with no project
file, and on desktop a package with an executable, which `swift run` runs. `src/emit/app.ts`
writes the manifest and the `App` that shows the first component in `Sources/App/`, and the
`Views/`, `Models/`, `Support/` and `Resources/` folders go under `Sources/` as they are written
without an app. The compiler picks the component of the first file
it is given, and `describeApp` checks the name and the identifier that the command line was given.

A computed value is a computed property, a `when` is an `if` in the view builder, an `each` is a
`ForEach` and a watcher is an `onChange` on the root view. A computed value that goes through an
array or calls a function keeps its last value in a `MvComputed` box (`src/emit/computed.ts`) and
works it out again only when a state, prop or computed value it reads, or a field of an object it
read, changes. Where the IR is more general than
SwiftUI, the backend refuses: a `key` that is not the item, one of its fields or its position has
no key path to become.

A prop is a `let` of the view, a `var` with its default when it has one, and an `@Binding var`
when it is bound, and an event a closure with a default that does nothing, so the initializer
Swift writes for the struct takes the props, `$place` for a bound one, and whichever defaulted
props and handlers are given. An
`instance` calls it, with a handler as a closure: `change` is `onChange`. An effect that raises an
event is refused, since it runs for a superset of what it reads and would raise the event more
often than the source does.

A slot is a type parameter of the view, held as `content` for the default slot and by its name
otherwise, and an optional when it has a fallback. The view then writes its own initializer, with a
`@ViewBuilder` closure for each slot, and an extension where the slots that some instance leaves
out are `EmptyView`. In Compose, a slot is a composable lambda after the modifier, the default one
last, and it takes the scope of the layout around the slot only when what it is given needs it.

A model is an `@Observable final class`, nested in the view that declares it or in a file of its
own when the module does: a class because the IR's objects are shared, observable because a view
that read a field has to be drawn again when the field changes.
A place becomes a binding: `$name.field` from a state, `Bindable(object).field` from a local.

A `traverse` is a method of the array with a closure, over `enumerated()` when the position is
asked for. Swift does not take a trailing closure before the brace of an `if`, so the `Site` an
expression is written at says whether a brace follows, and the closure is then an argument. A
`remove` calls `remove(from:count:)`, which Swift does not have: a file that needs it ends with a
private extension of `Array` that counts as `splice` does, where Swift's own methods would stop the
app on a position outside the array.

That is one of the helpers in `src/emit/support.ts`. Each is what JavaScript has and Swift does not
have, or has with another answer at the edges: a number as text, `toFixed`, `Number()`,
`Math.round`, `trim`, `includes`. An expression that is written with one says so on the `Site`, and
the file ends with the helpers it asked for, private to it, so that the views of an app can each
bring their own. A helper is only worth having where Swift's own function differs. The runtime types an app
shares, such as `MvComputed`, `MvPicture` and `MvAnchoredList`, are templates in
`packages/swiftui/templates/`, each written once to `Support/` when a view uses it.
`test/support.test.ts` compiles them and compares each with what Node gives over a table of values.

A `screen` is written as what it holds followed by the modifiers that give its title and its
items to its navigation stack. A bound path becomes `NavigationStack(path:)` and a typed
`navigationDestination(for:)`. A model route uses a file-private `Hashable` wrapper with reference identity so edits to its fields preserve its place. Compose retains the entries below the active screen. Back removes the last entry through the same path binding. Liquid Glass is two more helpers, `glass()` and `GlassGroup`,
which choose with `#available` between the system's glass and a material on a system before it.

`src/emit/style.ts` writes the modifiers of a view from its `style`, from its text out to its
margin: font and color, padding, its own frame, background and corners, opacity, margin, and then a
frame as large as its room where it is told to stand in it. A button takes the ones up to its
edges on its label, so that all of it is pressed. Three things are left to SwiftUI because it does
them already: a stack puts in its middle what is smaller than it, a text field is as wide as it is
let be, and what has no background looks the same in the middle of a row as stretched to its
height. A frame with no end makes a stack take all it is offered, so a stack that is only as large
as what it holds, with children that fill across it, is given `fixedSize` on that axis: they then
fill what the largest of them needs. So are layers, on both axes, unless they hold one view: it is
then written with nothing to fill, since the layers are as large as it is.

SwiftUI has to be told what an `onChange` depends on, and an effect does not say. `packages/ir/src/trace.ts`
follows the body of an effect, through the functions it calls, and collects every state and field
it could read and every one it could change. A variable that names an object which state holds is
followed back to it, and the element of a `traverse` or a `fold` stands for every element of its array, so a
field read on it is watched across the array. The reads become the value the `onChange` watches,
with `initial: true`. That is a superset of what one run reads, so the effect runs at least as
often as it would in Vue, which is only safe when running it again changes nothing: an effect whose
changes reach what it reads is refused, and so is one whose reads cannot be told ahead. Two names
for objects of one model may be names for one object, so a field that is changed through one counts
as read through the other.

## Tests

- `fixtures/<name>/` is one app at every stage: `vue/` holds the source, `ir.json` the
  module, `swiftui/` the output. The frontend is tested from source to `ir.json`, the backend from
  `ir.json` to Swift, and the compiler from source to Swift. The Compose backend consumes every fixture IR. The compiler tests compare all four Expenses projects with their checked-in output. A second frontend adds its own source
  folder next to the first, and a second backend its own output folder.
- `packages/*/test/refusals/` holds a source file per family of refusals, each with the report it
  must produce. The components those files import are in `parts/`.
- On a Mac with Xcode, the Swift of every fixture is type-checked with `swiftc`, as it is written
  for iOS and as it is written for macOS.
- `examples/<name>/` is a whole app: `src/` holds the source, and `ios/`, `macos/`, `android/` and `desktop/` the apps that
  `--app` writes from it for each platform. The compiler builds them again and compares,
  type-checks the sources of each together, and type-checks each manifest against the modules
  Xcode reads a package with.

`npx vitest run -u` rewrites the expected files after an intended change. A new fixture takes two
runs: the first writes `ir.json`, the second the output that is read from it.

## Adding things

**A statement, an expression or a view.** Add it to `packages/ir/src` and change `IR_VERSION`. The
compiler then points at every place that has to handle it: `narrowIntegers` and each backend.

**A style property.** Add it to `packages/ui/src/style/declared.ts` with how its
value is read, to `Style` in `packages/ir/src/style.ts`, and to `ElementReader.box()`. The backend
writes it in `packages/swiftui/src/emit/style.ts`.

**An element.** Add a definition under `packages/ui/src/elements/`, register it in
`index.ts`, type its attributes in `packages/ui/src/vocabulary.ts`, and extend a fixture. It
reads its own style with `box()` and resolves its children with the room it offers them. If no
IR view fits, add one to `packages/ir/src/view.ts` first; the compiler then points at each
backend that has to handle it.

**A source framework.** Add a package that exports a `Frontend`. Use `@getcortexlabs/mavis-compiler-typescript` if the
source is TypeScript. List the package in `test/layers.test.ts`.

**A target.** Add a package that exports a `Backend` and imports only `@getcortexlabs/mavis-compiler-ir`.
