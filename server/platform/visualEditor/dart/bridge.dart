// Development preview only. This file is never copied into project sources.
// ignore_for_file: deprecated_member_use, avoid_web_libraries_in_flutter
import 'dart:convert';
import 'dart:js_util' as js;
import 'dart:html' as html;
import 'package:flutter/foundation.dart';
import 'package:flutter/gestures.dart';
import 'package:flutter/widgets.dart';

class FFText extends Text {
  final String ffId;
  const FFText(super.data, {required this.ffId, super.key, super.style,
    super.strutStyle, super.textAlign, super.textDirection, super.locale,
    super.softWrap, super.overflow, super.textScaleFactor, super.textScaler,
    super.maxLines, super.semanticsLabel, super.semanticsIdentifier,
    super.textWidthBasis, super.textHeightBehavior, super.selectionColor});
  @override
  Widget build(BuildContext context) => _DraftText(this);
}

typedef _Properties = ({String? text, Color? color});
typedef _Draft = ({String id, _Properties properties});
final _draft = ValueNotifier<_Draft?>(null);

class _DraftText extends StatefulWidget {
  const _DraftText(this.source);
  final FFText source;
  @override
  State<_DraftText> createState() => _DraftTextState();
}

class _DraftTextState extends State<_DraftText> {
  _Properties? _displayed;

  _Properties? get _current {
    final draft = _draft.value;
    return draft?.id == widget.source.ffId ? draft?.properties : null;
  }

  @override
  void initState() {
    super.initState();
    _draft.addListener(_changed);
  }

  void _changed() {
    if (_current != _displayed) setState(() {});
  }

  @override
  void dispose() {
    _draft.removeListener(_changed);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final source = widget.source;
    final values = _displayed = _current;
    final color = values?.color;
    return Text(values?.text ?? source.data!,
      style: color == null ? source.style : (source.style ?? const TextStyle()).copyWith(color: color),
      strutStyle: source.strutStyle, textAlign: source.textAlign,
      textDirection: source.textDirection, locale: source.locale,
      softWrap: source.softWrap, overflow: source.overflow,
      textScaleFactor: source.textScaleFactor, textScaler: source.textScaler,
      maxLines: source.maxLines, semanticsLabel: source.semanticsLabel,
      semanticsIdentifier: source.semanticsIdentifier, textWidthBasis: source.textWidthBasis,
      textHeightBehavior: source.textHeightBehavior, selectionColor: source.selectionColor);
  }
}

void _receiveDraft(html.MessageEvent event, String session, String revision, String origin) {
  // dart:html wraps cross-origin Window objects separately on every access.
  // Compare the underlying JS WindowProxy identities to authenticate the sender.
  if (event.origin != origin || !identical(js.getProperty<Object?>(event, 'source'),
      js.getProperty<Object?>(js.globalThis, 'parent'))) return;
  final raw = event.data;
  if (raw is! String || raw.length > 65536) return;
  dynamic message;
  try { message = jsonDecode(raw); } on FormatException { return; }
  if (message is! Map<String, dynamic> || message['type'] != 'flutterforge:visual-draft' ||
      message['sessionId'] != session || message['revision'] != revision) return;
  final id = message['widgetId'];
  final text = message['text'];
  final hex = message['color'];
  if (id is! String || id.isEmpty || id.length > 4096) return;
  if (message.containsKey('text') && (text is! String || text.length > 10000)) return;
  Color? color;
  if (message.containsKey('color')) {
    if (hex is! String || !RegExp(r'^#(?:[a-fA-F0-9]{6}|[a-fA-F0-9]{8})$').hasMatch(hex)) return;
    final argb = hex.length == 7 ? 'ff${hex.substring(1)}' : hex.substring(1);
    color = Color(int.parse(argb, radix: 16));
  }
  _draft.value = text == null && color == null ? null : (id: id, properties: (text: text as String?, color: color));
}

void installFlutterForgeEditor() {
  WidgetsFlutterBinding.ensureInitialized();
  const session = String.fromEnvironment('FF_VISUAL_SESSION');
  const revision = String.fromEnvironment('FF_VISUAL_REVISION');
  const origin = String.fromEnvironment('FF_VISUAL_PARENT_ORIGIN');
  if (session.isEmpty || revision.isEmpty || origin.isEmpty) return;
  html.window.onMessage.listen((event) => _receiveDraft(event, session, revision, origin));
  GestureBinding.instance.pointerRouter.addGlobalRoute((PointerEvent event) {
    if (event is! PointerDownEvent) return;
    FFText? selected;
    double smallest = double.infinity;
    void visit(Element element) {
      final widget = element.widget;
      if (widget is FFText) {
        final render = element.findRenderObject();
        if (render is RenderBox && render.attached && render.hasSize) {
          final local = render.globalToLocal(event.position);
          if ((Offset.zero & render.size).contains(local)) {
            final area = render.size.width * render.size.height;
            if (area < smallest) { smallest = area; selected = widget; }
          }
        }
      }
      element.visitChildren(visit);
    }
    final root = WidgetsBinding.instance.rootElement;
    if (root != null) visit(root);
    if (selected != null) {
      html.window.parent?.postMessage(js.jsify({'type': 'flutterforge:widget-selected',
        'sessionId': session, 'revision': revision, 'widgetId': selected!.ffId}), origin);
    }
  });
}
