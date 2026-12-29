import { strict as assert } from 'node:assert';
import {
  applyPhotoOrder,
  distinctPhotos,
  InvalidOfferPhotos,
  parsePhotoList,
  storedPhotos,
  validatePhotoCount,
} from './offer-photos';

const origin = 'https://kitchen.example';
const publicUrl = (p: string) => {
  if (p.startsWith('https://')) return p;
  return origin + (p.startsWith('/') ? p : '/uploads/' + p);
};
const samples = Array.from({ length: 10 }, (_, i) => '/uploads/test-' + i + '.jpg');

describe('ordered dish photos', () => {
  it('reads a legacy cover repeated as a full URL, filename or path only once', () => {
    const paths = storedPhotos({
      image: 'test-0.jpg', galleryImages: [publicUrl(samples[0]), samples[0], samples[1], '  '],
    }, publicUrl);
    assert.deepEqual(paths, ['test-0.jpg', samples[1]]);
  });

  it('promotes the first valid gallery photo in legacy data without a cover', () => {
    assert.deepEqual(storedPhotos({ galleryImages: samples.slice(1, 3) }, publicUrl), samples.slice(1, 3));
  });

  it('counts cover and gallery together and rejects an eleventh photo on write', () => {
    const tooMany = [...samples, '/uploads/extra.jpg'];
    assert.deepEqual(validatePhotoCount(distinctPhotos([...samples, samples[0]], publicUrl)), samples);
    assert.throws(() => validatePhotoCount(distinctPhotos(tooMany, publicUrl)), InvalidOfferPhotos);
    assert.deepEqual(storedPhotos({image: samples[0], galleryImages: tooMany}, publicUrl), samples);
  });

  it('accepts ten new images including the cover in the chef’s chosen order', () => {
    const tokens = samples.map((_, i) => 'upload:' + i).reverse();
    assert.deepEqual(applyPhotoOrder(tokens, [], samples, publicUrl), [...samples].reverse());
  });

  it('reorders, inserts, removes and clears atomically; retained URLs keep their stored form', () => {
    const current = ['test-0.jpg', samples[1], samples[2]];
    assert.deepEqual(applyPhotoOrder(
      [publicUrl(samples[2]), 'upload:0', publicUrl(samples[0])], current, [samples[3]], publicUrl,
    ), [samples[2], samples[3], 'test-0.jpg']);
    assert.deepEqual(applyPhotoOrder([], current, [], publicUrl), []);
  });

  it('rejects unknown URLs and duplicate or missing file references', () => {
    for (const order of [
      ['upload:1'], ['upload:0', 'upload:0'], ['upload:0', publicUrl(samples[3])],
      [publicUrl(samples[0]), publicUrl(samples[0]), 'upload:0'], [],
    ]) {
      assert.throws(() => applyPhotoOrder(order, [samples[0]], [samples[1]], publicUrl), InvalidOfferPhotos);
    }
  });

  it('validates the multipart order as an array of up to ten nonempty strings', () => {
    assert.deepEqual(parsePhotoList('[]'), []);
    assert.deepEqual(parsePhotoList(JSON.stringify(samples)), samples);
    for (const value of ['{}', 'invalid', '[null]', '["  "]', JSON.stringify([...samples, 'extra'])]) {
      assert.throws(() => parsePhotoList(value), InvalidOfferPhotos);
    }
  });
});
