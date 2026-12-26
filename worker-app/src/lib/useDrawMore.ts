import { useCallback, useRef, useState } from 'react';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';

/** Draw the next rows when the end is this close (px). */
const NEAR_END = 600;

/**
 * Draws a long list a page at a time: `shown` rows at first, one page more
 * each time the person scrolls near the end. Every photo tile drawn is a
 * request of its own to the API, and a burst of them starts many copies of
 * the server, so a list never draws photos nobody has scrolled to. Scroll
 * events come many times a second: a page is added once per list height,
 * never once per event.
 */
export function useDrawMore(page: number) {
  const [shown, setShown] = useState(page);
  const grewAt = useRef(0);
  const drawMore = useCallback(() => setShown((n) => n + page), [page]);
  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
      if (contentOffset.y + layoutMeasurement.height <= contentSize.height - NEAR_END) return;
      if (grewAt.current === contentSize.height) return;
      grewAt.current = contentSize.height;
      drawMore();
    },
    [drawMore],
  );
  return { shown, drawMore, onScroll };
}
