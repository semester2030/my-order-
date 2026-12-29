import 'dart:convert';

import 'package:customer_app/core/storage/local_storage.dart';

/// مسودة حجز مستقلة تخص الحساب، وتُحفظ قبل أول إرسال.
class BookingAttempt {
  BookingAttempt(this.storage);

  final LocalStorage storage;

  String _keyName(String accountId, String intent) =>
      'booking_attempt_${accountId}_$intent';

  String _draftName(String accountId, String intent) =>
      'booking_draft_${accountId}_$intent';

  Future<String> keyFor({
    required String accountId,
    required String intent,
  }) async {
    final storageKey = _keyName(accountId, intent);
    final existing = await storage.getString(storageKey);
    if (existing != null && existing.isNotEmpty) return existing;
    final created = 'book-${DateTime.now().microsecondsSinceEpoch}';
    await storage.saveString(storageKey, created);
    return created;
  }

  Future<void> saveDraft({
    required String accountId,
    required String intent,
    required Map<String, dynamic> draft,
  }) async {
    await keyFor(accountId: accountId, intent: intent);
    await storage.saveString(_draftName(accountId, intent), jsonEncode(draft));
  }

  Future<Map<String, dynamic>?> readDraft({
    required String accountId,
    required String intent,
  }) async {
    final raw = await storage.getString(_draftName(accountId, intent));
    if (raw == null || raw.isEmpty) return null;
    final decoded = jsonDecode(raw);
    if (decoded is Map<String, dynamic>) return decoded;
    if (decoded is Map) return Map<String, dynamic>.from(decoded);
    return null;
  }

  Future<void> clear({
    required String accountId,
    required String intent,
  }) async {
    await storage.remove(_keyName(accountId, intent));
    await storage.remove(_draftName(accountId, intent));
  }
}
