import { Redirect, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text, TouchableRipple } from 'react-native-paper';
import { FeatureTip } from '../components/FeatureTip';
import { AddMenu, OwnerScroll, SectionTabs } from '../components/ownerNav';
import { CropAlbums, PhotoFooter, StarBadge, StarButton, ToShowRow, tileLabel } from '../components/PhotoLabels';
import { PhotoImage, PhotoViewer, prefetchFull, useBrokenPhotos } from '../components/Photos';
import { OwnerUploads } from '../components/UploadStatus';
import { Chips, Muted, OfflineLine, SearchBox, pullToRefresh, recordStyles as rs, type ChipOption } from '../components/records';
import { radius } from '../components/theme';
import { Banner, Button, Header, Screen } from '../components/ui';
import { whileOpen } from '../lib/liveRefresh';
import { useOwner } from '../lib/owner';
import { fieldSections } from '../lib/ownerNav';
import { farmCan } from '../lib/permissions';
import { modeBadge } from '../lib/records/access';
import { formatDate, formatMonth } from '../lib/records/format';
import { byDay } from '../lib/records/summary';
import { useDrawMore } from '../lib/useDrawMore';
import { usePhotoFeed } from '../lib/usePhotoFeed';
import { usePhotoAlbums, usePhotoLabels, usePhotoSearch } from '../lib/usePhotoSearch';
import type { PhotoQuery } from '../lib/types';

/** Tiles drawn at first; scrolling near the end draws this many more (so a month of photos isn't fetched at once). */
export const PHOTO_PAGE = 36;
/** Newest photos whose full-screen copies are fetched onto the phone as soon as the screen opens (about 200 KB each, once). */
export const SAVE_NEWEST = 60;
/** Places offered before anything is searched. */
export const TOP_PLACES = 8;

/** Which list a filter button has opened. */
type Picking = 'crop' | 'place' | 'month' | null;

/**
 * Owner Field → Photos: every photo workers and managers sent, newest day
 * first, and quick ways to one of them (Gagan, Dec 2026: "easy to search
 * when I show"): the search box, the starred "To show" photos, an album per
 * crop and place. Any of those looks through all photos ever, by month. Tap
 * one to see it full screen with its labels.
 */
