import 'dart:convert';
import 'dart:io';
Future<Map<String, dynamic>> parse(String source) async {
  final process = await Process.start(Platform.resolvedExecutable, ['run', 'parser.dart']);
  process.stdin.write(jsonEncode({'files': [{'path': 'lib/main.dart', 'content': source}]}));
  await process.stdin.close();
  final output = await process.stdout.transform(utf8.decoder).join();
  final error = await process.stderr.transform(utf8.decoder).join();
  final code = await process.exitCode;
  if (code != 0 && code != 2) throw StateError(error);
  return jsonDecode(output) as Map<String, dynamic>;
}
void expect(bool value, String message) { if (!value) throw StateError(message); }
Future<void> main() async {
  const prefix = "import 'package:flutter/material.dart'; ";
  final found = await parse("${prefix}void main() {runApp(const Text('Hello', style: TextStyle(color: Color(0xff123456))));}");
  final widgets = found['widgets'] as List;
  expect(widgets.length == 1, 'Find one literal Text');
  expect(widgets[0]['properties'][0]['value'] == 'Hello', 'Decode literal');
  expect(widgets[0]['properties'][1]['value'] == '#FF123456', 'Map explicit color');
  final interpolation = await parse('${prefix}void main() {runApp(Text("Hello \$name"));}');
  expect((interpolation['widgets'] as List).isEmpty, 'Reject computed text');
  final shadow = await parse("${prefix}Widget Text(String v) => SizedBox(); void main() {runApp(Text('Wrong'));}");
  expect((shadow['widgets'] as List).isEmpty, 'Reject locally shadowed Text');
  final broken = await parse('${prefix}void main() {(');
  expect((broken['errors'] as List).isNotEmpty, 'Reject invalid source');
  stdout.writeln('PASS: literal text/color AST mapping, interpolation exclusion, shadow rejection and parse failure');
}
