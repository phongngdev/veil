import 'package:material_ui/material_ui.dart';

import 'screens/auth_screen.dart';
import 'screens/home_shell.dart';
import 'state/veil_controller.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const VeilApp());
}

class VeilApp extends StatefulWidget {
  const VeilApp({super.key, this.controller});

  final VeilController? controller;

  @override
  State<VeilApp> createState() => _VeilAppState();
}

class _VeilAppState extends State<VeilApp> {
  late final VeilController _controller;
  late final bool _ownsController;

  @override
  void initState() {
    super.initState();
    _ownsController = widget.controller == null;
    _controller = widget.controller ?? VeilController();
  }

  @override
  void dispose() {
    if (_ownsController) {
      _controller.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final lightScheme = ColorScheme.fromSeed(
      seedColor: const Color(0xFF18181B),
      brightness: Brightness.light,
    );
    final darkScheme = ColorScheme.fromSeed(
      seedColor: const Color(0xFFF4F4F5),
      brightness: Brightness.dark,
    );

    return MaterialApp(
      title: 'Veil',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(colorScheme: lightScheme, useMaterial3: true),
      darkTheme: ThemeData(colorScheme: darkScheme, useMaterial3: true),
      themeMode: ThemeMode.system,
      home: AnimatedBuilder(
        animation: _controller,
        builder: (context, _) => switch (_controller.authState) {
          AuthState.restoring => const Scaffold(
            body: Center(child: CircularProgressIndicator()),
          ),
          AuthState.signedOut => AuthScreen(controller: _controller),
          AuthState.signedIn => HomeShell(controller: _controller),
        },
      ),
    );
  }
}
