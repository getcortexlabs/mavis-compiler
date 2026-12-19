# Accessibility

VoiceOver, on iPhone, iPad and Mac, and TalkBack, on Android, read each view the way they read the platform's own controls. A `Text` is read as written, a `Button` by its text, an `Input` by its placeholder and an `Image` by its `alt`. The attributes on this page cover what a view does not say for itself, such as a row that should be read as one item, an icon that needs a name, a heading, or a message after an action.

::: code-group

```vue [Vue]
<script setup lang="ts">
import { ref } from 'vue'
import { announce } from '@getcortexlabs/mavis-compiler/native'

const unread = ref(3)

function markRead() {
  unread.value = 0
  announce('All read')
}
</script>

<template>
  <Column>
    <Text accessibilityRole="header" class="title">Inbox</Text>
    <Row accessible>
      <Text>Ana</Text>
      <Text>Lunch tomorrow?</Text>
    </Row>
    <Pressable
      :accessibilityLabel="`${unread} unread`"
      accessibilityHint="Marks every message as read"
      @click="markRead"
    >
      <Icon name="check-circle" class="icon" />
    </Pressable>
    <Image src="wave.png" decorative class="art" />
  </Column>
</template>
```

```tsx [React]
import { useState } from 'react'
import { announce } from '@getcortexlabs/mavis-compiler/native'
import { Column, Icon, Image, Pressable, Row, Text } from '@getcortexlabs/mavis-compiler-react/ui'

export default function Inbox() {
  const [unread, setUnread] = useState(3)

  function markRead() {
    setUnread(0)
    announce('All read')
  }

  return (
    <Column>
      <Text accessibilityRole="header" style={{ fontSize: 28 }}>
        Inbox
      </Text>
      <Row accessible>
        <Text>Ana</Text>
        <Text>Lunch tomorrow?</Text>
      </Row>
      <Pressable
        accessibilityLabel={`${unread} unread`}
        accessibilityHint="Marks every message as read"
        onClick={markRead}
      >
        <Icon name="check-circle" style={{ width: 24, height: 24 }} />
      </Pressable>
      <Image src="wave.png" decorative style={{ height: 120 }} />
    </Column>
  )
}
```

```dart [Dart]
class Inbox extends Component {
  int unread = 3;

  void markRead() {
    unread = 0;
    announce('All read');
  }

  @override
  View build() => Column(children: [
    Text('Inbox', accessibilityRole: 'header', style: Style(fontSize: 28)),
    Row(accessible: true, children: [Text('Ana'), Text('Lunch tomorrow?')]),
    Pressable(
      accessibilityLabel: '$unread unread',
      accessibilityHint: 'Marks every message as read',
      onClick: markRead,
      children: [Icon(name: 'check-circle', style: Style(width: 24, height: 24))],
    ),
    Image(src: 'wave.png', decorative: true, style: Style(height: 120)),
  ]);
}
```

:::

## Labels, hints and roles

Every element that takes up room on the screen accepts these four attributes: `Text`, `Button`, `Pressable`, `Icon`, `Image`, the fields, the controls, the layouts and the lists. A label or a hint can be an expression, as in ``:accessibilityLabel="`${count} unread`"``, and is read again when it changes.

| Attribute             | What it does                                                              | iOS and macOS                                       | Android and desktop                                                          |
| --------------------- | ------------------------------------------------------------------------- | --------------------------------------------------- | ---------------------------------------------------------------------------- |
| `accessibilityLabel`  | Read in place of what the element shows                                   | `.accessibilityLabel`                               | `contentDescription`                                                         |
| `accessibilityHint`   | Read after a pause, to say what using the element does                    | `.accessibilityHint`                                | The click label of a `Pressable` or a `Button`, `stateDescription` elsewhere |
| `accessibilityRole`   | `header`, `button`, `link` or `image`                                     | `.accessibilityAddTraits(.isHeader)` and the others | `heading()`, `Role.Button` or `Role.Image`                                   |
| `accessibilityHidden` | The element is not read, nor anything it holds. A boolean that may change | `.accessibilityHidden`                              | `clearAndSetSemantics { }`                                                   |

