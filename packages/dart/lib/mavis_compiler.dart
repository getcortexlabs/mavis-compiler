/// Native view declarations read by the Mavis Compiler compiler.
library;

export 'dart:async' show Timer;

abstract class View {
  const View({
    String? className,
    int? row,
    int? col,
    int? rowSpan,
    int? colSpan,
    Style? style,
    Object? key,
    String? accessibilityLabel,
    String? accessibilityHint,
    String? accessibilityRole,
    bool? accessibilityHidden,
  });
}

abstract class Component extends View {
  const Component({
    super.key,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
  });
  View build();
  void observe() {}
}

class Stylesheet {
  final String path;
  const Stylesheet(this.path);
}

class Style {
  const Style({
    String? maxWidth,
    Object? width,
    Object? height,
    Object? margin,
    Object? marginTop,
    Object? marginRight,
    Object? marginBottom,
    Object? marginLeft,
    Object? padding,
    Object? paddingTop,
    Object? paddingRight,
    Object? paddingBottom,
    Object? paddingLeft,
    Object? fontSize,
    Object? fontWeight,
    Object? borderRadius,
    Object? opacity,
    String? horizontalAlignment,
    String? verticalAlignment,
    String? backgroundColor,
    String? color,
    String? tintColor,
    String? textAlignment,
    bool? textWrap,
    String? textSizeAdjust,
  });
}

class Navigation<T> extends View {
  const Navigation({
    List<T>? path,
    void Function(List<T>)? onChange,
    List<View>? children,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    super.style,
    super.key,
  });
}

class Screen extends View {
  const Screen({
    List<View>? children,
    bool? toolbarHidden,
    bool? backButtonHidden,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    super.style,
    super.key,
  });
}

class Toolbar extends View {
  const Toolbar({
    List<View>? children,
    String? title,
    bool? largeTitle,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    super.style,
    super.key,
  });
}

class Action extends View {
  const Action({
    String? text,
    String? action,
    String? icon,
    String? placement,
    bool? disabled,
    void Function()? onClick,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    super.style,
    super.key,
  });
}

/// A lazy list. The Dart name keeps the core List<T> collection available.
class ListView extends View {
  const ListView({
    String? initialAnchor,
    bool? followEnd,
    Object? scrollTo,
    String? scrollAlign,
    num? scrollTrigger,
    bool? reorder,
    void Function()? onEndReached,
    required List<View> children,
    super.className,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.row,
    super.col,
    super.key,
  });
}

/// The row of a [ListView]: swiped away to delete it, and held for its actions.
class ListItem extends View {
  const ListItem({
    List<String>? actions,
    void Function(String name)? onAction,
    void Function()? onDelete,
    required View child,
    super.key,
  });
}

class Picker extends View {
  const Picker({
    required String label,
    required List<String> options,
    required String value,
    required void Function(String) onChange,
    super.className,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.row,
    super.col,
    super.key,
  });
}

class Alert extends View {
  const Alert({
    required bool open,
    required void Function(bool) onChange,
    required String title,
    String? message,
    String? confirmText,
    String? cancelText,
    void Function()? onConfirm,
  });
}

class Sheet extends View {
  const Sheet({
    required bool open,
    required void Function(bool) onChange,
    required List<View> children,
  });
}

/// Animates the views of the condition it holds as they come and go: [name]
/// is fade, slide or scale.
class Transition extends View {
  const Transition({String? name, required List<View> children});
}

