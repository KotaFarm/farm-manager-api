import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { Icon, Text } from 'react-native-paper';
import { todayISO } from '../lib/draft';
import { useOwner } from '../lib/owner';
import { useFarmReview, useReviewSeen } from '../lib/useFarmReview';
import { AREA, LEVEL, LightDots } from './reviewLights';
import { ownerColors as c, radius } from './theme';
import { Tap } from './ui';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * Today's one row for a new monthly farm review (Owners and Managers): the
 * headline and its lights. Opening it hides it on this phone until the next
 * review; it always stays under More → Reports → Farm review.
 */
export function FarmReviewRow() {
  const router = useRouter();
  const { farm } = useOwner();
  const { view } = useFarmReview();
  const [seen, setSeen] = useReviewSeen(farm?.id);
  const review = view?.review;
  if (!review || seen === review.id) return null;
  const month = MONTHS[Number(todayISO(new Date(review.createdAt)).slice(5, 7)) - 1];
  const said = review.status.map((l) => `${AREA[l.area]} ${LEVEL[l.level].label}`).join(', ');
  return (
    <Tap
      accessibilityRole="button"
      accessibilityLabel={`Farm review, ${month}: ${review.headline}${said ? `. ${said}` : ''}`}
      testID="today-farm-review"
      onPress={() => {
        setSeen(review.id);
        router.push('/farm-review' as never);
      }}
      style={styles.row}
    >
      <View style={styles.main}>
        <Text style={styles.title}>Farm review · {month}</Text>
        <Text style={styles.line} numberOfLines={2}>
          {review.headline}
        </Text>
        {review.status.length ? <LightDots lights={review.status} /> : null}
      </View>
      <Icon source="chevron-right" size={20} color={c.muted} />
    </Tap>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.surface,
  },
  main: { flex: 1, gap: 6 },
  title: { fontSize: 15, fontWeight: '800', color: c.text },
  line: { fontSize: 14, color: c.muted },
});
