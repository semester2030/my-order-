import '../config/env.dart';

String? vendorMediaUrl(String? value) {
  final path = value?.trim() ?? '';
  if (path.isEmpty) return null;
  final uri = Uri.tryParse(path);
  if (uri == null) return null;
  if ((uri.scheme == 'https' || uri.scheme == 'http') && uri.host.isNotEmpty) return uri.toString();
  if (uri.hasScheme || uri.hasAuthority) return null;
  return Uri.parse(Env.apiBaseUrl).resolve(path.startsWith('/') ? path : '/uploads/$path').toString();
}
