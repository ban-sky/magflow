class User {
  const User({
    required this.id,
    required this.username,
    required this.displayName,
    required this.role,
    required this.disabled,
  });

  final String id;
  final String username;
  final String displayName;
  final String role;
  final bool disabled;

  bool get isAdmin => role == 'admin';

  factory User.fromJson(Map<String, dynamic> json) => User(
        id: '${json['id'] ?? ''}',
        username: '${json['username'] ?? ''}',
        displayName: '${json['displayName'] ?? json['username'] ?? ''}',
        role: '${json['role'] ?? 'member'}',
        disabled: json['disabled'] == true,
      );
}

class TaskItem {
  const TaskItem({
    required this.id,
    required this.name,
    required this.query,
    required this.status,
    required this.intervalSec,
    required this.refreshCount,
    required this.refreshLimit,
    required this.lastRefreshAt,
    required this.nextRefreshAt,
    required this.autoDownload,
    required this.siteIds,
    required this.storageId,
  });

  final String id;
  final String name;
  final String query;
  final String status;
  final int intervalSec;
  final int refreshCount;
  final int refreshLimit;
  final DateTime? lastRefreshAt;
  final DateTime? nextRefreshAt;
  final bool autoDownload;
  final List<String> siteIds;
  final String? storageId;

  bool get isActive => status == 'active';

  factory TaskItem.fromJson(Map<String, dynamic> json) => TaskItem(
        id: '${json['id'] ?? ''}',
        name: '${json['name'] ?? ''}',
        query: '${json['query'] ?? ''}',
        status: '${json['status'] ?? 'active'}',
        intervalSec: _int(json['intervalSec'], 3600),
        refreshCount: _int(json['refreshCount'], 0),
        refreshLimit: _int(json['refreshLimit'], 0),
        lastRefreshAt: _date(json['lastRefreshAt']),
        nextRefreshAt: _date(json['nextRefreshAt']),
        autoDownload: json['autoDownload'] == true,
        siteIds: (json['siteIds'] as List<dynamic>? ?? const []).map((e) => '$e').toList(),
        storageId: json['storageId'] as String?,
      );
}

class DownloadItem {
  const DownloadItem({
    required this.id,
    required this.title,
    required this.status,
    required this.progress,
    required this.taskName,
    required this.remotePath,
    required this.error,
  });

  final String id;
  final String title;
  final String status;
  final double progress;
  final String taskName;
  final String? remotePath;
  final String? error;

  factory DownloadItem.fromJson(Map<String, dynamic> json) => DownloadItem(
        id: '${json['id'] ?? ''}',
        title: '${json['title'] ?? ''}',
        status: '${json['status'] ?? 'queued'}',
        progress: (json['progress'] as num?)?.toDouble() ?? 0,
        taskName: '${json['taskName'] ?? ''}',
        remotePath: json['remotePath'] as String?,
        error: json['error'] as String?,
      );
}

class SiteItem {
  const SiteItem({required this.id, required this.name, required this.kind});

  final String id;
  final String name;
  final String kind;

  factory SiteItem.fromJson(Map<String, dynamic> json) => SiteItem(
        id: '${json['id'] ?? ''}',
        name: '${json['name'] ?? ''}',
        kind: '${json['kind'] ?? 'torznab'}',
      );
}

int _int(dynamic value, int fallback) {
  if (value is int) return value;
  if (value is num) return value.toInt();
  return int.tryParse('$value') ?? fallback;
}

DateTime? _date(dynamic value) => value is String ? DateTime.tryParse(value)?.toLocal() : null;