export default function PhotosScreen() {
  const owner = useOwner();
  const feed = usePhotoFeed(null, false);
  const { albums, refresh: refreshAlbums } = usePhotoAlbums();
  const [query, setQuery] = useState<PhotoQuery>({});
  const [picking, setPicking] = useState<Picking>(null);
  const search = usePhotoSearch(query);
  const labels = usePhotoLabels(refreshAlbums);
  const [open, setOpen] = useState<{ at: number; play: boolean } | null>(null);
  // A photo that can't be shown is left out, never a blank tile.
  const [broken, markBroken] = useBrokenPhotos();
  const { shown, onScroll } = useDrawMore(PHOTO_PAGE);
  const { refresh: refreshFeed } = feed;
  const { refresh: refreshSearch, more } = search;

  const refresh = useCallback(async () => {
    await Promise.all([refreshFeed(), refreshAlbums()]);
  }, [refreshFeed, refreshAlbums]);
  useFocusEffect(
    useCallback(() => {
      void refresh();
      return whileOpen(refresh);
    }, [refresh]),
  );

  // Ready to show people before the first tap, even where the signal is weak.
  const newest = (feed.items ?? []).slice(0, SAVE_NEWEST).map((p) => p.url).join('\n');
  const stars = (query.starred ? (search.items ?? []) : []).map((p) => p.url).join('\n');
  useEffect(() => {
    if (newest) prefetchFull(...newest.split('\n'));
  }, [newest]);
  useEffect(() => {
    if (stars) prefetchFull(...stars.split('\n'));
  }, [stars]);

  const searching = !!(query.q?.trim() || query.cropId || query.zoneId || query.month || query.starred);
  const found = searching ? search : feed;
  const count = found.items?.length ?? 0;
  useEffect(() => {
    if (searching && shown >= count) void more();
  }, [searching, shown, count, more]);

  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  const canFix = farmCan(owner.farm, 'field:write');
  const items = (found.items ?? []).filter((p) => !broken.has(p.id)).map(labels.withEdits);
  const index = new Map(items.map((p, i) => [p.id, i]));
  const groups = byDay(items.slice(0, shown), (p) => (searching ? p.date.slice(0, 7) : p.date));

  /** Show only photos that match; `{}` goes back to the newest. */
  function find(q: PhotoQuery) {
    setQuery(q);
    setPicking(null);
    setOpen(null);
    labels.clearError();
  }

  // An album's name, or one read off a photo while the albums aren't here yet.
  const onPhotos = [...items, ...(feed.items ?? [])].flatMap((p) => [p.crop, ...(p.places ?? [])]);
  const nameOf = (list: { id: string; name: string }[], id: string) => [...list, ...onPhotos].find((x) => x?.id === id)?.name ?? 'Chosen';
  const filters: { key: Exclude<Picking, null>; text: string; on: boolean; clear: PhotoQuery; options: ChipOption[]; pick: (v: string) => PhotoQuery }[] = [
    {
      key: 'crop',
      text: query.cropId ? nameOf(albums.crops, query.cropId) : 'Any crop',
      on: !!query.cropId,
      clear: { cropId: undefined },
      options: albums.crops.map((a) => ({ value: a.id, en: a.name, shown: a.localName ? `${a.localName} · ${a.name}` : a.name, count: a.count })),
      pick: (cropId) => ({ cropId }),
    },
    {
      key: 'place',
      text: query.zoneId ? nameOf(albums.places, query.zoneId) : 'Any place',
      on: !!query.zoneId,
      clear: { zoneId: undefined },
      options: albums.places.map((a) => ({ value: a.id, en: a.name, count: a.count })),
      pick: (zoneId) => ({ zoneId }),
    },
    {
      key: 'month',
      text: query.month ? formatMonth(query.month) : 'Any month',
      on: !!query.month,
      clear: { month: undefined },
      options: albums.months.map((m) => ({ value: m.month, en: formatMonth(m.month), count: m.count })),
      pick: (month) => ({ month }),
    },
  ];
  const list = filters.find((f) => f.key === picking);

  return (
    <Screen mode="owner" tab="field" fab={<AddMenu />}>
      <Header badge={modeBadge(owner.farm.role)} title="Field" />
      <OwnerScroll contentContainerStyle={rs.body} refreshControl={pullToRefresh(() => void Promise.all([refresh(), refreshSearch()]))} onScroll={onScroll} testID="photos-scroll">
        <SectionTabs sections={fieldSections(owner.farm)} current="photos" />
        <OwnerUploads farmId={owner.farm.id} token={owner.token} onSent={refresh} />
        <SearchBox value={query.q ?? ''} onChangeText={(q) => setQuery((old) => ({ ...old, q }))} placeholder="Search okra, भिंडी, shade net, Oct…" />
        <FeatureTip id="2026-12-photo-search" />
        {found.error ? <Banner tone="error">{found.error}</Banner> : null}
        {found.offline ? <OfflineLine saved={!!found.items} onPress={() => void found.refresh()} /> : null}

        {searching ? (
          <>
            <View style={styles.filters}>
              {query.starred ? <FilterChip text="To show" on onPress={() => find({ ...query, starred: undefined })} /> : null}
              {filters.map((f) => (
                <FilterChip key={f.key} text={f.text} on={f.on} onPress={() => (f.on ? find({ ...query, ...f.clear }) : setPicking(picking === f.key ? null : f.key))} />
              ))}
            </View>
            {list ? <Chips label={`Pick a ${list.key}`} options={list.options} value={null} onChange={(v) => find({ ...query, ...list.pick(v as string) })} /> : null}
            {items.length ? (
              <View style={styles.found}>
                <Text style={styles.count}>{`${search.total} photo${search.total === 1 ? '' : 's'}`}</Text>
                <Button label="Show" icon="play" onPress={() => setOpen({ at: 0, play: true })} testID="show-photos" />
              </View>
            ) : null}
            {found.items === null ? <Muted>{found.offline ? 'Shows when there is signal.' : 'Searching…'}</Muted> : null}
            {found.items?.length === 0 ? <Muted>No photos match. Try a crop, a place or a month.</Muted> : null}
          </>
        ) : (
          <>
            {albums.starred.count ? <ToShowRow {...albums.starred} onPress={() => find({ starred: true })} /> : null}
            {albums.crops.length ? (
              <>
                <Text style={rs.dayHeader}>Crops</Text>
                <CropAlbums crops={albums.crops} onPick={(cropId) => find({ cropId })} />
              </>
            ) : null}
            {albums.places.length ? (
              <>
                <Text style={rs.dayHeader}>Places</Text>
                <Chips row label="Places" options={albums.places.slice(0, TOP_PLACES).map((a) => ({ value: a.id, en: a.name }))} value={null} onChange={(v) => find({ zoneId: v as string })} />
              </>
            ) : null}
            {found.items === null ? <Muted>{found.offline ? 'Shows when there is signal.' : 'Loading…'}</Muted> : null}
            {found.items?.length === 0 ? <Muted>No photos in the last 30 days. Workers can send one with “Photo update”.</Muted> : null}
          </>
        )}

        {groups.map((g) => (
          <View key={g.day} style={styles.day}>
            <Text style={rs.dayHeader}>{searching ? formatMonth(g.day) : formatDate(g.day)}</Text>
            <View style={styles.grid}>
              {g.rows.map((p) => (
                <TouchableRipple
                  key={p.id}
                  accessibilityRole="imagebutton"
                  accessibilityLabel={`${tileLabel(p)}, by ${p.by}. Open`}
                  onPressIn={() => prefetchFull(p.url)}
                  onPress={() => setOpen({ at: index.get(p.id) as number, play: false })}
                  borderless
                  style={styles.cell}
                >
                  <View>
                    <PhotoImage uri={p.url} label={tileLabel(p)} style={styles.photo} onError={() => markBroken(p.id)} />
                    {p.starred ? <StarBadge /> : null}
                    <Text numberOfLines={1} style={styles.label}>
                      {tileLabel(p)}
                    </Text>
                  </View>
                </TouchableRipple>
              ))}
            </View>
          </View>
        ))}
        {!searching && feed.from && feed.items !== null ? (
          <Button label={`Show photos before ${formatDate(feed.from)}`} variant="secondary" icon="history" onPress={() => void feed.showOlder()} busy={feed.loadingOlder} testID="show-older" />
        ) : null}
      </OwnerScroll>
      {open && items.length ? (
        <PhotoViewer
          uris={items.map((p) => p.url)}
          start={open.at}
          play={open.play}
          onClose={() => find(query)}
          onNearEnd={searching ? more : undefined}
          corner={canFix ? (i) => <StarButton on={!!items[i].starred} onPress={() => void labels.save(items[i], { starred: !items[i].starred }, { starred: !items[i].starred })} /> : undefined}
          footer={(i) => (
            <PhotoFooter
              photo={items[i]}
              canFix={canFix}
              ranked={albums.crops.map((a) => a.id)}
              error={labels.error}
              onFind={find}
              onSave={(change, now) => void labels.save(items[i], change, now)}
            />
          )}
        />
      ) : null}
    </Screen>
  );
}

/** "Okra ✕" when chosen (tap clears it), "Any place ▾" when not (tap opens the list). */
function FilterChip(props: { text: string; on: boolean; onPress: () => void }) {
  return (
    <Chips
      options={[{ value: 'x', en: props.on ? `Clear ${props.text}` : props.text, shown: `${props.text} ${props.on ? '✕' : '▾'}` }]}
      value={props.on ? 'x' : null}
      onChange={props.onPress}
    />
  );
}

const styles = StyleSheet.create({
  day: { gap: 8 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  cell: { width: '31%', borderRadius: radius.sm },
  photo: { width: '100%', aspectRatio: 1, borderRadius: radius.sm },
  label: { fontSize: 12, marginTop: 2 },
  filters: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  found: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { fontSize: 16, fontWeight: '700' },
});
