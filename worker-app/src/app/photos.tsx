import { Redirect, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text, TouchableRipple } from 'react-native-paper';
import { AddMenu, OwnerScroll, SectionTabs } from '../components/ownerNav';
import { PhotoImage, PhotoViewer, prefetchFull, useBrokenPhotos } from '../components/Photos';
import { OwnerUploads } from '../components/UploadStatus';
import { Chips, Muted, OfflineLine, pullToRefresh, recordStyles as rs } from '../components/records';
import { radius } from '../components/theme';
import { Banner, Button, Header, Screen } from '../components/ui';
import { whileOpen } from '../lib/liveRefresh';
import { useOwner } from '../lib/owner';
import { fieldSections } from '../lib/ownerNav';
import { modeBadge } from '../lib/records/access';
import { formatDate, formatDateTime } from '../lib/records/format';
import { byDay } from '../lib/records/summary';
import { useDrawMore } from '../lib/useDrawMore';
import { usePhotoFeed } from '../lib/usePhotoFeed';
import type { PhotoFeedItem, PhotoFeedKind } from '../lib/types';

/** Tiles drawn at first; scrolling near the end draws this many more (so a month of photos isn't fetched at once). */
export const PHOTO_PAGE = 36;
/** Newest photos whose full-screen copies are fetched onto the phone as soon as the screen opens (about 200 KB each, once). */
export const SAVE_NEWEST = 60;

const KINDS: { value: PhotoFeedKind | 'all'; en: string }[] = [
  { value: 'all', en: 'All' },
  { value: 'work', en: 'Work' },
  { value: 'harvest', en: 'Harvest' },
  { value: 'planting', en: 'Planting' },
  { value: 'tree', en: 'Tree check' },
];

/** "Weeding · Okra Field · Ramesh · 2 Dec", when the photo was taken, and the note, under a full-screen photo. */
export function photoCaption(p: PhotoFeedItem): string {
  return [[p.title, p.where, p.by, formatDate(p.date)].filter(Boolean).join(' · '), p.takenAt ? `Taken ${formatDateTime(p.takenAt)}` : null, p.note]
    .filter(Boolean)
    .join('\n');
}

/**
 * Owner Field → Photos: every photo workers and managers sent (work and
 * photo updates, harvests, plantings, tree checks), newest day first. Tap
 * one to see it full screen with who, what and where.
 */
export default function PhotosScreen() {
  const owner = useOwner();
  const [kind, setKind] = useState<PhotoFeedKind | 'all'>('all');
  const feed = usePhotoFeed(kind === 'all' ? null : kind, false);
  const [open, setOpen] = useState<number | null>(null);
  // A photo that can't be shown is left out, never a blank tile.
  const [broken, markBroken] = useBrokenPhotos();
  const { shown, onScroll } = useDrawMore(PHOTO_PAGE);
  const { refresh } = feed;

  useFocusEffect(
    useCallback(() => {
      void refresh();
      return whileOpen(refresh);
    }, [refresh]),
  );

  // Ready to show people before the first tap, even where the signal is weak.
  const newest = (feed.items ?? []).slice(0, SAVE_NEWEST).map((p) => p.url).join('\n');
  useEffect(() => {
    if (newest) prefetchFull(...newest.split('\n'));
  }, [newest]);

  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  const items = (feed.items ?? []).filter((p) => !broken.has(p.id));
  const index = new Map(items.map((p, i) => [p.id, i]));
  const drawn = items.slice(0, shown);

  return (
    <Screen mode="owner" tab="field" fab={<AddMenu />}>
      <Header badge={modeBadge(owner.farm.role)} title="Field" />
      <OwnerScroll contentContainerStyle={rs.body} refreshControl={pullToRefresh(() => void refresh())} onScroll={onScroll} testID="photos-scroll">
        <SectionTabs sections={fieldSections(owner.farm)} current="photos" />
        <OwnerUploads farmId={owner.farm.id} token={owner.token} onSent={refresh} />
        {feed.error ? <Banner tone="error">{feed.error}</Banner> : null}
        {feed.offline ? <OfflineLine saved={!!feed.items} onPress={() => void refresh()} /> : null}
        <Chips row label="Show" options={KINDS} value={kind} onChange={(v) => v && setKind(v as PhotoFeedKind | 'all')} />
        {feed.items === null ? <Muted>{feed.offline ? 'Shows when there is signal.' : 'Loading…'}</Muted> : null}
        {feed.items?.length === 0 ? <Muted>No photos in the last 30 days. Workers can send one with “Photo update”.</Muted> : null}
        {byDay(drawn, (p) => p.date).map((g) => (
          <View key={g.day} style={styles.day}>
            <Text style={rs.dayHeader}>{formatDate(g.day)}</Text>
            <View style={styles.grid}>
              {g.rows.map((p) => (
                <TouchableRipple
                  key={p.id}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={`${p.title}${p.where ? `, ${p.where}` : ''}, by ${p.by}. Open`}
                  onPressIn={() => prefetchFull(p.url)}
                  onPress={() => setOpen(index.get(p.id) as number)}
                  borderless
                  style={styles.cell}
                >
                  <View>
                    <PhotoImage uri={p.url} label={p.title} style={styles.photo} onError={() => markBroken(p.id)} />
                    <Text numberOfLines={1} style={styles.label}>
                      {p.where ?? p.title}
                    </Text>
                  </View>
                </TouchableRipple>
              ))}
            </View>
          </View>
        ))}
        {feed.from && feed.items !== null ? (
          <Button label={`Show photos before ${formatDate(feed.from)}`} variant="secondary" icon="history" onPress={() => void feed.showOlder()} busy={feed.loadingOlder} testID="show-older" />
        ) : null}
      </OwnerScroll>
      {open !== null ? <PhotoViewer uris={items.map((p) => p.url)} captions={items.map(photoCaption)} start={open} onClose={() => setOpen(null)} /> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  day: { gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cell: { width: '31%', borderRadius: radius.sm },
  photo: { width: '100%', aspectRatio: 1, borderRadius: radius.sm },
  label: { fontSize: 12, marginTop: 2 },
});
