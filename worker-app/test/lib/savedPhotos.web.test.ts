import { renderHook } from '@testing-library/react-native';
import { Image } from 'react-native';
import { forgetSavedPhotos, saveAhead, savedUri, useSavedPhoto } from '../../src/lib/savedPhotos.web';

test('the browser keeps photos itself: links are shown as they are, and fetched ahead once each', async () => {
  const link = 'https://api/v1/photos?p=f%2Fa.jpg&e=1&s=x&w=1280';
  const prefetch = jest.spyOn(Image, 'prefetch').mockRejectedValueOnce(new Error('offline')).mockResolvedValue(true);
  saveAhead([link, 'https://p/1.jpg', 'idb:x']);
  expect(prefetch.mock.calls).toEqual([[link]]);
  await new Promise((r) => setTimeout(r, 0));
  saveAhead([link]); // failed before: asked again
  saveAhead([link]);
  expect(prefetch).toHaveBeenCalledTimes(2);
  forgetSavedPhotos();
  expect(savedUri(link)).toBeNull();
  const { result } = await renderHook(() => useSavedPhoto(link));
  expect(result.current.uri).toBe(link);
  expect(result.current.failed()).toBe(false);
});
