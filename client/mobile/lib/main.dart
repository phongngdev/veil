import 'package:material_ui/material_ui.dart';

import 'core/veil_theme.dart';
import 'screens/auth_screen.dart';
import 'screens/call_overlay.dart';
import 'screens/home_shell.dart';
import 'state/veil_controller.dart';
import 'widgets/veil_logo.dart';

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

class _VeilAppState extends State<VeilApp> with WidgetsBindingObserver {
  late final VeilController _controller;
  late final bool _ownsController;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _ownsController = widget.controller == null;
    _controller = widget.controller ?? VeilController();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    _controller.setAppInForeground(state == AppLifecycleState.resumed);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    if (_ownsController) {
      _controller.dispose();
    }
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AnimatedBuilder(
      animation: _controller,
      builder: (context, _) {
        final accent = VeilAccent.fromId(_controller.accentName);
        return MaterialApp(
          title: 'Veil',
          debugShowCheckedModeBanner: false,
          theme: VeilTheme.light(accent),
          darkTheme: VeilTheme.dark(accent),
          themeMode: _controller.themeMode,
          builder: (context, child) {
            return Stack(
              children: [
                ?child,
                if (_controller.authState == AuthState.signedIn)
                  CallOverlay(controller: _controller),
              ],
            );
          },
          home: switch (_controller.authState) {
            AuthState.restoring => const Scaffold(
              body: Center(
                child: Column(
                  mainAxisSize: MainAxisSize.min,
                  children: [
                    VeilLogoBadge(size: 72, logoSize: 40),
                    SizedBox(height: 24),
                    SizedBox(
                      width: 24,
                      height: 24,
                      child: CircularProgressIndicator(strokeWidth: 2.5),
                    ),
                  ],
                ),
              ),
            ),
            AuthState.signedOut => AuthScreen(controller: _controller),
            AuthState.signedIn => HomeShell(controller: _controller),
          },
        );
      },
    );
  }
}
