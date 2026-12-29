import 'dart:convert';
import 'dart:io';
import 'dart:ui' as ui;

import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:image_picker/image_picker.dart';

import 'package:vendor_app/core/di/providers.dart';

const int maxOfferPhotos = 10;

List<String> offerPhotoUrls(Map<String, dynamic> offer) {
  final urls = <String>{};
  final gallery = offer['galleryImages'];
  for (final value in [offer['image'], if (gallery is List) ...gallery]) {
    if (value is String && value.trim().isNotEmpty) urls.add(value.trim());
  }
  return urls.toList();
}

class _Photo {
  const _Photo.remote(this.url) : picked = null;
  const _Photo.local(XFile file) : url = null, picked = file;

  final String? url;
  final XFile? picked;
}

class OfferMediaEditorScreen extends ConsumerStatefulWidget {
  const OfferMediaEditorScreen({
    super.key,
    required this.offer,
    this.mediaPath,
    this.title,
  });

  final Map<String, dynamic> offer;
  final String? mediaPath;
  final String? title;

  @override
  ConsumerState<OfferMediaEditorScreen> createState() => _OfferMediaEditorState();
}

class _OfferMediaEditorState extends ConsumerState<OfferMediaEditorScreen> {
  final _picker = ImagePicker();
  late final List<String> _initial;
  late final List<_Photo> _photos;
  XFile? _clip;
  bool _clearClip = false;
  bool _picking = false;
  bool _saving = false;
  bool _conflict = false;
  String? _notice;
  double? _progress;

  @override
  void initState() {
    super.initState();
    _initial = offerPhotoUrls(widget.offer);
    _photos = _initial.map(_Photo.remote).toList();
  }

  bool get _blocked => _saving || _picking || _conflict;
  bool get _photosChanged =>
      !listEquals<String?>(_initial, _photos.map((photo) => photo.url).toList());

  Future<void> _choosePhotos() async {
    if (_blocked) return;
    final remaining = maxOfferPhotos - _photos.length;
    if (remaining <= 0) return;
    setState(() {
      _picking = true;
      _notice = null;
    });
    try {
      final List<XFile> picked;
      if (remaining == 1) {
        final last = await _picker.pickImage(
          source: ImageSource.gallery, maxWidth: 2400, maxHeight: 2400, imageQuality: 92,
        );
        picked = [if (last != null) last];
      } else {
        picked = await _picker.pickMultiImage(
          limit: remaining, maxWidth: 2400, maxHeight: 2400, imageQuality: 92,
        );
      }
      if (!mounted || picked.isEmpty) return;
      final paths = _photos.map((p) => p.picked?.path).whereType<String>().toSet();
      final fresh = picked.where((p) => paths.add(p.path)).toList();
      setState(() {
        _photos.addAll(fresh.take(remaining).map(_Photo.local));
        if (fresh.length > remaining) _notice = 'أُضيفت الصور المتاحة حتى حد العشر.';
      });
    } catch (_) {
      if (mounted) setState(() => _notice = 'تعذّر فتح الصور. تحقّق من صلاحية الوصول وأعد المحاولة.');
    } finally {
      if (mounted) setState(() => _picking = false);
    }
  }

  Future<void> _chooseClip() async {
    if (_blocked) return;
    setState(() {
      _picking = true;
      _notice = null;
    });
    try {
      final clip = await _picker.pickVideo(source: ImageSource.gallery);
      if (mounted && clip != null) setState(() => _clip = clip);
    } catch (_) {
      if (mounted) setState(() => _notice = 'تعذّر فتح المقاطع.');
    } finally {
      if (mounted) setState(() => _picking = false);
    }
  }

