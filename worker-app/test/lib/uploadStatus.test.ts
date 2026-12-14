import { act, renderHook } from '@testing-library/react-native';
import { SENT_SHOW_MS, forgetUploads, noteSent, outboxChanged, photoUpload, recentlySent, resetUploads, setPhotoUpload, useUploadNews } from '../../src/lib/uploadStatus';

beforeEach(() => resetUploads());

test('keeps what each photo is doing until told otherwise', () => {
  setPhotoUpload('a', { state: 'sending', progress: 0.3 });
  setPhotoUpload('b', { state: 'failed' });
  expect(photoUpload('a')).toEqual({ state: 'sending', progress: 0.3 });
  setPhotoUpload('a', null);
  expect(photoUpload('a')).toBeUndefined();
  forgetUploads(['b']);
  expect(photoUpload('b')).toBeUndefined();
});

test('sent entries show for a while, per sign-in', () => {
  noteSent({ clientId: 'x', by: 'owner:1', label: 'Photo update', photos: 3 }, 1000);
  noteSent({ clientId: 'y', by: 'w1', label: 'Weeding', photos: 1 }, 2000);
  expect(recentlySent('owner:1', 2000).map((s) => s.clientId)).toEqual(['x']);
  expect(recentlySent(undefined, 2000)).toHaveLength(2);
  expect(recentlySent(undefined, 1000 + SENT_SHOW_MS)).toHaveLength(1);
  // An old one is dropped when the next arrives.
  noteSent({ clientId: 'z', label: 'Harvest', photos: 1 }, 3000 + SENT_SHOW_MS);
  expect(recentlySent(undefined, 3000 + SENT_SHOW_MS).map((s) => s.clientId)).toEqual(['z']);
});

test('screens re-render on news', async () => {
  const { result, unmount } = await renderHook(() => useUploadNews());
  const first = result.current;
  await act(async () => outboxChanged());
  expect(result.current).toBeGreaterThan(first);
  await unmount();
});