class Column extends View {
  const Column({
    num? spacing,
    List<View>? children,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    bool? accessible,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

class Row extends View {
  const Row({
    num? spacing,
    List<View>? children,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    bool? accessible,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

class Stack extends View {
  const Stack({
    num? spacing,
    List<View>? children,
    String? axis,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    bool? accessible,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

class Box extends View {
  const Box({
    List<View>? children,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    bool? accessible,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

class Grid extends View {
  const Grid({
    List<View>? children,
    String? columns,
    String? rows,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    bool? accessible,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

class Scroll extends View {
  const Scroll({
    List<View>? children,
    String? axis,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

class Glass extends View {
  const Glass({
    List<View>? children,
    String? columns,
    String? rows,
    num? radius,
    String? variant,
    bool? interactive,
    String? fallback,
    String? tint,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

class GlassGroup extends View {
  const GlassGroup({
    List<View>? children,
    String? columns,
    String? rows,
    num? spacing,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

class Text extends View {
  const Text(
    String text, {
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    bool? accessibilityLiveRegion,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

class Pressable extends View {
  const Pressable({
    required List<View> children,
    bool? disabled,
    void Function()? onClick,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

class Button extends View {
  const Button(
    String text, {
    bool? disabled,
    void Function()? onClick,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

class TextArea extends View {
  const TextArea({
    bool? focused,
    void Function()? onFocus,
    void Function()? onBlur,
    int? minLines,
    int? maxLines,
    required String value,
    required void Function(String) onChange,
    String? placeholder,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

class Tabs extends View {
  const Tabs({
    String? value,
    void Function(String)? onChange,
    required List<View> children,
  });
}

class Tab extends View {
  const Tab({
    required String id,
    required String title,
    String? icon,
    required List<View> children,
  });
}

class Search extends View {
  const Search({
    required String value,
    required void Function(String) onChange,
    String? placeholder,
  });
}

class DatePicker extends View {
  const DatePicker({
    required String value,
    required void Function(String) onChange,
    required String label,
    super.key,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.row,
    super.col,
    super.className,
  });
}

/// A time of day kept as `09:30`.
class TimePicker extends View {
  const TimePicker({
    required String value,
    required void Function(String) onChange,
    required String label,
    super.key,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.row,
    super.col,
    super.className,
  });
}

/// A number dragged between [min] and [max], by [step] when one is given.
class Slider<T extends num> extends View {
  const Slider({
    required T value,
    required void Function(T) onChange,
    num? min,
    num? max,
    num? step,
    super.key,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.row,
    super.col,
    super.className,
  });
}

/// A button that opens a menu of [actions], and gives [onAction] the one chosen.
class Menu extends View {
  const Menu({
    required String label,
    required List<String> actions,
    required void Function(String name) onAction,
    super.key,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.row,
    super.col,
    super.className,
  });
}

/// A web page, loaded again when [src] changes.
class WebView extends View {
  const WebView({
    required String src,
    super.key,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.row,
    super.col,
    super.className,
  });
}

/// A video, with the controls of the platform to play it.
class Video extends View {
  const Video({
    required String src,
    super.key,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.row,
    super.col,
    super.className,
  });
}

/// A map around a place, with a pin on it when it has a [title].
class GeoMap extends View {
  const GeoMap({
    required num latitude,
    required num longitude,
    num? zoom,
    String? title,
    super.key,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.row,
    super.col,
    super.className,
  });
}

class Image extends View {
  const Image({
    required String src,
    List<String>? assets,
    String? alt,
    String? fit,
    super.key,
    bool? decorative,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.row,
    super.col,
    super.className,
  });
}

/// A request whose JSON answer is [T], awaited in an async method: a model, a
/// list or a scalar. It fails where it is awaited when the network fails or
/// the server answers with an error, and with [offline] a GET answers with the
/// last answer it kept instead.
external Future<T> fetchJson<T>(
  String url, {
  String? method,
  String? query,
  Object? body,
  Map<String, String>? headers,
  bool offline = false,
});

/// Start a typed HTTP exchange when this method or event runs.
void request<T>(
  String url, {
  String method = 'GET',
  String? query,
  Object? body,
  void Function(T)? onData,
  void Function()? onStart,
  void Function()? onSuccess,
  void Function(String)? onError,
  void Function(String, String)? onFieldError,
}) => throw UnsupportedError(
  'request() runs in the generated native application',
);

class Request<T> extends View {
  const Request({
    required String url,
    String? query,
    String? method,
    num? trigger,
    Object? body,
    T? value,
    void Function(T)? onChange,
    bool? refreshable,
    void Function()? onStart,
    void Function()? onSuccess,
    void Function(String message)? onError,
    void Function(String field, String message)? onFieldError,
  });
}

/// A WebSocket that a screen keeps open while it shows, and opens again after
/// it closes. It sends [send] each time [trigger] changes.
class Socket extends View {
  const Socket({
    required String url,
    String? send,
    num? trigger,
    void Function()? onOpen,
    void Function(String text)? onMessage,
    void Function()? onClose,
    void Function(String message)? onError,
  });
}

class Form extends View {
  const Form({
    required List<View> children,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

class Section extends View {
  const Section({
    required String title,
    required List<View> children,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

class Progress extends View {
  const Progress({
    String? label,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

class Input extends View {
  const Input({
    bool? focused,
    void Function()? onFocus,
    void Function()? onBlur,
    required String value,
    required void Function(String) onChange,
    String? placeholder,
    bool? secure,
    String? keyboard,
    String? submitLabel,
    void Function()? onSubmit,
    String? error,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

class Toggle extends View {
  const Toggle({
    required bool checked,
    required void Function(bool) onChange,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

class Icon extends View {
  const Icon({
    required String name,
    super.className,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
    super.style,
    super.accessibilityLabel,
    super.accessibilityHint,
    super.accessibilityRole,
    super.accessibilityHidden,
    super.key,
  });
}

/// A date as the locale of the person, or [locale], writes it: [dateStyle]
/// and [timeStyle] are full, long, medium or short.
external String formatDate(
  DateTime date, {
  String? locale,
  String? dateStyle,
  String? timeStyle,
});

/// Portable operations with the same meaning across Mavis Compiler frontends.
external T stored<T>(String key, T initial);
external List<int> range(int count);
external double parseNumber(String text);
external String fixed(num value, int digits);
external String numberText(num value);

/// The text of [key] in the language of the person, from the translations
/// that mavis.json names: `{name}` writes a value, and `count` chooses between
/// the forms of a plural.
external String t(String key, [Map<String, Object> values]);
external double roundNumber(num value);
external double floorNumber(num value);
external double ceilNumber(num value);
external double truncNumber(num value);
external void removeItems<T>(List<T> items, int start, int count);
external void watch<T>(
  T Function() read,
  void Function(T value, T previous) changed, {
  bool immediate = false,
});
external void watchAll(
  List<Object Function()> reads,
  void Function() changed, {
  bool immediate = false,
});
external void watchEffect(void Function() effect);

/// What the app does with a link that opens it, a URL of its own scheme or of one of its domains,
/// as `mavis.json` names them. It is registered in `observe` of the component the app opens on.
external void onLink(void Function(String url) open);

/// What the app does when the system wakes it in the background, every [minutes] at the
/// earliest: a background refresh on iOS, and periodic work of WorkManager on Android, every
/// 15 minutes at the most often. It is registered in `observe` of the component the app opens on,
/// with an async method that reads no state of the component.
external void onBackgroundRefresh(int minutes, Future<void> Function() run);

external List<R> mapIndexed<T, R>(
  List<T> list,
  R Function(T item, int index) transform,
);
external void watchPair<A, B>(
  A Function() first,
  B Function() second,
  void Function(A first, B second) changed, {
  bool immediate = false,
});

/// A view written in Swift and Kotlin beside the file that declares it, by its final fields.
abstract class NativeView extends View {
  const NativeView({
    super.key,
    super.row,
    super.col,
    super.rowSpan,
    super.colSpan,
  });
}

/// What a native may ask the person for, each with the reason that is shown when it asks.
class Permissions {
  final String? camera;
  final String? microphone;
  final String? location;
  final String? photos;
  final String? contacts;
  final String? calendar;
  final String? bluetooth;
  final String? motion;
  final String? biometrics;
  final String? speech;
  const Permissions({
    this.camera,
    this.microphone,
    this.location,
    this.photos,
    this.contacts,
    this.calendar,
    this.bluetooth,
    this.motion,
    this.biometrics,
    this.speech,
  });
}

/// A Swift package, taken from a version up to the next major one.
class SwiftPackage {
  final String url;
  final String from;
  final List<String> products;
  const SwiftPackage({
    required this.url,
    required this.from,
    required this.products,
  });
}

/// What the natives of a file need from the project an app is generated into.
class Requirements {
  final Permissions? permissions;
  final List<SwiftPackage> swiftPackages;
  final List<String> kotlinDependencies;
  final List<String> kotlinRepositories;
  final List<String> androidDependencies;
  final List<String> androidPermissions;
  final Map<String, String> androidMetadata;
  final List<String> desktopDependencies;
  const Requirements({
    this.permissions,
    this.swiftPackages = const [],
    this.kotlinDependencies = const [],
    this.kotlinRepositories = const [],
    this.androidDependencies = const [],
    this.androidPermissions = const [],
    this.androidMetadata = const {},
    this.desktopDependencies = const [],
  });
}

/// What a native may ask the person for, as requestPermission names it.
enum Permission {
  camera,
  microphone,
  location,
  photos,
  contacts,
  calendar,
  bluetooth,
  motion,
  biometrics,
  speech,
}

/// Asks the person for a permission, once, and gives whether it is granted. The reason is the one
/// iOS and macOS show, written into the app as `Requirements` would write it.
external Future<bool> requestPermission(Permission permission, String reason);

/// Lets the person choose a photo from their library, and gives the `file:`
/// URL of a copy of it in the app's cache, or null when they choose none.
external Future<String?> pickPhoto();

/// Lets the person take a photo with the camera, and gives the `file:` URL of
/// it, or null. The reason is the one iOS shows when it asks for the camera.
external Future<String?> takePhoto(String reason);

/// Opens a link in the app that handles it, as the browser does a web address,
/// and gives whether it opened.
external Future<bool> openUrl(String url);

/// Offers a text to the apps and people the platform shares with. A computer
/// puts it on the clipboard.
external void share(String text);

/// Puts a text on the clipboard.
external void copyToClipboard(String text);

/// The text on the clipboard, when there is one.
external Future<String?> readClipboard();

/// A tap that is felt: `light`, `medium`, `heavy`, `success`, `warning`,
/// `error` or `selection`.
external void haptic(String kind);

/// Asks the person to show it is them, with their face, a fingerprint or the
/// lock of the screen, and gives whether they did. The reason is the one iOS
/// shows, written as a literal.
external Future<bool> confirmWithBiometrics(String reason);

/// Where the device is, as `[latitude, longitude]`, once the person allows it,
/// or null. The reason is the one iOS shows when it asks, written as a literal.
external Future<List<double>?> currentLocation(String reason);

/// Shows a short message over the app, which goes away by itself.
external void showToast(String message);

/// Has VoiceOver or TalkBack read [message] out, when one of them is on: what
/// an action did, as "Saved" or "3 results", which nothing on the screen says.
external void announce(String message);

/// Shows a notification [seconds] from now, even when the app is closed, after
/// asking the person to allow notifications. One scheduled with the same [id]
/// is replaced. Opening it opens the app, and [link] as `onLink` is given
/// links. Gives whether it was scheduled.
external Future<bool> scheduleNotification(
  String id,
  String title,
  String body,
  num seconds, [
  String? link,
]);

/// Asks to show notifications, and gives the token that a server sends push
/// notifications to, or null when the person does not allow them.
external Future<String?> requestPushToken();

/// The width of the window the app shows, in points on iOS and macOS and in dp
/// on Android. A view that reads it shows again as it changes.
external double windowWidth();

/// The price of a product of the App Store or Google Play, as the person's
/// store writes it, or null when the store has no such product for the app.
external Future<String?> productPrice(String productId);

/// Buys a product of the store, and gives whether it was bought. A product
/// bought again and again, as coins, is consumed.
external Future<bool> purchase(String productId, [bool consume = false]);

/// Whether the person owns a product, or a subscription of it is active.
external Future<bool> isPurchased(String productId);

/// Brings back what the person bought on another device, and gives whether
/// the store answered.
external Future<bool> restorePurchases();

/// Sends an error to the Sentry project that `mavis.json` names. Crashes are
/// sent without it, the next time the app opens.
external void reportError(String message);

/// Opens [url] in a browser session of the app, as the page of an OAuth
/// provider, and gives the link the page sends back to [callbackScheme], or
/// null. The scheme is a literal, which Android opens the app on.
external Future<String?> authenticate(String url, String callbackScheme);

/// Signs in with Apple on iOS and macOS, and gives the identity token, or null.
external Future<String?> signInWithApple();

/// Signs in with Google, and gives the ID token, or null: through the iOS
/// client on iOS and macOS, and Credential Manager for the web client on Android.
external Future<String?> signInWithGoogle(
  String iosClientId,
  String webClientId,
);

/// Takes back the notification scheduled with this [id], if it has not shown yet.
external void cancelNotification(String id);