  Future<MultipartFile> _imagePart(XFile file) async {
    final size = await file.length();
    if (size == 0) throw const FormatException('ملف الصورة فارغ.');
    final header = await file.openRead(0, size < 12 ? size : 12).expand((b) => b).toList();
    String? type;
    if (header.length >= 3 && listEquals(header.sublist(0, 3), [255, 216, 255])) {
      type = 'jpeg';
    } else if (header.length >= 8 &&
        listEquals(header.sublist(0, 8), [137, 80, 78, 71, 13, 10, 26, 10])) {
      type = 'png';
    } else if (header.length >= 12 &&
        ascii.decode(header.sublist(0, 4), allowInvalid: true) == 'RIFF' &&
        ascii.decode(header.sublist(8, 12), allowInvalid: true) == 'WEBP') {
      type = 'webp';
    }
    final stem = file.name.replaceFirst(RegExp(r'\.[^.]*$'), '');
    if (type != null) {
      return MultipartFile.fromStream(
        () => file.openRead(), size,
        filename: '$stem.${type == 'jpeg' ? 'jpg' : type}',
        contentType: DioMediaType('image', type),
      );
    }
    // Photos can return a HEIC file on iOS. Decode through the platform codec
    // and export PNG for the upload formats accepted by the existing server.
    final codec = await ui.instantiateImageCodec(
      await file.readAsBytes(),
      targetWidth: 2048,
      allowUpscaling: false,
    );
    try {
      final frame = await codec.getNextFrame();
      try {
        final bytes = await frame.image.toByteData(format: ui.ImageByteFormat.png);
        if (bytes == null) throw const FormatException('تعذّر تحويل الصورة. اختر صورة JPEG أو PNG.');
        return MultipartFile.fromBytes(
          bytes.buffer.asUint8List(bytes.offsetInBytes, bytes.lengthInBytes),
          filename: '$stem.png', contentType: DioMediaType('image', 'png'),
        );
      } finally {
        frame.image.dispose();
      }
    } finally {
      codec.dispose();
    }
  }

  Future<MultipartFile> _clipPart(XFile file) async {
    final mime = file.mimeType;
    final name = file.name.toLowerCase();
    final String type;
    if (mime != null && mime.startsWith('video/')) {
      type = mime;
    } else if (name.endsWith('.mov') || name.endsWith('.qt')) {
      type = 'video/quicktime';
    } else if (name.endsWith('.webm')) {
      type = 'video/webm';
    } else if (name.endsWith('.mp4') || name.endsWith('.m4v')) {
      type = 'video/mp4';
    } else if (name.endsWith('.3gp')) {
      type = 'video/3gpp';
    } else {
      throw const FormatException('تعذّر تحديد صيغة المقطع. اختر مقطع MP4 أو MOV.');
    }
    return MultipartFile.fromStream(
      () => file.openRead(), await file.length(), filename: file.name,
      contentType: DioMediaType.parse(type),
    );
  }

