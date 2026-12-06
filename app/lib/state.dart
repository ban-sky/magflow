import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/widgets.dart';

import 'api.dart';
import 'models.dart';

class AppScope extends InheritedNotifier<AppState> {
  const AppScope({super.key, required AppState state, required super.child})
      : super(notifier: state);

  static AppState of(BuildContext context) {
    final scope = context.dependOnInheritedWidgetOfExactType<AppScope>();
    assert(scope != null, 'AppScope 未挂载');
    return scope!.notifier!;
  }
}

class AppState extends ChangeNotifier {
  AppState(this.api);

  final ApiClient api;

  User? user;
  bool ready = false;
  bool busy = false;
  String? error;

  List<TaskItem> tasks = const [];
  List<DownloadItem> downloads = const [];
  List<SiteItem> sites = const [];
  final List<String> events = [];

  int autoIntervalSec = 60;
  int autoRemaining = 0;
  DateTime? autoNextAt;
  Timer? _autoTimer;

  WebSocket? _socket;
  Timer? _reconnect;
  bool _disposed = false;

  bool get signedIn => user != null;
  bool get autoRunning => _autoTimer != null;

  Future<void> boot() async {
    if (api.hasSession) {
      try {
        user = await api.me();
      } catch (_) {
        await api.clearSession();
      }
    }
    ready = true;
    _notify();
    if (user != null) {
      unawaited(loadAll());
      unawaited(connectEvents());
    }
  }

  Future<void> signIn(String username, String password) async {
    busy = true;
    error = null;
    _notify();
    try {
      user = await api.login(username, password);
      await loadAll();
      await connectEvents();
    } on ApiException catch (e) {
      error = e.message;
    } finally {
      busy = false;
      _notify();
    }
  }

  Future<void> register(String username, String password, String displayName) async {
    busy = true;
    error = null;
    _notify();
    try {
      user = await api.register(username, password, displayName);
      await loadAll();
      await connectEvents();
    } on ApiException catch (e) {
      error = e.message;
    } finally {
      busy = false;
      _notify();
    }
  }

  Future<void> signOut() async {
    stopAutoRefresh();
    _socket?.close();
    _socket = null;
    _reconnect?.cancel();
    await api.logout();
    user = null;
    tasks = const [];
    downloads = const [];
    sites = const [];
    events.clear();
    _notify();
  }

  Future<void> loadAll() async {
    if (user == null) return;
    try {
      tasks = await api.tasks();
      downloads = await api.downloads();
      sites = await api.sites();
      error = null;
    } on ApiException catch (e) {
      error = e.message;
    }
    _notify();
  }

  Future<void> refreshTask(String id) async {
    try {
      await api.refreshTask(id);
      await loadAll();
    } on ApiException catch (e) {
      error = e.message;
      _notify();
    }
  }

  Future<void> toggleTask(TaskItem task) async {
    try {
      await api.setTaskStatus(task.id, task.isActive ? 'paused' : 'active');
      await loadAll();
    } on ApiException catch (e) {
      error = e.message;
      _notify();
    }
  }

  Future<bool> createTask({
    required String name,
    required String query,
    required int intervalSec,
    required List<String> siteIds,
  }) async {
    try {
      await api.createTask(
        name: name,
        query: query,
        intervalSec: intervalSec,
        siteIds: siteIds,
      );
      await loadAll();
      return true;
    } on ApiException catch (e) {
      error = e.message;
      _notify();
      return false;
    }
  }

  void startAutoRefresh({required int intervalSec, required int times}) {
    stopAutoRefresh();
    autoIntervalSec = intervalSec;
    autoRemaining = times;
    autoNextAt = DateTime.now().add(Duration(seconds: intervalSec));
    _autoTimer = Timer.periodic(Duration(seconds: intervalSec), (_) async {
      if (autoRemaining > 0) autoRemaining -= 1;
      autoNextAt = autoRemaining > 0 ? DateTime.now().add(Duration(seconds: intervalSec)) : null;
      await loadAll();
      if (autoRemaining <= 0) stopAutoRefresh();
      _notify();
    });
    _notify();
  }

  void stopAutoRefresh() {
    _autoTimer?.cancel();
    _autoTimer = null;
    autoNextAt = null;
    _notify();
  }

  Future<void> connectEvents() async {
    final token = api.accessToken;
    if (token == null) return;
    try {
      _socket = await WebSocket.connect(eventsUrl(token));
      _socket!.listen(
        (message) {
          try {
            final data = jsonDecode('$message');
            if (data is Map && data['title'] != null) {
              showEvent('${data['title']}${data['body'] != null ? '：${data['body']}' : ''}');
            }
          } catch (_) {
            showEvent('$message');
          }
        },
        onDone: _scheduleReconnect,
        onError: (_) => _scheduleReconnect,
        cancelOnError: true,
      );
    } catch (_) {
      _scheduleReconnect();
    }
  }

  String eventsUrl(String token) {
    final ws = api.baseUrl.replaceFirst(RegExp('^http'), 'ws');
    return '$ws/api/v1/events?token=${Uri.encodeQueryComponent(token)}';
  }

  void showEvent(String text) {
    events.insert(0, '${DateTime.now().toIso8601String().substring(11, 19)}  $text');
    if (events.length > 100) events.removeLast();
    _notify();
  }

  void _scheduleReconnect() {
    if (_disposed || user == null) return;
    _reconnect?.cancel();
    _reconnect = Timer(const Duration(seconds: 5), () => unawaited(connectEvents()));
  }

  void clearError() {
    error = null;
    _notify();
  }

  void _notify() {
    if (!_disposed) notifyListeners();
  }

  @override
  void dispose() {
    _disposed = true;
    stopAutoRefresh();
    _socket?.close();
    _reconnect?.cancel();
    super.dispose();
  }
}
