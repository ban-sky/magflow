import 'package:dio/dio.dart';
import 'package:shared_preferences/shared_preferences.dart';

import 'models.dart';

class ApiException implements Exception {
  ApiException(this.message, {this.status});

  final String message;
  final int? status;

  @override
  String toString() => message;
}

class ApiClient {
  ApiClient._(this._dio, this._prefs);

  static const defaultBaseUrl = 'http://10.0.2.2:8080';
  static const _accessKey = 'magflow.access';
  static const _refreshKey = 'magflow.refresh';
  static const _baseKey = 'magflow.baseUrl';

  final Dio _dio;
  final SharedPreferences _prefs;
  String? _access;
  String? _refresh;

  static Future<ApiClient> create() async {
    final prefs = await SharedPreferences.getInstance();
    final dio = Dio(
      BaseOptions(
        baseUrl: prefs.getString(_baseKey) ?? defaultBaseUrl,
        connectTimeout: const Duration(seconds: 8),
        receiveTimeout: const Duration(seconds: 25),
        headers: const {'content-type': 'application/json'},
      ),
    );
    final client = ApiClient._(dio, prefs);
    client._access = prefs.getString(_accessKey);
    client._refresh = prefs.getString(_refreshKey);
    client._installInterceptors();
    return client;
  }

  String get baseUrl => _dio.options.baseUrl;
  String? get accessToken => _access;
  bool get hasSession => _access != null;

  Future<void> setBaseUrl(String url) async {
    final trimmed = url.trim().replaceAll(RegExp(r'/+$'), '');
    _dio.options.baseUrl = trimmed;
    await _prefs.setString(_baseKey, trimmed);
  }

  void _installInterceptors() {
    _dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          if (_access != null) {
            options.headers['authorization'] = 'Bearer $_access';
          }
          handler.next(options);
        },
        onError: (error, handler) async {
          final path = error.requestOptions.path;
          final unauthorized = error.response?.statusCode == 401;
          if (unauthorized && _refresh != null && !path.contains('/auth/')) {
            try {
              await _refreshTokens();
              final retry = error.requestOptions;
              retry.headers['authorization'] = 'Bearer $_access';
              final response = await _dio.fetch<dynamic>(retry);
              return handler.resolve(response);
            } catch (_) {
              await clearSession();
            }
          }
          handler.next(error);
        },
      ),
    );
  }

  Future<void> _refreshTokens() async {
    final response = await _dio.post<dynamic>(
      '/api/v1/auth/refresh',
      data: {'refreshToken': _refresh},
    );
    await _storeTokens(_asMap(response.data));
  }

  Future<void> _storeTokens(Map<String, dynamic> data) async {
    _access = data['accessToken'] as String?;
    _refresh = data['refreshToken'] as String?;
    if (_access != null) await _prefs.setString(_accessKey, _access!);
    if (_refresh != null) await _prefs.setString(_refreshKey, _refresh!);
  }

  Future<void> clearSession() async {
    _access = null;
    _refresh = null;
    await _prefs.remove(_accessKey);
    await _prefs.remove(_refreshKey);
  }

  Future<User> login(String username, String password) async {
    try {
      final response = await _dio.post<dynamic>(
        '/api/v1/auth/login',
        data: {'username': username, 'password': password},
      );
      await _storeTokens(_asMap(response.data));
      return await me();
    } catch (error) {
      _fail(error);
    }
  }

  Future<User> register(String username, String password, String displayName) async {
    try {
      final response = await _dio.post<dynamic>(
        '/api/v1/auth/register',
        data: {'username': username, 'password': password, 'displayName': displayName},
      );
      await _storeTokens(_asMap(response.data));
      return await me();
    } catch (error) {
      _fail(error);
    }
  }

  Future<User> me() async {
    try {
      final response = await _dio.get<dynamic>('/api/v1/auth/me');
      return User.fromJson(_asMap(response.data));
    } catch (error) {
      _fail(error);
    }
  }

  Future<void> logout() async {
    try {
      if (_refresh != null) {
        await _dio.post<dynamic>('/api/v1/auth/logout', data: {'refreshToken': _refresh});
      }
    } catch (_) {
      // 网络失败也要清掉本地会话
    } finally {
      await clearSession();
    }
  }

  Future<List<TaskItem>> tasks() async {
    try {
      final response = await _dio.get<dynamic>('/api/v1/tasks');
      return _items(response.data).map(TaskItem.fromJson).toList();
    } catch (error) {
      _fail(error);
    }
  }

  Future<void> refreshTask(String id) async {
    try {
      await _dio.post<dynamic>('/api/v1/tasks/$id/refresh');
    } catch (error) {
      _fail(error);
    }
  }

  Future<void> setTaskStatus(String id, String status) async {
    try {
      await _dio.patch<dynamic>('/api/v1/tasks/$id', data: {'status': status});
    } catch (error) {
      _fail(error);
    }
  }

  Future<void> createTask({
    required String name,
    required String query,
    required int intervalSec,
    required List<String> siteIds,
    bool autoDownload = true,
    int downloadLimit = 5,
  }) async {
    try {
      await _dio.post<dynamic>('/api/v1/tasks', data: {
        'name': name,
        'query': query,
        'intervalSec': intervalSec,
        'siteIds': siteIds,
        'autoDownload': autoDownload,
        'downloadLimit': downloadLimit,
      });
    } catch (error) {
      _fail(error);
    }
  }

  Future<List<DownloadItem>> downloads() async {
    try {
      final response = await _dio.get<dynamic>('/api/v1/downloads', queryParameters: {'limit': 50});
      return _items(response.data).map(DownloadItem.fromJson).toList();
    } catch (error) {
      _fail(error);
    }
  }

  Future<List<SiteItem>> sites() async {
    try {
      final response = await _dio.get<dynamic>('/api/v1/sites');
      return _items(response.data).map(SiteItem.fromJson).toList();
    } catch (error) {
      _fail(error);
    }
  }

  static Map<String, dynamic> _asMap(dynamic data) {
    if (data is Map<String, dynamic>) return data;
    if (data is Map) return Map<String, dynamic>.from(data);
    return const {};
  }

  static List<Map<String, dynamic>> _items(dynamic data) {
    final map = _asMap(data);
    final items = map['items'];
    if (items is List) {
      return items.whereType<Map>().map((e) => Map<String, dynamic>.from(e)).toList();
    }
    return const [];
  }

  static Never _fail(Object error) {
    if (error is DioException) {
      final data = error.response?.data;
      if (data is Map) {
        final serverError = data['error'];
        if (serverError is Map && serverError['message'] != null) {
          throw ApiException('${serverError['message']}', status: error.response?.statusCode);
        }
      }
      if (error.type == DioExceptionType.connectionTimeout ||
          error.type == DioExceptionType.connectionError ||
          error.type == DioExceptionType.receiveTimeout) {
        throw ApiException('无法连接服务器，请检查地址与网络');
      }
      throw ApiException(
        '请求失败${error.response?.statusCode != null ? '（${error.response!.statusCode}）' : ''}',
        status: error.response?.statusCode,
      );
    }
    if (error is ApiException) throw error;
    throw ApiException('$error');
  }
}