  Future<void> _save() async {
    if (_blocked || (!_photosChanged && _clip == null && !_clearClip) ||
        (_photosChanged && _photos.length > maxOfferPhotos)) {
      return;
    }
    setState(() {
      _saving = true;
      _progress = null;
      _notice = null;
    });
    try {
      final form = FormData();
      if (_photosChanged) {
        final order = <String>[];
        var upload = 0;
        for (final photo in _photos) {
          if (photo.url != null) {
            order.add(photo.url!);
          } else {
            form.files.add(MapEntry('gallery', await _imagePart(photo.picked!)));
            order.add('upload:${upload++}');
          }
        }
        form.fields.add(MapEntry('photoOrder', jsonEncode(order)));
        form.fields.add(MapEntry('expectedPhotos', jsonEncode(_initial)));
      }
      if (_clip != null) form.files.add(MapEntry('clip', await _clipPart(_clip!)));
      if (_clearClip) form.fields.add(const MapEntry('clearClip', '1'));
      if (!mounted) return;
      await ref.read(apiClientProvider).post(
        widget.mediaPath ?? '/kitchen-experience/vendor/offers/${widget.offer['id']}/media',
        data: form,
        options: Options(
          contentType: 'multipart/form-data',
          sendTimeout: const Duration(minutes: 10),
        ),
        onSendProgress: (sent, total) {
          if (mounted && total > 0) setState(() => _progress = (sent / total).clamp(0, 1).toDouble());
        },
      );
      if (mounted) Navigator.of(context).pop(true);
    } on DioException catch (e) {
      if (!mounted) return;
      final data = e.response?.data;
      final serverMessage = data is Map ? data['message'] : null;
      setState(() {
        _conflict = e.response?.statusCode == 409;
        _notice = _conflict
            ? 'تغيّرت صور الطبق منذ فتحها. حدّث القائمة ثم افتح الصور مجددًا.'
            : serverMessage is String ? serverMessage : 'تعذّر حفظ الوسائط. يمكنك إعادة المحاولة.';
      });
    } on FormatException catch (e) {
      if (mounted) setState(() => _notice = e.message);
    } catch (_) {
      if (mounted) setState(() => _notice = 'تعذّر تجهيز الوسائط. تحقّق من الملف وأعد المحاولة.');
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  Widget _thumb(_Photo photo) {
    final Widget thumb;
    Widget failed(BuildContext c, Object e, StackTrace? s) =>
        const Center(child: Icon(Icons.broken_image_outlined));
    if (photo.url != null || kIsWeb) {
      thumb = Image.network(photo.url ?? photo.picked!.path,
          fit: BoxFit.cover, errorBuilder: failed);
    } else {
      thumb = Image.file(File(photo.picked!.path),
          cacheWidth: 144, fit: BoxFit.cover, errorBuilder: failed);
    }
    return ClipRRect(borderRadius: BorderRadius.circular(8), child: SizedBox.square(dimension: 52, child: thumb));
  }

  void _changePhoto(int index, String action) {
    setState(() {
      final entry = _photos.removeAt(index);
      if (action == 'up') _photos.insert(index - 1, entry);
      if (action == 'down') _photos.insert(index + 1, entry);
    });
  }

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !_saving,
      child: Scaffold(
        appBar: AppBar(title: Text(widget.title ?? 'وسائط ${widget.offer['name'] ?? 'الطبق'}')),
        body: SafeArea(
          child: ListView(padding: const EdgeInsets.all(16), children: [
            Text('${widget.mediaPath == null ? 'صور الطبق' : 'صور الباقة'} · ${_photos.length}/$maxOfferPhotos', style: Theme.of(context).textTheme.titleMedium),
            const Text('الصورة الأولى هي الغلاف. يظهر ترتيب الصور نفسه للعميل.'),
            for (var index = 0; index < _photos.length; index++)
              ListTile(
                contentPadding: EdgeInsets.zero,
                leading: _thumb(_photos[index]),
                title: Text(index == 0 ? '١ · الغلاف' : 'الصورة ${index + 1}'),
                trailing: PopupMenuButton<String>(
                  enabled: !_blocked,
                  tooltip: 'خيارات الصورة ${index + 1}',
                  onSelected: (value) => _changePhoto(index, value),
                  itemBuilder: (_) => [
                    if (index > 0) const PopupMenuItem(value: 'up', child: Text('تقديم الصورة')),
                    if (index + 1 < _photos.length) const PopupMenuItem(value: 'down', child: Text('تأخير الصورة')),
                    const PopupMenuItem(value: 'remove', child: Text('إزالة الصورة')),
                  ],
                ),
              ),
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: _blocked || _photos.length >= maxOfferPhotos ? null : _choosePhotos,
              icon: const Icon(Icons.add_photo_alternate_outlined), label: const Text('إضافة صور'),
            ),
            const SizedBox(height: 16),
            OutlinedButton.icon(
              onPressed: _blocked ? null : _chooseClip, icon: const Icon(Icons.video_library_outlined),
              label: Text(_clip == null ? 'اختيار مقطع' : 'تغيير المقطع المختار'),
            ),
            if (_clip != null)
              ListTile(
                contentPadding: EdgeInsets.zero, title: Text(_clip!.name, maxLines: 1, overflow: TextOverflow.ellipsis),
                trailing: IconButton(tooltip: 'إلغاء اختيار المقطع', icon: const Icon(Icons.close),
                    onPressed: _blocked ? null : () => setState(() => _clip = null)),
              ),
            if (widget.offer['clipPlaybackUrl'] is String &&
                (widget.offer['clipPlaybackUrl'] as String).isNotEmpty &&
                _clip == null)
              TextButton(
                onPressed: _blocked
                    ? null
                    : () => setState(() => _clearClip = !_clearClip),
                child: Text(_clearClip ? 'سيُحذف المقطع عند الحفظ' : 'حذف المقطع الحالي'),
              ),
            if (_notice != null) Padding(padding: const EdgeInsets.symmetric(vertical: 12), child: Text(_notice!)),
            if (_saving) LinearProgressIndicator(value: _progress),
            const SizedBox(height: 12),
            if (_conflict)
              FilledButton(onPressed: () => Navigator.of(context).pop(true), child: const Text('تحديث قائمة العروض'))
            else
              FilledButton(
                onPressed: _blocked || (!_photosChanged && _clip == null && !_clearClip) ||
                    (_photosChanged && _photos.length > maxOfferPhotos) ? null : _save,
                child: Text(_saving ? 'جارٍ الحفظ…' : 'حفظ الوسائط'),
              ),
          ]),
        ),
      ),
    );
  }
}
