/// DTO لعرض المناسبة — متوافق مع API الباك اند.
class EventOfferDto {
  const EventOfferDto({
    required this.id,
    required this.serviceType,
    required this.eventType,
    this.title,
    this.description,
    this.pricePerPerson,
    this.priceTotal,
    this.minGuests = 1,
    this.maxGuests,
    this.isActive = true,
    this.image,
    this.galleryImages = const [],
    this.clipPlaybackUrl,
    this.clipThumbnailUrl,
    this.createdAt,
    this.updatedAt,
  });

  final String id;
  final String serviceType; // buffet, desserts, drinks, staff
  final String eventType; // wedding, graduation, henna, engagement, other
  final String? title;
  final String? description;
  final double? pricePerPerson;
  final double? priceTotal;
  final int minGuests;
  final int? maxGuests;
  final bool isActive;
  final String? image;
  final List<String> galleryImages;
  final String? clipPlaybackUrl;
  final String? clipThumbnailUrl;
  final String? createdAt;
  final String? updatedAt;

  Map<String, dynamic> toMediaMap() {
    return <String, dynamic>{
      'id': id,
      'name': title ?? 'الباقة',
      'title': title,
      'image': image,
      'galleryImages': galleryImages,
      'clipPlaybackUrl': clipPlaybackUrl,
      'clipThumbnailUrl': clipThumbnailUrl,
    };
  }

  factory EventOfferDto.fromJson(Map<String, dynamic> json) {
    final gallery = json['galleryImages'] ?? json['gallery_images'];
    return EventOfferDto(
      id: json['id'] as String? ?? '',
      serviceType: json['serviceType'] as String? ?? json['service_type'] as String? ?? '',
      eventType: json['eventType'] as String? ?? json['event_type'] as String? ?? '',
      title: json['title'] as String?,
      description: json['description'] as String?,
      pricePerPerson: double.tryParse('${json['pricePerPerson'] ?? ''}') ??
          double.tryParse('${json['price_per_person'] ?? ''}'),
      priceTotal: double.tryParse('${json['priceTotal'] ?? ''}') ??
          double.tryParse('${json['price_total'] ?? ''}'),
      minGuests: json['minGuests'] as int? ?? json['min_guests'] as int? ?? 1,
      maxGuests: json['maxGuests'] as int? ?? json['max_guests'] as int?,
      isActive: json['isActive'] as bool? ?? json['is_active'] as bool? ?? true,
      image: json['image'] as String?,
      galleryImages: gallery is List
          ? gallery.whereType<String>().where((value) => value.trim().isNotEmpty).toList()
          : const [],
      clipPlaybackUrl: json['clipPlaybackUrl'] as String? ?? json['clip_playback_url'] as String?,
      clipThumbnailUrl: json['clipThumbnailUrl'] as String? ?? json['clip_thumbnail_url'] as String?,
      createdAt: json['createdAt'] as String? ?? json['created_at'] as String?,
      updatedAt: json['updatedAt'] as String? ?? json['updated_at'] as String?,
    );
  }

  Map<String, dynamic> toJson() {
    return <String, dynamic>{
      'serviceType': serviceType,
      'eventType': eventType,
      'title': title,
      'description': description,
      'pricePerPerson': pricePerPerson,
      'priceTotal': priceTotal,
      'minGuests': minGuests,
      'maxGuests': maxGuests,
      'isActive': isActive,
    };
  }
}
