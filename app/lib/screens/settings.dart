import 'package:flutter/material.dart';

import '../state.dart';
import '../widgets.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  final _server = TextEditingController();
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
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final state = AppScope.of(context);
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(title: const Text('设置')),
      body: ListView(
        children: [
          SectionCard(
            title: '服务器',
            child: Column(
              children: [
                TextField(
                  controller: _server,
                  keyboardType: TextInputType.url,
                  decoration: const InputDecoration(labelText: '服务端地址'),
                ),
                const SizedBox(height: 12),
                Align(
                  alignment: Alignment.centerLeft,
                  child: FilledButton.tonal(
                    onPressed: () async {
                      await state.api.setBaseUrl(_server.text);
                      await state.loadAll();
                      if (mounted) {
                        ScaffoldMessenger.of(context)
                            .showSnackBar(const SnackBar(content: Text('已保存服务器地址')));
                      }
                    },
                    child: const Text('保存'),
                  ),
                ),
              ],
            ),
          ),
          SectionCard(
            title: '账号',
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(state.user?.displayName ?? '—', style: theme.textTheme.titleSmall),
                Text('@${state.user?.username ?? ''} · ${state.user?.role ?? ''}',
                    style: theme.textTheme.bodySmall),
                const SizedBox(height: 16),
                OutlinedButton(onPressed: state.signOut, child: const Text('退出登录')),
              ],
            ),
          ),
          const Padding(
            padding: EdgeInsets.all(24),
            child: Text(
              'MagFlow 0.1.0 · 服务端负责搜索、下载与上传，App 只做查看与通知。',
              textAlign: TextAlign.center,
              style: TextStyle(fontSize: 12),
            ),
          ),
        ],
      ),
    );
  }
}
