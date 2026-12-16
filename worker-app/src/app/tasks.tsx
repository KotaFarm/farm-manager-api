import { Redirect, useRouter } from 'expo-router';
import { StyleSheet } from 'react-native';
import { OwnerScroll } from '../components/ownerNav';
import { TasksCard } from '../components/TasksCard';
import { Header, Screen } from '../components/ui';
import { useOwner } from '../lib/owner';
import { modeBadge } from '../lib/records/access';
import { useToday } from '../lib/useToday';

/**
 * Tasks on their own screen (Gagan, Dec 2026: "tasks are long running, can
 * take days or weeks"), opened from the tasks pill on Today, which shows
 * the latest updates instead. Every open task, "+ Task" and "Done (N)":
 * the same card and rules as before (`TasksCard`). Tasks given or done
 * also show as lines in Today's "Latest updates".
 */
export default function TasksScreen() {
  const router = useRouter();
  const owner = useOwner();
  const today = useToday();
  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/owner'));
  return (
    <Screen mode="owner" tab="today">
      <Header badge={modeBadge(owner.farm.role)} title="Tasks" onBack={leave} />
      <OwnerScroll testID="tasks-scroll" contentContainerStyle={styles.body}>
        <TasksCard seed={today?.tasks ?? null} showAll />
      </OwnerScroll>
    </Screen>
  );
}

const styles = StyleSheet.create({ body: { padding: 16, gap: 14, paddingBottom: 110 } });
