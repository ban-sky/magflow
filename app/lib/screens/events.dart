import 'package:flutter/material.dart';

import '../state.dart';
import '../widgets.dart';

class EventsScreen extends StatelessWidget {
  const EventsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final state = AppScope.of(context);
    return Scaffold(
      appBar: AppBar(
        title: const Text('事件'),
        actions: [
          IconButton(
            tooltip: '清空',
            onPressed: state.events.isEmpty
                ? null
                : () {
                    state.events.clear();
                    state.loadAll();
                  },
            icon: const Icon(Icons.delete_sweep_rounded),
          ),
        ],
      ),
      body: state.events.isEmpty
          ? const EmptyHint(text: '暂无事件。\n服务端刷新到新资源、下载完成或上传失败时会这里会出现通知。')
          : ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: state.events.length,
              separatorBuilder: (_, __) => const Divider(height: 16),
              itemBuilder: (context, index) => Text(state.events[index]),
            ),
    );
  }
}
