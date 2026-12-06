import 'package:flutter/material.dart';

import '../state.dart';
import '../widgets.dart';

class DownloadsScreen extends StatelessWidget {
  const DownloadsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final state = AppScope.of(context);
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: const Text('下载与上传'),
        actions: [IconButton(onPressed: state.loadAll, icon: const Icon(Icons.sync_rounded))],
      ),
      body: RefreshIndicator(
        onRefresh: state.loadAll,
        child: state.downloads.isEmpty
            ? const EmptyHint(text: '还没有下载记录。\n任务命中资源后会自动加种，下载完成即上传。')
            : ListView.builder(
                padding: const EdgeInsets.only(top: 8, bottom: 24),
                itemCount: state.downloads.length,
                itemBuilder: (context, index) {
                  final item = state.downloads[index];
                  return SectionCard(
                    title: item.title,
                    trailing: StatusPill(status: item.status),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text('来源任务：${item.taskName.isEmpty ? '—' : item.taskName}',
                            style: theme.textTheme.bodySmall),
                        const SizedBox(height: 8),
                        LinearProgressIndicator(value: item.progress < 0 ? 0 : (item.progress > 1 ? 1 : item.progress)),
                        const SizedBox(height: 4),
                        Text('${(item.progress * 100).toStringAsFixed(0)}%', style: theme.textTheme.bodySmall),
                        if (item.remotePath != null) ...[
                          const SizedBox(height: 8),
                          Text('已上传：${item.remotePath}', style: theme.textTheme.bodySmall),
                        ],
                        if (item.error != null) ...[
                          const SizedBox(height: 8),
                          Text(item.error!, style: TextStyle(color: theme.colorScheme.error, fontSize: 12)),
                        ],
                      ],
                    ),
                  );
                },
              ),
      ),
    );
  }
}
