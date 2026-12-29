// MenuItem.image is the cover; galleryImages contains the remaining photos in display order.
export const MAX_OFFER_PHOTOS = 10;
type PhotoUrl = (raw: string) => string | null;

export class InvalidOfferPhotos extends Error {}

export function distinctPhotos(raw: unknown[], publicUrl: PhotoUrl): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of raw) {
    if (typeof value !== 'string' || !value.trim()) continue;
    const path = value.trim();
    const key = publicUrl(path);
    if (key && !seen.has(key)) {
      seen.add(key);
      result.push(path);
    }
  }
  return result;
}

export function storedPhotos(item: {image?: string | null; galleryImages?: string[] | null}, publicUrl: PhotoUrl) {
  const gallery = Array.isArray(item.galleryImages) ? item.galleryImages : [];
  return distinctPhotos([item.image, ...gallery], publicUrl).slice(0, MAX_OFFER_PHOTOS);
}

export function validatePhotoCount(photos: string[]) {
  if (photos.length > MAX_OFFER_PHOTOS) {
    throw new InvalidOfferPhotos('الحد الأقصى عشر صور للطبق شاملة الغلاف');
  }
  return photos;
}

export function parsePhotoList(value: unknown): string[] {
  let list: unknown;
  try {
    list = JSON.parse(typeof value === 'string' ? value : '');
  } catch {
    throw new InvalidOfferPhotos('ترتيب الصور غير صالح');
  }
  if (!Array.isArray(list) || !list.every((entry) => typeof entry === 'string' && entry.trim())) {
    throw new InvalidOfferPhotos('ترتيب الصور غير صالح');
  }
  return validatePhotoCount(list);
}

// A chef can keep/reorder the dish's existing photos and insert files from this request.
// Retain the original storage paths when a client sends absolute display URLs.
export function applyPhotoOrder(order: string[], current: string[], uploads: string[], publicUrl: PhotoUrl) {
  validatePhotoCount(order);
  const retained = new Map(current.map((path) => [publicUrl(path), path]));
  const usedUploads = new Set<number>();
  const requested = order.map((entry) => {
    const match = /^upload:(0|[1-9]\d*)$/.exec(entry);
    if (match) {
      const index = Number(match[1]);
      if (index >= uploads.length || usedUploads.has(index)) {
        throw new InvalidOfferPhotos('تحديد ملف الصورة الجديدة غير صالح');
      }
      usedUploads.add(index);
      return uploads[index];
    }
    const existing = retained.get(entry);
    if (!existing) throw new InvalidOfferPhotos('إحدى الصور لم تعد موجودة في هذا الطبق');
    return existing;
  });
  if (usedUploads.size !== uploads.length || distinctPhotos(requested, publicUrl).length !== requested.length) {
    throw new InvalidOfferPhotos('يجب أن يظهر كل ملف مرة واحدة في ترتيب الصور');
  }
  return requested;
}
