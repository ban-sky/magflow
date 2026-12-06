import 'package:flutter/material.dart';

import '../state.dart';

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> {
  final _server = TextEditingController();
  final _username = TextEditingController();
  final _password = TextEditingController();
  final _displayName = TextEditingController();
  bool _registering = false;
  bool _initialised = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_initialised) return;
    _initialised = true;
    _server.text = AppScope.of(context).api.baseUrl;
  }

  @override
  void dispose() {
    _server.dispose();
    _username.dispose();
    _password.dispose();
    _displayName.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final state = AppScope.of(context);
    FocusScope.of(context).unfocus();
    await state.api.setBaseUrl(_server.text);
    if (_registering) {
      await state.register(_username.text.trim(), _password.text, _displayName.text.trim());
    } else {
      await state.signIn(_username.text.trim(), _password.text);
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = AppScope.of(context);
    final theme = Theme.of(context);
    return Scaffold(
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.fromLTRB(24, 48, 24, 24),
          children: [
            Text('MagFlow', style: theme.textTheme.displaySmall?.copyWith(fontWeight: FontWeight.w700)),
            const SizedBox(height: 8),
            Text('自托管磁力搜索与自动上传控制台', style: theme.textTheme.bodyMedium),
            const SizedBox(height: 32),
            TextField(
              controller: _server,
              keyboardType: TextInputType.url,
              decoration: const InputDecoration(
                labelText: '服务器地址',
                helperText: '模拟器访问本机用 http://10.0.2.2:8080',
              ),
            ),
            const SizedBox(height: 16),
            TextField(
              controller: _username,
              autocorrect: false,
              decoration: const InputDecoration(labelText: '用户名'),
            ),
            const SizedBox(height: 16),
            TextField(
              controller: _password,
              obscureText: true,
              decoration: const InputDecoration(labelText: '密码'),
            ),
            if (_registering) ...[
              const SizedBox(height: 16),
              TextField(
                controller: _displayName,
                decoration: const InputDecoration(labelText: '显示名称（可选）'),
              ),
            ],
            if (state.error != null) ...[
              const SizedBox(height: 16),
              Text(state.error!, style: TextStyle(color: theme.colorScheme.error)),
            ],
            const SizedBox(height: 24),
            FilledButton(
              onPressed: state.busy ? null : _submit,
              style: FilledButton.styleFrom(minimumSize: const Size.fromHeight(52)),
              child: state.busy
                  ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                  : Text(_registering ? '创建账号' : '登录'),
            ),
            const SizedBox(height: 12),
            TextButton(
              onPressed: state.busy ? null : () => setState(() => _registering = !_registering),
              child: Text(_registering ? '已有账号，去登录' : '首次部署？创建管理员账号'),
            ),
          ],
        ),
      ),
    );
  }
}
