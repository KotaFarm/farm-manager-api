import { isAudio, isAudioUri, isPdf, isPdfUri, isVideo, isVideoUri, voiceType } from '../../src/lib/media';

test('voice notes by type and by address; never taken for a video, though stored in the videos folder', () => {
  expect(isAudio({ mimeType: 'audio/mp4' })).toBe(true);
  expect(isAudio({ mimeType: 'video/mp4' })).toBe(false);
  expect(isVideo({ mimeType: 'video/mp4' })).toBe(true);
  expect(isAudioUri('idb:abc.weba')).toBe(true);
  expect(isAudioUri('https://api/v1/photos?p=f1%2Fvideos%2F2026-12%2Fa.m4a&e=1&s=x')).toBe(true);
  expect(isAudioUri('https://x/a.OGG')).toBe(true);
  expect(isAudioUri('file:///a.jpg')).toBe(false);
  expect(isVideoUri('https://api/v1/photos?p=f1%2Fvideos%2F2026-12%2Fa.m4a&e=1&s=x')).toBe(false);
  expect(isVideoUri('https://api/v1/photos?p=f1%2Fvideos%2F2026-12%2Fa.mp4&e=1&s=x')).toBe(true);
});

test('the API type and extension of a recording', () => {
  expect(voiceType('audio/webm;codecs=opus')).toEqual({ type: 'audio/webm', ext: 'weba' });
  expect(voiceType('audio/ogg')).toEqual({ type: 'audio/ogg', ext: 'ogg' });
  expect(voiceType('audio/aac')).toEqual({ type: 'audio/aac', ext: 'aac' });
  expect(voiceType('audio/mp4')).toEqual({ type: 'audio/mp4', ext: 'm4a' });
  expect(voiceType('')).toEqual({ type: 'audio/mp4', ext: 'm4a' });
  expect(voiceType(undefined)).toEqual({ type: 'audio/mp4', ext: 'm4a' });
  expect(voiceType(null)).toEqual({ type: 'audio/mp4', ext: 'm4a' });
});

test('PDF invoices by type and by address (also inside a signed link)', () => {
  expect(isPdf({ mimeType: 'application/pdf' })).toBe(true);
  expect(isPdf({ mimeType: 'image/jpeg' })).toBe(false);
  expect(isPdfUri('idb:bill-1.pdf')).toBe(true);
  expect(isPdfUri('https://api/v1/photos?p=f1%2Fexpenses%2Fa.PDF&e=1')).toBe(true);
  expect(isPdfUri('https://x/a.jpg')).toBe(false);
});
