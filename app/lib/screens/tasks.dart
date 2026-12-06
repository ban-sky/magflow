import 'package:flutter/material.dart';

import '../state.dart';
import '../widgets.dart';

class TasksScreen extends StatefulWidget {
  const TasksScreen({super.key});

  @override
  State<TasksScreen> createState() => _TasksScreenState();
}

class _TasksScreenState extends State<TasksScreen> {
  final _interval = TextEditingController(text: '60');
  final _times = TextEditingController(text: '10');

  @override
  void dispose() {
    _interval.dispose();
    _times.dispose();
    super.dispose();
  }

  Future<void> _openCreate() async {
    final state = AppScope.of(context);
    final name = TextEditingController();
    final query = TextEditingController();
    final minutes = TextEditingController(text: '60');
    final selected = <String>{};
    final created = await showDialog<bool>(
      context: context,
      builder: (context) => StatefulBuilder(
        builder: (context, setLocal) => AlertDialog(
          title: const Text('新建刷新任务'),
          content: SingleChildScrollView(
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                TextField(controller: name, decoration: const InputDecoration(labelText: '任务名称')),
                TextField(controller: query, decoration: const InputDecoration(labelText: '搜索关键词')),
                TextField(
                  controller: minutes,
                  keyboardType: TextInputType.number,
                  decoration: const InputDecoration(labelText: '刷新间隔（分钟）'),
                ),
                const SizedBox(height: 12),
                Align(
                  alignment: Alignment.centerLeft,
                  child: Text('站点（不选则使用全部启用站点）', style: Theme.of(context).textTheme.bodySmall),
                ),
                Wrap(
                  spacing: 8,
                  children: [
                    for (final site in state.sites)
                      FilterChip(
                        label: Text(site.name),
                        selected: selected.contains(site.id),
                        onSelected: (value) => setLocal(() {
                          if (value) {
                            selected.add(site.id);
                          } else {
                            selected.remove(site.id);
                          }
                        }),
                      ),
                  ],
                ),
              ],
            ),
          ),
          actions: [
            TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('取消')),
            FilledButton(
              onPressed: () async {
                final seconds = (int.tryParse(minutes.text) ?? 60) * 60;
                final ok = await state.createTask(
                  name: name.text.trim().isEmpty ? query.text.trim() : name.text.trim(),
                  query: query.text.trim(),
                  intervalSec: seconds,
                  siteIds: selected.toList(),
                );
                if (context.mounted) Navigator.pop(context, ok);
              },
              child: const Text('创建'),
            ),
          ],
        ),
      ),
    );
    name.dispose();
    query.dispose();
    minutes.dispose();
    if (created == true && mounted) {
      ScaffoldMessenger.of(context).showSnackBar(const SnackBar(content: Text('任务已创建，服务端会按间隔自动刷新')));
    }
  }

  @override
  Widget build(BuildContext context) {
    final state = AppScope.of(context);
    final theme = Theme.of(context);
    return Scaffold(
      appBar: AppBar(
        title: const Text('刷新任务'),
        actions: [
          IconButton(onPressed: state.loadAll, icon: const Icon(Icons.sync_rounded), tooltip: '立即同步'),
        ],
      ),
      floatingActionButton: FloatingActionButton.extended(
        onPressed: _openCreate,
        icon: const Icon(Icons.add_rounded),
        label: const Text('新建任务'),
      ),
      body: RefreshIndicator(
        onRefresh: state.loadAll,
        child: ListView(
          padding: const EdgeInsets.only(top: 8, bottom: 96),
          children: [
            if (state.error != null)
              Padding(
                padding: const EdgeInsets.fromLTRB(16, 8, 16, 0),
                child: Text(state.error!, style: TextStyle(color: theme.colorScheme.error)),
              ),
            SectionCard(
              title: '自动刷新本页',
              trailing: StatusPill(status: state.autoRunning ? 'active' : 'paused'),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    state.autoRunning
                        ? '每 ${state.autoIntervalSec} 秒刷新，剩余 ${state.autoRemaining} 次'
                        : '按设定间隔拉取任务与下载状态，次数用完自动停止',
                    style: theme.textTheme.bodySmall,
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      Expanded(
                        child: TextField(
                          controller: _interval,
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(labelText: '间隔（秒）', isDense: true),
                        ),
                      ),
                      const SizedBox(width: 12),
                      Expanded(
                        child: TextField(
                          controller: _times,
                          keyboardType: TextInputType.number,
                          decoration: const InputDecoration(labelText: '次数', isDense: true),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Row(
                    children: [
                      FilledButton.tonal(
                        onPressed: state.autoRunning
                            ? state.stopAutoRefresh
                            : () => state.startAutoRefresh(
                                  intervalSec: (int.tryParse(_interval.text) ?? 60).clamp(10, 3600).toInt(),
                                  times: (int.tryParse(_times.text) ?? 10).clamp(1, 999).toInt(),
                                ),
                        child: Text(state.autoRunning ? '停止' : '开始'),
                      ),
                      const SizedBox(width: 12),
                      Text(
                        state.autoNextAt == null
                            ? ''
                            : '下次 ${state.autoNextAt!.toIso8601String().substring(11, 19)}',
                        style: theme.textTheme.bodySmall,
                      ),
                    ],
                  ),
                ],
              ),
            ),
            if (state.tasks.isEmpty)
              const EmptyHint(text: '还没有刷新任务。\n新建任务后服务端会按间隔自动搜索并下载新资源。'),
            for (final task in state.tasks)
              SectionCard(
                title: task.name,
                trailing: StatusPill(status: task.status),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text('关键词：${task.query}', style: theme.textTheme.bodyMedium),
                    const SizedBox(height: 4),
                    Text(
                      '每 ${(task.intervalSec / 60).round()} 分钟 · 已刷新 ${task.refreshCount}'
                      '${task.refreshLimit > 0 ? ' / ${task.refreshLimit}' : ''} 次'
                      '${task.nextRefreshAt != null ? ' · 下次 ${_time(task.nextRefreshAt!)}' : ''}',
                      style: theme.textTheme.bodySmall,
                    ),
                    const SizedBox(height: 12),
                    Wrap(
                      spacing: 8,
                      children: [
                        OutlinedButton.icon(
                          onPressed: () => state.refreshTask(task.id),
                          icon: const Icon(Icons.bolt_rounded, size: 18),
                          label: const Text('立即刷新'),
                        ),
                        TextButton(
                          onPressed: () => state.toggleTask(task),
                          child: Text(task.isActive ? '暂停' : '继续'),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
          ],
        ),
      ),
    );
  }

  String _time(DateTime value) => value.toIso8601String().substring(11, 16);
}
