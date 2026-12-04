import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '../lib/api';
import { bi } from '../lib/lang';
import { useSession } from '../lib/session';
import { Banner, Button, TextField, TextLink } from './ui';

/**
 * "Change my name" on the worker's Today screen: the name the owner sees
 * on their entries. Sent straight to the API (it needs an answer: another
 * worker may have the name), then kept in the phone's saved login.
 */
export function MyName() {
  const { session, setSession } = useSession();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!session) return null;
  const me = session;

  async function save() {
    setBusy(true);
    setError(null);
    try {
      const saved = await api.renameMe(me.token, name.trim());
      await setSession({ ...me, worker: { ...me.worker, name: saved.name } });
      setEditing(false);
    } catch (e) {
      setError((e as Error).message);
    }
    setBusy(false);
  }

  if (!editing) {
    return (
      <TextLink
        label={bi('Change my name', 'मेरा नाम बदलें')}
        icon="pencil"
        onPress={() => {
          setName(me.worker.name);
          setError(null);
          setEditing(true);
        }}
      />
    );
  }
  return (
    <View style={styles.gap} testID="my-name">
      <TextField label={bi('Your name', 'आपका नाम')} accessibilityLabel="Your name" value={name} onChangeText={setName} maxLength={60} />
      {error ? <Banner tone="error">{error}</Banner> : null}
      <Button label={bi('Save name', 'नाम सेव करें')} onPress={() => void save()} busy={busy} disabled={!name.trim() || name.trim() === me.worker.name} />
      <Button label={bi('Cancel', 'रद्द करें')} variant="secondary" onPress={() => setEditing(false)} />
    </View>
  );
}

const styles = StyleSheet.create({
  gap: { gap: 10, alignSelf: 'stretch' },
});
