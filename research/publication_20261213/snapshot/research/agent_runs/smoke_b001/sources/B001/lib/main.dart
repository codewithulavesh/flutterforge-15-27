import 'dart:convert';

import 'package:flutter/material.dart';
import 'package:shared_preferences/shared_preferences.dart';

part 'app/app.dart';
part 'app/theme.dart';
part 'feature.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final prefs = await SharedPreferences.getInstance();
  runApp(
    MaterialApp(
      debugShowCheckedModeBanner: false,
      title: title,
      theme: workspaceTheme(),
      home: Workspace(prefs),
    ),
  );
}

