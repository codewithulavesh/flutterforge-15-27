// Development preview only. This file is never copied into project sources.
// ignore_for_file: deprecated_member_use, avoid_web_libraries_in_flutter
import 'dart:js_util' as js;
import 'dart:html' as html;
import 'package:flutter/gestures.dart';
import 'package:flutter/widgets.dart';

class FFText extends Text {
  final String ffId;
  const FFText(super.data, {required this.ffId, super.key, super.style,
    super.strutStyle, super.textAlign, super.textDirection, super.locale,
    super.softWrap, super.overflow, super.textScaleFactor, super.textScaler,
    super.maxLines, super.semanticsLabel, super.semanticsIdentifier,
    super.textWidthBasis, super.textHeightBehavior, super.selectionColor});
}

void installFlutterForgeEditor() {
  WidgetsFlutterBinding.ensureInitialized();
  const session = String.fromEnvironment('FF_VISUAL_SESSION');
  const revision = String.fromEnvironment('FF_VISUAL_REVISION');
  const origin = String.fromEnvironment('FF_VISUAL_PARENT_ORIGIN');
  if (session.isEmpty || revision.isEmpty || origin.isEmpty) return;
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
