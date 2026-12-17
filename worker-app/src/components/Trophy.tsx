import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useState } from 'react';
import { Animated, Easing, Modal, Platform, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { bi, getLang } from '../lib/lang';
import { previewing } from '../lib/preview';
import { KEYS } from '../lib/storage';
import { starItems, trophySpeech, weekLabel, weekSpeech, type Star, type TopUpdaters, type Week } from '../lib/topUpdaters';
import { SpeakButton } from './SpeakButton';
import { radius } from './theme';
import { Tap } from './ui';

/**
 * The weekly trophy (Gagan, Dec 2026: "make it shiny with a golden trophy…
 * animation"; he picked the mockups in the project files,
 * `top-updater/mockups.png`). Built from React Native's own `Animated`
 * and an emoji trophy on a gold medal, so it needs no new native module
 * and ships over the air. Rules (who won) come from the API.
 */

const native = Platform.OS !== 'web';
const GOLD = '#F2B92F';
const GOLD_LIGHT = '#FFE27A';
const GOLD_TEXT = '#FFE08A';
const NIGHT = '#1A1304';
const CONFETTI = ['#FFD659', '#FFF6CF', '#E3A92B', '#4FBF74', '#FF7A59', '#7AC7FF'];
/** How long the success burst on a finished task stays (ms). */
export const BURST_MS = 1200;

/** Hindi first on worker screens unless the phone is set to English. */
const hindi = () => getLang() !== 'en';

/** A looping animation that starts on mount and stops on unmount. */
function useLoop(make: (v: Animated.Value) => Animated.CompositeAnimation, from = 0) {
  const [v] = useState(() => new Animated.Value(from));
  useEffect(() => {
    const a = make(v);
    a.start();
    return () => a.stop();
    // Made once: the value lives as long as the component.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return v;
}

const timing = (v: Animated.Value, toValue: number, duration: number, delay = 0) =>
  Animated.timing(v, { toValue, duration, delay, easing: Easing.inOut(Easing.quad), useNativeDriver: native });

/** A gold medal with the trophy on it and a band of light sweeping across. */
function Medal({ size }: { size: number }) {
  const sweep = useLoop((v) => Animated.loop(Animated.sequence([timing(v, 1, 1400, 900), timing(v, 0, 0)])));
  const x = sweep.interpolate({ inputRange: [0, 1], outputRange: [-size, size * 1.4] });
  return (
    <View style={[styles.medal, { width: size, height: size, borderRadius: size / 2, borderWidth: Math.max(2, size / 28) }]}>
      <Text style={{ fontSize: size * 0.56, lineHeight: size * 0.72 }}>🏆</Text>
      <Animated.View pointerEvents="none" style={[styles.sweep, { width: size / 4, height: size * 1.6, top: -size * 0.3, transform: [{ translateX: x }, { rotate: '20deg' }] }]} />
    </View>
  );
}

/** One piece of confetti falling from the top, over and over. */
function Confetti({ i }: { i: number }) {
  const fall = useLoop((v) => Animated.loop(Animated.sequence([timing(v, 0, 0), Animated.timing(v, { toValue: 1, duration: 2600 + (i % 5) * 450, delay: (i * 170) % 1500, easing: Easing.linear, useNativeDriver: native })])));
  const y = fall.interpolate({ inputRange: [0, 1], outputRange: [-30, 900] });
  const spin = fall.interpolate({ inputRange: [0, 1], outputRange: ['0deg', `${i % 2 ? 540 : -540}deg`] });
  const round = i % 3 === 0;
  return (
    <Animated.View
      pointerEvents="none"
      style={[
        styles.confetti,
        { left: `${(i * 37) % 100}%`, backgroundColor: CONFETTI[i % CONFETTI.length], width: round ? 10 : 8, height: round ? 10 : 14, borderRadius: round ? 5 : 2, transform: [{ translateY: y }, { rotate: spin }] },
      ]}
    />
  );
}

/**
 * The full-screen celebration: light rays turning behind a gold medal that
 * pops in and floats, confetti, "शाबाश Raju!" / "Congratulations, Suresh!",
 * a picture and count per kind of entry, 🔊 (workers) and one big button.
 */
export function TrophyCelebration(props: { visible: boolean; star: Star; week: Pick<TopUpdaters, 'from' | 'to'>; mode: 'worker' | 'owner'; onClose: () => void }) {
  const { star, mode } = props;
  const worker = mode === 'worker';
  const first = star.name.split(' ')[0];
  const items = starItems(star);
  return (
    <Modal visible={props.visible} animationType="fade" onRequestClose={props.onClose} statusBarTranslucent>
      {props.visible ? (
        <Party>
          <View style={styles.top}>
            <Text style={styles.week}>{weekLabel(props.week)}</Text>
            {worker ? <SpeakButton text={trophySpeech(star)} color={GOLD_TEXT} big /> : null}
          </View>
          <Text testID="trophy-title" style={styles.title}>
            {worker ? (getLang() === 'en' ? `Well done, ${first}! 🎉` : `शाबाश ${first}! 🎉`) : `Congratulations, ${first}! 🎉`}
          </Text>
          <Text style={styles.sub}>
            {worker ? bi('You made the most entries last week', 'पिछले हफ़्ते आपने सबसे ज़्यादा काम दर्ज किया') : 'You made the most updates last week'}
          </Text>
          {worker ? null : <Text style={styles.subHi}>पिछले हफ़्ते सबसे ज़्यादा अपडेट आपने किए</Text>}
          <View style={styles.counts}>
            {items.map((k) => (
              <View key={k.kind} style={styles.count} accessible accessibilityLabel={`${k.en} ${k.n}`}>
                <Text style={styles.countEmoji}>{k.emoji}</Text>
                <Text style={styles.countN}>{k.n}</Text>
                <Text style={styles.countLabel}>{worker && hindi() ? k.hi : k.en}</Text>
              </View>
            ))}
          </View>
          <Tap accessibilityRole="button" testID="trophy-ok" onPress={props.onClose} style={styles.ok}>
            <Text style={styles.okText}>{worker ? `${bi('OK', 'ठीक है')} 👍` : 'Thanks! 👍'}</Text>
          </Tap>
        </Party>
      ) : null}
    </Modal>
  );
}

/** The moving parts behind the words: rays, glow, medal, sparkles, confetti. */
function Party({ children }: { children: React.ReactNode }) {
  const turn = useLoop((v) => Animated.loop(Animated.timing(v, { toValue: 1, duration: 14000, easing: Easing.linear, useNativeDriver: native })));
  const pop = useLoop((v) => Animated.spring(v, { toValue: 1, friction: 4, tension: 60, delay: 150, useNativeDriver: native }));
  const float = useLoop((v) => Animated.loop(Animated.sequence([timing(v, 1, 1500, 1200), timing(v, 0, 1500)])));
  const twinkle = useLoop((v) => Animated.loop(Animated.sequence([timing(v, 1, 800), timing(v, 0, 800)])));
  const rotate = turn.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const lift = float.interpolate({ inputRange: [0, 1], outputRange: [0, -8] });
  const tilt = pop.interpolate({ inputRange: [0, 1], outputRange: ['-20deg', '0deg'] });
  const rays = useMemo(() => Array.from({ length: 12 }, (_, i) => i * 15), []);
  const confetti = useMemo(() => Array.from({ length: 26 }, (_, i) => i), []);
  return (
    <View style={styles.party} testID="trophy-celebration">
      <Animated.View pointerEvents="none" style={[styles.rays, { transform: [{ rotate }] }]}>
        {rays.map((deg) => (
          <View key={deg} style={[styles.ray, { transform: [{ rotate: `${deg}deg` }] }]} />
        ))}
      </Animated.View>
      <View pointerEvents="none" style={styles.glow} />
      {confetti.map((i) => (
        <Confetti key={i} i={i} />
      ))}
      <Animated.View style={[styles.trophy, { transform: [{ translateY: lift }, { scale: pop }, { rotate: tilt }] }]}>
        <Medal size={170} />
        <Animated.Text style={[styles.spark, { top: 0, left: -8, opacity: twinkle }]}>✦</Animated.Text>
        <Animated.Text style={[styles.spark, { top: 70, right: -16, opacity: Animated.subtract(1, twinkle) }]}>✦</Animated.Text>
      </Animated.View>
      {children}
    </View>
  );
}

/** The small shiny strip the winner keeps on their home screen until Sunday; a tap shows the celebration again. */
export function TrophyBadge(props: { star: Star; mode: 'worker' | 'owner'; onPress: () => void }) {
  const worker = props.mode === 'worker';
  const n = props.star.total;
  return (
    <Tap accessibilityRole="button" testID="trophy-badge" onPress={props.onPress} style={styles.badge}>
      <Medal size={44} />
      <View style={styles.badgeText}>
        <Text style={styles.badgeTitle}>{worker ? `${bi('Top updater last week', 'पिछले हफ़्ते के स्टार')} ⭐` : 'Top updater last week ⭐'}</Text>
        <Text style={styles.badgeSub}>{worker ? bi(`${n} entries`, `${n} एंट्री`) : `${n} updates · well done!`}</Text>
      </View>
    </Tap>
  );
}

/**
 * Last week's trophy on a home screen (worker home, owner Today):
 * - the winner: the celebration once per week on this phone (never during
 *   "View as"), then the badge until the week's answer changes;
 * - an Owner (the API sends who won only to Owners): one line naming the winners;
 * - a worker who saved entries last week but has no trophy: their own
 *   "your week" card (what the Monday message said, with 🔊), until they
 *   close it for that week;
 * - everyone else: nothing (Gagan, Dec 2026: "no competition", so nobody
 *   else is told who won and there is no ranking).
 * `who` keeps "seen" per person on a shared phone.
 */
export function TopUpdatersCard(props: { data: TopUpdaters | null; mode: 'worker' | 'owner'; who: string | null; name?: string }) {
  const { data, who } = props;
  const [open, setOpen] = useState(false);
  const seenKey = data?.me && who ? `${KEYS.trophySeen}.${who}.${data.from}` : null;
  useEffect(() => {
    if (!seenKey || previewing()) return;
    let live = true;
    void AsyncStorage.getItem(seenKey).then((seen) => {
      if (live && !seen) setOpen(true);
    });
    return () => {
      live = false;
    };
  }, [seenKey]);
  if (!data) return null;
  const close = () => {
    setOpen(false);
    if (seenKey) void AsyncStorage.setItem(seenKey, '1');
  };
  if (data.me) {
    return (
      <>
        <TrophyBadge star={data.me} mode={props.mode} onPress={() => setOpen(true)} />
        <TrophyCelebration visible={open} star={data.me} week={data} mode={props.mode} onClose={close} />
      </>
    );
  }
  if (props.mode === 'worker' && data.mine && who) return <YourWeek week={data.mine} from={data.from} who={who} name={props.name ?? ''} />;
  const won = [...data.workers, ...data.managers];
  if (!won.length) return null;
  return (
    <View style={styles.winners} testID="trophy-winners" accessible accessibilityLabel={`Last week's top updaters: ${won.map((s) => s.name).join(', ')}`}>
      <Text style={styles.winnersEmoji}>🏆</Text>
      <View style={styles.badgeText}>
        <Text style={styles.badgeTitle}>Last week&apos;s top updaters</Text>
        <Text style={styles.badgeSub} numberOfLines={2}>
          {won.map((s) => `${s.name} (${s.kind}, ${s.total})`).join(' · ')}
        </Text>
      </View>
    </View>
  );
}

/**
 * A worker's own last week (Gagan, Dec 2026: the Monday message, "no
 * competition"): the kinds they saved as pictures and numbers, 🔊 reads it
 * in Hindi, ✕ hides it for that week on this phone.
 */
function YourWeek(props: { week: Week; from: string; who: string; name: string }) {
  const { week } = props;
  const key = `${KEYS.weekSeen}.${props.who}.${props.from}`;
  // Hidden until the phone says it wasn't closed (no flash on open).
  const [closed, setClosed] = useState(true);
  useEffect(() => {
    let live = true;
    void AsyncStorage.getItem(key).then((seen) => {
      if (live) setClosed(!!seen);
    });
    return () => {
      live = false;
    };
  }, [key]);
  if (closed) return null;
  const close = () => {
    setClosed(true);
    void AsyncStorage.setItem(key, '1');
  };
  return (
    <View style={styles.mine} testID="your-week">
      <View style={styles.weekTop}>
        <Text style={styles.weekTitle}>{bi(`Well done! ${week.total} entries last week 🙏`, `शाबाश! पिछले हफ़्ते ${week.total} एंट्री 🙏`)}</Text>
        <SpeakButton text={weekSpeech(props.name, week)} color="#1F5131" />
        <Tap accessibilityRole="button" accessibilityLabel={bi('Close', 'बंद करें')} testID="your-week-close" onPress={close} style={styles.weekClose}>
          <Text style={styles.weekCloseText}>✕</Text>
        </Tap>
      </View>
      <View style={styles.weekItems}>
        {starItems(week).map((k) => (
          <View key={k.kind} style={styles.weekItem}>
            <Text style={styles.weekEmoji}>{k.emoji}</Text>
            <Text style={styles.weekN}>{k.n}</Text>
            <Text style={styles.weekWord}>{bi(k.en, k.hi)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

/**
 * A small "done!" moment when a task is marked done (Gagan, Dec 2026: "when
 * someone marks a task done, show little animation of success"): a green
 * circle pops with a tick and a ring of dots, "Done! 👏", for BURST_MS,
 * then `onEnd`. Touches pass through.
 */
export function SuccessBurst(props: { visible: boolean; onEnd: () => void }) {
  const { visible, onEnd } = props;
  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(onEnd, BURST_MS);
    return () => clearTimeout(t);
  }, [visible, onEnd]);
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onEnd}>
      {visible ? <Burst /> : null}
    </Modal>
  );
}

function Burst() {
  const pop = useLoop((v) => Animated.spring(v, { toValue: 1, friction: 4, tension: 80, useNativeDriver: native }));
  const ring = useLoop((v) => Animated.timing(v, { toValue: 1, duration: 600, delay: 150, easing: Easing.out(Easing.quad), useNativeDriver: native }));
  const dots = useMemo(() => Array.from({ length: 8 }, (_, i) => i * 45), []);
  return (
    <View style={styles.burstShade} pointerEvents="none" testID="task-done-burst">
      <View style={styles.burstBox}>
        {dots.map((deg, i) => (
          <Animated.View
            key={deg}
            style={[
              styles.dot,
              {
                backgroundColor: i % 2 ? '#2E9B52' : GOLD,
                opacity: ring.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 1, 0] }),
                transform: [{ rotate: `${deg}deg` }, { translateY: ring.interpolate({ inputRange: [0, 1], outputRange: [0, -64] }) }],
              },
            ]}
          />
        ))}
        <Animated.View style={[styles.tick, { transform: [{ scale: pop }] }]}>
          <Text style={styles.tickText}>✓</Text>
        </Animated.View>
      </View>
      <Animated.Text style={[styles.burstText, { opacity: pop }]}>Done! 👏</Animated.Text>
    </View>
  );
}

const styles = StyleSheet.create({
  party: { flex: 1, backgroundColor: NIGHT, alignItems: 'center', overflow: 'hidden', paddingHorizontal: 20 },
  rays: { position: 'absolute', top: 255 - 320, width: 640, height: 640, alignItems: 'center', justifyContent: 'center' },
  ray: { position: 'absolute', width: 640, height: 36, backgroundColor: 'rgba(255,215,106,0.10)' },
  glow: { position: 'absolute', top: 255 - 130, width: 260, height: 260, borderRadius: 130, backgroundColor: 'rgba(255,224,138,0.18)' },
  confetti: { position: 'absolute', top: 0 },
  top: { position: 'absolute', top: 0, left: 20, right: 20, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 44, minHeight: 88 },
  week: { color: '#E8DCB8', fontSize: 14 },
  trophy: { marginTop: 170 },
  medal: { backgroundColor: GOLD, borderColor: GOLD_LIGHT, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  sweep: { position: 'absolute', left: 0, backgroundColor: 'rgba(255,251,232,0.55)' },
  spark: { position: 'absolute', fontSize: 22, color: '#FFF6C8' },
  title: { marginTop: 28, fontSize: 30, lineHeight: 38, fontWeight: '900', color: GOLD_TEXT, textAlign: 'center' },
  sub: { marginTop: 6, fontSize: 17, lineHeight: 23, color: '#F4EAD0', textAlign: 'center' },
  subHi: { marginTop: 2, fontSize: 14, color: '#E8DCB8', textAlign: 'center' },
  counts: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, marginTop: 16 },
  count: { minWidth: 72, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 14, borderWidth: 1, borderColor: 'rgba(255,215,106,0.35)', backgroundColor: 'rgba(255,255,255,0.08)', alignItems: 'center' },
  countEmoji: { fontSize: 24, lineHeight: 30 },
  countN: { fontSize: 20, fontWeight: '800', color: GOLD_TEXT },
  countLabel: { fontSize: 12, color: '#E8DCB8' },
  ok: { position: 'absolute', left: 22, right: 22, bottom: 28, minHeight: 52, borderRadius: 16, backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center' },
  okText: { fontSize: 20, fontWeight: '900', color: '#3A2600' },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: radius.lg, borderWidth: 2, borderColor: '#E2B33C', backgroundColor: '#FFF3CF', overflow: 'hidden' },
  badgeText: { flex: 1, gap: 2 },
  badgeTitle: { fontSize: 16, fontWeight: '800', color: '#5A3D00' },
  badgeSub: { fontSize: 13, color: '#6D5622' },
  winners: { flexDirection: 'row', alignItems: 'center', gap: 10, padding: 10, borderRadius: radius.md, borderWidth: 1, borderColor: '#E2B33C', backgroundColor: '#FFF7DC' },
  winnersEmoji: { fontSize: 26 },
  mine: { gap: 8, padding: 12, borderRadius: radius.lg, borderWidth: 1, borderColor: '#BFE0C8', backgroundColor: '#EEF8F1' },
  weekTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  weekTitle: { flex: 1, fontSize: 16, fontWeight: '800', color: '#1F5131' },
  weekClose: { minWidth: 40, minHeight: 40, alignItems: 'center', justifyContent: 'center' },
  weekCloseText: { fontSize: 18, color: '#3E6B4C' },
  weekItems: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  weekItem: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.md, backgroundColor: '#FFFFFF' },
  weekEmoji: { fontSize: 18 },
  weekN: { fontSize: 16, fontWeight: '800', color: '#1F5131' },
  weekWord: { fontSize: 14, color: '#3E6B4C' },
  burstShade: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.08)' },
  burstBox: { width: 96, height: 96, alignItems: 'center', justifyContent: 'center' },
  dot: { position: 'absolute', width: 10, height: 10, borderRadius: 5 },
  tick: { width: 84, height: 84, borderRadius: 42, backgroundColor: '#2E9B52', alignItems: 'center', justifyContent: 'center' },
  tickText: { color: '#FFFFFF', fontSize: 46, fontWeight: '900', lineHeight: 54 },
  burstText: { marginTop: 10, fontSize: 22, fontWeight: '900', color: '#1E6A3A', backgroundColor: '#FFFFFF', paddingHorizontal: 16, paddingVertical: 6, borderRadius: 18, overflow: 'hidden' },
});
