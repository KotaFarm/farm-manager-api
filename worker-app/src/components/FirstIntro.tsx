import { useEffect, useState } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import { finishIntro, ownerSlides, useIntroState, WORKER_SLIDES, type IntroSlide } from '../lib/intro';
import { bi, biParts, useLang } from '../lib/lang';
import { useOwner } from '../lib/owner';
import { useSession } from '../lib/session';
import { MAX_WIDTH, palettes, radius, type Mode } from './theme';
import { Button, ModeScope, TextLink } from './ui';

/**
 * The first-time intro (`src/lib/intro.ts`), over every screen: three
 * cards for the person's role with Skip, Next and a last "Start". Mounted
 * once in `_layout.tsx`. It shows only after a sign-in asked for it, for
 * whoever is signed in now and hasn't seen it on this phone, and never
 * while an Owner uses "View as" (that is the Owner looking, not a new person).
 */
export function FirstIntro() {
  useLang();
  const intro = useIntroState();
  const owner = useOwner();
  const { session } = useSession();

  let who: string | null = null;
  let mode: Mode = 'worker';
  let slides: IntroSlide[] = WORKER_SLIDES;
  if (owner.viewAs) who = null;
  else if (intro.pending === 'owner' && owner.farm) {
    who = `owner:${owner.farm.id}`;
    mode = 'owner';
    slides = ownerSlides(owner.farm);
  } else if (intro.pending === 'worker' && session) {
    who = `worker:${session.worker.id}`;
  }
  const seen = who !== null && intro.seen.includes(who);

  // Someone who saw it before signed in again: just clear the request.
  useEffect(() => {
    if (who && seen) void finishIntro(who);
  }, [who, seen]);

  if (!who || seen) return null;
  return <IntroCards key={who} who={who} mode={mode} slides={slides} />;
}

function IntroCards({ who, mode, slides }: { who: string; mode: Mode; slides: IntroSlide[] }) {
  const [index, setIndex] = useState(0);
  const p = palettes[mode];
  const t = (en: string, hi?: string) => (mode === 'worker' && hi ? bi(en, hi) : en);
  const slide = slides[index];
  const title = biParts(slide.title, mode === 'worker' ? slide.titleHi : undefined);
  const body = biParts(slide.body, mode === 'worker' ? slide.bodyHi : undefined);
  const last = index === slides.length - 1;
  const done = () => void finishIntro(who);

  return (
    <Modal visible animationType="fade" onRequestClose={done}>
      <ModeScope mode={mode}>
        <View style={[styles.page, { backgroundColor: p.ground }]} testID="first-intro">
          <View style={styles.column}>
            <View style={styles.top}>
              {last ? null : <TextLink label={t('Skip', 'छोड़ें')} onPress={done} />}
            </View>
            <View style={styles.body}>
              <View style={[styles.iconCircle, { backgroundColor: p.primaryTint }]}>
                <Icon source={slide.icon} size={56} color={p.primary} />
              </View>
              <Text accessibilityRole="header" style={[styles.title, { color: p.text }]}>
                {title.main}
              </Text>
              {title.second ? <Text style={[styles.second, { color: p.text }]}>{title.second}</Text> : null}
              <Text style={[styles.text, { color: p.muted }]}>{body.main}</Text>
              {body.second ? <Text style={[styles.text, { color: p.muted }]}>{body.second}</Text> : null}
            </View>
            <View style={styles.dots} accessibilityLabel={`${index + 1} of ${slides.length}`}>
              {slides.map((s, i) => (
                <View key={s.title} style={[styles.dot, { backgroundColor: i === index ? p.primary : p.border }]} />
              ))}
            </View>
            <Button
              label={last ? t('Start', 'शुरू करें') : t('Next', 'आगे')}
              icon={last ? 'check' : 'chevron-right'}
              onPress={last ? done : () => setIndex(index + 1)}
              testID="intro-next"
            />
          </View>
        </View>
      </ModeScope>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center' },
  column: { flex: 1, width: '100%', maxWidth: MAX_WIDTH, padding: 24, paddingTop: 48, paddingBottom: 40 },
  top: { minHeight: 48, alignItems: 'flex-end' },
  body: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 16 },
  iconCircle: { width: 112, height: 112, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 24, fontWeight: '700', textAlign: 'center' },
  second: { fontSize: 20, fontWeight: '600', textAlign: 'center', marginTop: -8 },
  text: { fontSize: 17, lineHeight: 25, textAlign: 'center' },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 20 },
  dot: { width: 8, height: 8, borderRadius: 4 },
});
