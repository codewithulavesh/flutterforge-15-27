// Pinned analyzer ASTs provide offsets and reject malformed Dart. No regex edits.
import 'dart:convert';
import 'dart:io';
import 'package:analyzer/dart/analysis/utilities.dart';
import 'package:analyzer/dart/ast/ast.dart';
import 'package:analyzer/dart/ast/visitor.dart';

Map<String, dynamic>? call(Expression e) {
  if (e is InstanceCreationExpression && e.constructorName.name == null) {
    return {'name': e.constructorName.type.toSource(), 'offset': e.constructorName.type.offset, 'length': e.constructorName.type.length, 'args': e.argumentList};
  }
  if (e is MethodInvocation && e.target == null) {
    return {'name': e.methodName.name, 'offset': e.methodName.offset, 'length': e.methodName.length, 'args': e.argumentList};
  }
  return null;
}
Expression? named(ArgumentList args, String name) {
  for (final arg in args.arguments) {
    if (arg is NamedExpression && arg.name.label.name == name) return arg.expression;
  }
  return null;
}
class ShadowCheck extends RecursiveAstVisitor<void> {
  bool shadowed = false;
  @override void visitFunctionDeclaration(FunctionDeclaration node) { if (node.name.lexeme == 'Text') shadowed = true; super.visitFunctionDeclaration(node); }
  @override void visitMethodDeclaration(MethodDeclaration node) { if (node.name.lexeme == 'Text') shadowed = true; super.visitMethodDeclaration(node); }
  @override void visitVariableDeclaration(VariableDeclaration node) { if (node.name.lexeme == 'Text') shadowed = true; super.visitVariableDeclaration(node); }
  @override void visitSimpleFormalParameter(SimpleFormalParameter node) { if (node.name?.lexeme == 'Text') shadowed = true; super.visitSimpleFormalParameter(node); }
}
class Widgets extends RecursiveAstVisitor<void> {
  final String path;
  final dynamic lineInfo;
  final List<Map<String, dynamic>> widgets = [];
  Widgets(this.path, this.lineInfo);
  void inspect(Expression node) {
    final c = call(node);
    if (c == null || c['name'] != 'Text') return;
    final args = c['args'] as ArgumentList;
    if (args.arguments.isEmpty || args.arguments.first is! SimpleStringLiteral) return;
    final text = args.arguments.first as SimpleStringLiteral;
    final location = lineInfo.getLocation(node.offset);
    final properties = <Map<String, dynamic>>[
      {'name': 'text', 'kind': 'text', 'value': text.value, 'offset': text.offset, 'length': text.length},
    ];
    final style = named(args, 'style');
    final styleCall = style == null ? null : call(style);
    if (styleCall != null && styleCall['name'] == 'TextStyle') {
      final color = named(styleCall['args'] as ArgumentList, 'color');
      final colorCall = color == null ? null : call(color);
      if (colorCall != null && colorCall['name'] == 'Color') {
        final colorArgs = (colorCall['args'] as ArgumentList).arguments;
        if (colorArgs.length == 1 && colorArgs.first is IntegerLiteral) {
          final number = (colorArgs.first as IntegerLiteral).value;
          if (number != null && number >= 0 && number <= 0xffffffff) {
            properties.add({'name': 'color', 'kind': 'color', 'value': '#${number.toRadixString(16).padLeft(8, '0').toUpperCase()}', 'offset': color!.offset, 'length': color.length});
          }
        }
      }
    }
    widgets.add({'id': '$path:${node.offset}', 'path': path, 'line': location.lineNumber, 'column': location.columnNumber, 'widget': 'Text', 'properties': properties, 'constructorOffset': c['offset'], 'constructorLength': c['length'], 'argumentOffset': text.end});
  }
  @override void visitInstanceCreationExpression(InstanceCreationExpression n) { inspect(n); super.visitInstanceCreationExpression(n); }
  @override void visitMethodInvocation(MethodInvocation n) { inspect(n); super.visitMethodInvocation(n); }
}
Future<void> main() async {
  final request = jsonDecode(await stdin.transform(utf8.decoder).join()) as Map<String, dynamic>;
  final files = request['files'] as List;
  final output = <Map<String, dynamic>>[];
  final errors = <String>[];
  for (final file in files) {
    final source = file['content'] as String;
    final path = file['path'] as String;
    final parsed = parseString(content: source, path: path, throwIfDiagnostics: false);
    if (parsed.errors.isNotEmpty) {
      errors.addAll(parsed.errors.map((e) => '$path:${e.offset}: ${e.message}'));
      continue;
    }
    // Part libraries and local Text declarations need resolved cross-library editing.
    if (parsed.unit.directives.any((d) => d is PartOfDirective) ||
        parsed.unit.declarations.any((d) => d is ClassDeclaration && d.name.lexeme == 'Text')) continue;
    final shadow = ShadowCheck(); parsed.unit.accept(shadow);
    if (shadow.shadowed) continue;
    final flutterImport = parsed.unit.directives.whereType<ImportDirective>().any((d) => d.prefix == null && d.combinators.isEmpty && ['package:flutter/material.dart', 'package:flutter/widgets.dart', 'package:flutter/cupertino.dart'].contains(d.uri.stringValue));
    if (!flutterImport) continue;
    final visitor = Widgets(path, parsed.lineInfo);
    parsed.unit.accept(visitor);
    output.addAll(visitor.widgets);
  }
  stdout.write(jsonEncode({'widgets': output, 'errors': errors}));
  if (errors.isNotEmpty) exitCode = 2;
}
