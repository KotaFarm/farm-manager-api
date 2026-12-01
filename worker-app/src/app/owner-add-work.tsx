import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator } from 'react-native-paper';
import { WorkForm, type WorkDraft } from '../components/WorkForm';
import { Chips, DateField, Field, OfflineLine } from '../components/records';
import { Banner, Button, Header, Screen } from '../components/ui';
import { ownerColors } from '../components/theme';
import { todayISO } from '../lib/draft';
import { useOwner } from '../lib/owner';
import { modeBadge } from '../lib/records/access';
import { useOwnerWork } from '../lib/useOwnerWork';

const NOBODY = 'me';

/** Owner / Manager: record work for a worker (or yourself), on any day. Sent straight to the server. */
export default function OwnerAddWorkScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = useOwnerWork();
  const [date, setDate] = useState(todayISO());
  const [who, setWho] = useState<string>(NOBODY);

  // Wait for the saved sign-in before deciding (a reload lands here directly).

  if (!owner.ready) return null;

  if (!owner.farm) return <Redirect href="/" />;
  const badge = modeBadge(owner.farm.role);
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/owner'));

  async function save(d: WorkDraft) {
    const error = await data.add(d, date, who === NOBODY ? null : who);
    if (!error) leave();
    return error;
  }

  const extra = (
    <>
      <Field en="Day">
        <DateField value={date} onChange={setDate} />
      </Field>
      {data.workers.length ? (
        <Field en="Who did it?">
          <Chips
            label="Who did it?"
            options={[{ value: NOBODY, en: 'Me' }, ...data.workers.map((w) => ({ value: w.id, en: w.name }))]}
            value={who}
            onChange={(v) => setWho(v as string)}
          />
        </Field>
      ) : null}
    </>
  );

  return (
    <Screen mode="owner">
      {data.catalog ? (
        <WorkForm catalog={data.catalog} last={data.last} title="Add work" badge={badge} extra={extra} onLeave={leave} onSave={save} />
      ) : (
        <>
          <Header badge={badge} title="Add work" onBack={leave} />
          <View style={styles.loading}>
            {data.error ? (
              <>
                <Banner tone="error">{data.error}</Banner>
                <Button label="Try again" variant="secondary" onPress={data.refresh} />
              </>
            ) : data.offline ? (
              <OfflineLine saved={false} onPress={() => void data.refresh()} />
            ) : (
              <ActivityIndicator color={ownerColors.primary} />
            )}
          </View>
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: { flex: 1, padding: 16, gap: 12, justifyContent: 'center' },
});
