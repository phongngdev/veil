import 'package:material_ui/material_ui.dart';

import '../core/veil_l10n.dart';
import '../state/veil_controller.dart';
import '../widgets/veil_logo.dart';

class AuthScreen extends StatefulWidget {
  const AuthScreen({super.key, required this.controller});

  final VeilController controller;

  @override
  State<AuthScreen> createState() => _AuthScreenState();
}

class _AuthScreenState extends State<AuthScreen> {
  final _usernameCtrl = TextEditingController();
  final _displayNameCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  late final TextEditingController _serverCtrl;

  bool _isRegister = false;
  bool _showServer = false;
  bool _obscure = true;
  bool _busy = false;
  String? _error;
  String? _info;

  @override
  void initState() {
    super.initState();
    _serverCtrl = TextEditingController(text: widget.controller.serverUrl);
  }

  @override
  void dispose() {
    _usernameCtrl.dispose();
    _displayNameCtrl.dispose();
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    _serverCtrl.dispose();
    super.dispose();
  }

  Future<void> _openForgotPassword(VeilStrings s) async {
    final emailCtrl = TextEditingController();
    final codeCtrl = TextEditingController();
    final newPassCtrl = TextEditingController();
    var step = 0;
    var dialogBusy = false;
    String? dialogError;
    String? dialogInfo;

    await showDialog<void>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setDialogState) => AlertDialog(
          title: Text(s.resetPassword),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (dialogError != null) ...[
                Text(
                  dialogError!,
                  style: TextStyle(
                    color: Theme.of(ctx).colorScheme.error,
                    fontSize: 13,
                  ),
                ),
                const SizedBox(height: 8),
              ],
              if (dialogInfo != null) ...[
                Text(
                  dialogInfo!,
                  style: TextStyle(
                    color: Theme.of(ctx).colorScheme.primary,
                    fontSize: 13,
                  ),
                ),
                const SizedBox(height: 8),
              ],
              TextField(
                controller: emailCtrl,
                enabled: step == 0 && !dialogBusy,
                keyboardType: TextInputType.emailAddress,
                autocorrect: false,
                decoration: InputDecoration(labelText: s.email),
              ),
              if (step == 1) ...[
                const SizedBox(height: 12),
                TextField(
                  controller: codeCtrl,
                  enabled: !dialogBusy,
                  keyboardType: TextInputType.number,
                  maxLength: 6,
                  decoration: InputDecoration(labelText: s.otpCode),
                ),
                const SizedBox(height: 8),
                TextField(
                  controller: newPassCtrl,
                  enabled: !dialogBusy,
                  obscureText: true,
                  decoration: InputDecoration(
                    labelText: s.newPassword,
                    helperText: s.passwordHint,
                  ),
                ),
              ],
            ],
          ),
          actions: [
            TextButton(
              onPressed: dialogBusy ? null : () => Navigator.pop(ctx),
              child: Text(s.cancel),
            ),
            if (step == 0)
              FilledButton(
                onPressed: dialogBusy
                    ? null
                    : () async {
                        final email = emailCtrl.text.trim();
                        if (email.isEmpty) return;
                        setDialogState(() {
                          dialogBusy = true;
                          dialogError = null;
                        });
                        try {
                          final serverUrl = _serverCtrl.text.trim();
                          if (serverUrl.isNotEmpty) {
                            await widget.controller.setServerUrl(serverUrl);
                          }
                          await widget.controller.forgotPassword(email);
                          setDialogState(() {
                            step = 1;
                            dialogInfo = s.resetCodeSent;
                          });
                        } catch (e) {
                          setDialogState(() => dialogError = e.toString());
                        } finally {
                          setDialogState(() => dialogBusy = false);
                        }
                      },
                child: Text(s.sendResetCode),
              )
            else
              FilledButton(
                onPressed: dialogBusy
                    ? null
                    : () async {
                        setDialogState(() {
                          dialogBusy = true;
                          dialogError = null;
                        });
                        try {
                          await widget.controller.resetPassword(
                            emailCtrl.text.trim(),
                            codeCtrl.text.trim(),
                            newPassCtrl.text,
                          );
                          if (ctx.mounted) Navigator.pop(ctx);
                          if (mounted) {
                            setState(() => _info = s.passwordResetSuccess);
                          }
                        } catch (e) {
                          setDialogState(() => dialogError = e.toString());
                        } finally {
                          setDialogState(() => dialogBusy = false);
                        }
                      },
                child: Text(s.resetPassword),
              ),
          ],
        ),
      ),
    );
    emailCtrl.dispose();
    codeCtrl.dispose();
    newPassCtrl.dispose();
  }

  Future<void> _submit() async {
    if (_busy) return;
    final s = VeilStrings(widget.controller.localeCode);
    setState(() {
      _busy = true;
      _error = null;
      _info = null;
    });
    try {
      final serverUrl = _serverCtrl.text.trim();
      if (serverUrl.isNotEmpty) {
        await widget.controller.setServerUrl(serverUrl);
      }
      final username = _usernameCtrl.text.trim();
      final password = _passwordCtrl.text;
      if (_isRegister) {
        final displayName = _displayNameCtrl.text.trim();
        final email = _emailCtrl.text.trim();
        await widget.controller.register(
          username,
          password,
          displayName,
          email: email.isEmpty ? null : email,
        );
        if (!mounted) return;
        setState(() {
          _isRegister = false;
          _info = s.accountCreated;
        });
      } else {
        await widget.controller.login(username, password);
      }
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _error = e.toString();
      });
    } finally {
      if (mounted) {
        setState(() => _busy = false);
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final isDark = Theme.of(context).brightness == Brightness.dark;
    final s = VeilStrings(widget.controller.localeCode);

    return Scaffold(
      body: Container(
        decoration: BoxDecoration(
          gradient: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: isDark
                ? [
                    scheme.primary.withValues(alpha: 0.08),
                    scheme.surface,
                    scheme.surface,
                  ]
                : [
                    scheme.primary.withValues(alpha: 0.06),
                    scheme.surface,
                    scheme.surface,
                  ],
          ),
        ),
        child: SafeArea(
          child: Center(
            child: SingleChildScrollView(
              padding: const EdgeInsets.symmetric(horizontal: 24, vertical: 20),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxWidth: 420),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Center(child: VeilLogoBadge(size: 68, logoSize: 38)),
                    const SizedBox(height: 20),
                    Text(
                      _isRegister ? s.createAccountTitle : s.signInTitle,
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.headlineSmall?.copyWith(
                        fontWeight: FontWeight.w800,
                        letterSpacing: -0.4,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Text(
                      s.authSubtitle,
                      textAlign: TextAlign.center,
                      style: Theme.of(context).textTheme.bodyMedium?.copyWith(
                        color: scheme.onSurfaceVariant,
                      ),
                    ),
                    const SizedBox(height: 24),
                    Card(
                      child: Padding(
                        padding: const EdgeInsets.all(20),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.stretch,
                          children: [
                            if (_error != null) ...[
                              Container(
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: scheme.errorContainer,
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: Row(
                                  children: [
                                    Icon(
                                      Icons.error_outline_rounded,
                                      size: 18,
                                      color: scheme.onErrorContainer,
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        _error!,
                                        style: TextStyle(
                                          color: scheme.onErrorContainer,
                                          fontSize: 13,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(height: 14),
                            ],
                            if (_info != null) ...[
                              Container(
                                padding: const EdgeInsets.all(12),
                                decoration: BoxDecoration(
                                  color: scheme.primaryContainer,
                                  borderRadius: BorderRadius.circular(12),
                                ),
                                child: Row(
                                  children: [
                                    Icon(
                                      Icons.check_circle_outline_rounded,
                                      size: 18,
                                      color: scheme.onPrimaryContainer,
                                    ),
                                    const SizedBox(width: 8),
                                    Expanded(
                                      child: Text(
                                        _info!,
                                        style: TextStyle(
                                          color: scheme.onPrimaryContainer,
                                          fontSize: 13,
                                        ),
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                              const SizedBox(height: 14),
                            ],
                            if (_isRegister) ...[
                              TextField(
                                controller: _displayNameCtrl,
                                textInputAction: TextInputAction.next,
                                decoration: InputDecoration(
                                  labelText: s.displayName,
                                  prefixIcon: const Icon(Icons.badge_outlined),
                                ),
                              ),
                              const SizedBox(height: 12),
                            ],
                            TextField(
                              controller: _usernameCtrl,
                              autocorrect: false,
                              textInputAction: TextInputAction.next,
                              decoration: InputDecoration(
                                labelText: s.username,
                                helperText: s.usernameHelper,
                                prefixIcon: const Icon(
                                  Icons.alternate_email_rounded,
                                ),
                              ),
                            ),
                            if (_isRegister) ...[
                              const SizedBox(height: 12),
                              TextField(
                                controller: _emailCtrl,
                                autocorrect: false,
                                keyboardType: TextInputType.emailAddress,
                                textInputAction: TextInputAction.next,
                                decoration: InputDecoration(
                                  labelText: s.emailOptional,
                                  helperText: s.emailHelper,
                                  prefixIcon: const Icon(Icons.mail_outline_rounded),
                                ),
                              ),
                            ],
                            const SizedBox(height: 12),
                            TextField(
                              controller: _passwordCtrl,
                              obscureText: _obscure,
                              textInputAction: TextInputAction.done,
                              onSubmitted: (_) => _submit(),
                              decoration: InputDecoration(
                                labelText: s.password,
                                helperText: _isRegister ? s.passwordHelper : null,
                                prefixIcon: const Icon(
                                  Icons.lock_outline_rounded,
                                ),
                                suffixIcon: IconButton(
                                  icon: Icon(
                                    _obscure
                                        ? Icons.visibility_outlined
                                        : Icons.visibility_off_outlined,
                                  ),
                                  onPressed: () =>
                                      setState(() => _obscure = !_obscure),
                                ),
                              ),
                            ),
                            const SizedBox(height: 8),
                            Align(
                              alignment: Alignment.centerLeft,
                              child: TextButton.icon(
                                onPressed: () =>
                                    setState(() => _showServer = !_showServer),
                                icon: Icon(
                                  _showServer
                                      ? Icons.expand_less_rounded
                                      : Icons.dns_outlined,
                                  size: 18,
                                ),
                                label: Text(
                                  _showServer ? s.hideServerUrl : s.serverUrl,
                                ),
                              ),
                            ),
                            if (_showServer) ...[
                              TextField(
                                controller: _serverCtrl,
                                autocorrect: false,
                                keyboardType: TextInputType.url,
                                decoration: InputDecoration(
                                  labelText: s.backendServerUrl,
                                  hintText: 'http://100.x.y.z:8080',
                                  helperText: s.serverUrlHint,
                                  prefixIcon: const Icon(Icons.link_rounded),
                                ),
                              ),
                              const SizedBox(height: 8),
                            ],
                            const SizedBox(height: 8),
                            FilledButton(
                              onPressed: _busy ? null : _submit,
                              style: FilledButton.styleFrom(
                                minimumSize: const Size.fromHeight(50),
                              ),
                              child: _busy
                                  ? SizedBox(
                                      height: 20,
                                      width: 20,
                                      child: CircularProgressIndicator(
                                        strokeWidth: 2,
                                        color: scheme.onPrimary,
                                      ),
                                    )
                                  : Text(
                                      _isRegister
                                          ? s.createAccountButton
                                          : s.signInButton,
                                      style: const TextStyle(
                                        fontWeight: FontWeight.w700,
                                        fontSize: 15,
                                      ),
                                    ),
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextButton(
                      onPressed: _busy
                          ? null
                          : () => setState(() {
                              _isRegister = !_isRegister;
                              _error = null;
                              _info = null;
                            }),
                      child: Text(
                        _isRegister ? s.backToSignIn : s.switchToRegister,
                      ),
                    ),
                    if (!_isRegister)
                      TextButton(
                        onPressed: _busy ? null : () => _openForgotPassword(s),
                        child: Text(s.forgotPassword),
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}
