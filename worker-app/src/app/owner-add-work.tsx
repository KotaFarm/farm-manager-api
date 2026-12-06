import { Redirect, useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { ActivityIndicator } from 'react-native-paper';
import { WorkForm, type WorkDraft, type WorkTold } from '../components/WorkForm';
import { Chips, DateField, Field, OfflineLine } from '../components/records';
import { Banner, Button, Header, Screen, TextField } from '../components/ui';
import { ownerColors } from '../components/theme';
import { todayISO } from '../lib/draft';
import { useOwner } from '../lib/owner';
import { modeBadge } from '../lib/records/access';
import { useOwnerWork } from '../lib/useOwnerWork';
import { useWorkTeller } from '../lib/useWorkTeller';

const NOBODY = 'me';
/** Someone who isn't a registered worker (a temporary hire). */
const OTHER = 'other';
/** Saved as this when "Other" is picked and no name typed. */
export const OTHER_DEFAULT = 'Temp worker';

/** Owner / Manager: record work for a worker (or yourself), on any day. Sent straight to the server. */
export default function OwnerAddWorkScreen() {
  const router = useRouter();
  const owner = useOwner();
  const data = useOwnerWork();
  const [date, setDate] = useState(todayISO());
  const [who, setWho] = useState<string>(NOBODY);
  const [otherName, setOtherName] = useState('');
  // "Tell the app" when the farm has the form help on (null = off).
  const teller = useWorkTeller();

  // Wait for the saved sign-in before deciding (a reload lands here directly).

  if (!owner.ready) return null;

  if (!owner.farm) return <Redirect href="/" />;
  const badge = modeBadge(owner.farm.role);
  const leave = () => (router.canGoBack() ? router.back() : router.replace('/owner'));

  async function save(d: WorkDraft) {
    const by = who === NOBODY ? null : who === OTHER ? { otherWorker: otherName.trim() || OTHER_DEFAULT } : who;
    const error = await data.add(d, date, by);
    if (!error) leave();
    return error;
  }

  /** What was said fills the day and who here; the work lines go to the form. */
  async function tell(text: string): Promise<WorkTold | string> {
    const r = await (teller as NonNullable<typeof teller>)(text);
    if (typeof r === 'string') return r;
    if (r.date) setDate(r.date);
    if (r.workerId && data.workers.some((w) => w.id === r.workerId)) setWho(r.workerId);
    else if (r.otherWorker) {
      setWho(OTHER);
      setOtherName(r.otherWorker);
    }
    return { lines: r.lines.map((l) => ({ ...l, zoneId: l.zoneId ?? undefined })), note: r.note };
  }

  const extra = (
    <>
      <Field en="Day">
        <DateField value={date} onChange={setDate} />
      </Field>
      <Field en="Who did it?">
        <Chips
          label="Who did it?"
          options={[{ value: NOBODY, en: 'Me' }, ...data.workers.map((w) => ({ value: w.id, en: w.name })), { value: OTHER, en: 'Other' }]}
          value={who}
          onChange={(v) => setWho(v as string)}
        />
        {/* Temporary hires who aren't registered: just a name (how many goes in People below). */}
        {who === OTHER ? (
          <TextField label="Name (optional)" placeholder={OTHER_DEFAULT} value={otherName} onChangeText={setOtherName} maxLength={60} />
        ) : null}
      </Field>
    </>
  );

  return (
    <Screen mode="owner">
      {data.catalog ? (
        <WorkForm catalog={data.catalog} last={data.last} title="Add work" badge={badge} extra={extra} onLeave={leave} onSave={save} tell={teller ? tell : null} />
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