Compose has no role for a link, so a `link` is read as a button on Android. A `header` lets VoiceOver and TalkBack users jump from one heading to the next with the rotor or the reading controls.

A `Toggle` and a `Slider` take no hint. Android reads whether a toggle is on, or where a slider stands, in the place where it would read a hint, so the compiler refuses the hint. Say what the control does in its label instead. An `Image` takes no `accessibilityLabel`, because its `alt` is its label.

## Reading a group as one

`accessible` on a `Row`, a `Column`, a `Stack`, a `Box` or a `Grid` reads what it holds as one element. A row of a list with a name, a message and a date then takes one stop instead of three. It becomes `.accessibilityElement(children: .combine)` in SwiftUI and `Modifier.semantics(mergeDescendants = true)` in Compose.

A layout that is given a label, a hint or a role is read as one element too: the label is read in place of what the layout holds. A `Pressable` is always one element, read by its label, or by what it holds when it has no label.

## Images and icons

An `Image` is read by its `alt`. An image that only decorates is marked `decorative`, or given an empty `alt=""` as on the web, which tells the compiler it is skipped on purpose. An `Icon` is read by the name of its symbol unless it is given an `accessibilityLabel`. An icon next to a text that already says the same thing takes `accessibilityHidden`.

## Text size

Text grows with the text size the person chose in the system settings. On iPhone and iPad, `font-size: 17` becomes the system font at 17 points, scaled through `@ScaledMetric` as the body text is, so a title stays larger than the text around it at every size. On Android, sizes are in `sp`, which already follow the font scale.

`text-size-adjust: none` keeps the text of an element, and of everything it holds, at the size it is written. Use it for what has no room to grow, such as a badge on a tab or a large number in a fixed frame. React writes it as `textSizeAdjust: 'none'`, and Dart as `Style(textSizeAdjust: 'none')`.

```css
.badge {
  font-size: 12;
  text-size-adjust: none;
}
```

In SwiftUI it becomes `.dynamicTypeSize(.large)`. In Compose the element is drawn with a font scale of 1.

## Room to touch

A `Pressable` and a `Button` take a touch anywhere in a square of at least 44 by 44 points on iPhone and iPad, and 48 by 48 dp on Android, as Apple and Material ask. What is drawn keeps its size: the control stands in the middle of that room, and the room around it takes the tap. An icon of 24 points in a `Pressable` therefore takes up 44 points in its row. The actions of a toolbar have the same room. On a Mac and on a desktop, where the pointer is precise, controls keep the size they are drawn at.

## Announcements

`announce(message)` reads a message out when VoiceOver or TalkBack is on. Use it after an action whose result nothing on the screen says, such as "Saved" or "3 results". It is a function of `@getcortexlabs/mavis-compiler/native`, as the [device APIs](/guide/native-apis) are, and Dart has it in `package:mavis_compiler/mavis_compiler.dart`.

| Platform      | What it does                                             |
| ------------- | -------------------------------------------------------- |
| iOS and macOS | `AccessibilityNotification.Announcement(message).post()` |
| Android       | `announceForAccessibility` on the window                 |
| Desktop       | Nothing: a screen reader reads the window as it is       |

`accessibilityLiveRegion` on a `Text` reads its text out each time it changes, as for a counter or an error under a field. SwiftUI posts an announcement when the text changes, and Compose marks the text as a polite live region.

## Warnings

The build warns about what VoiceOver and TalkBack would read as nothing. The app still builds, and each warning names the line:

- a `Pressable` that holds only icons or images without `alt`, and has no `accessibilityLabel`;
- an `Image` with no `alt` attribute that is not marked `decorative`.

```text
src/Inbox.vue:12:5: warning: This Pressable holds only an icon, which VoiceOver and TalkBack read as nothing: say what it does in an accessibilityLabel [accessibility]
```

## Checking it

A [UI flow](/guide/flows) finds views by what they are read as, so a flow that taps `{ "tap": "3 unread" }` passes only when the label reached the platform. To hear the app, turn on VoiceOver in the Simulator through the Accessibility Inspector of Xcode, and TalkBack in the emulator. The largest text size is under Display & Text Size on iOS and Display size and text on Android.
