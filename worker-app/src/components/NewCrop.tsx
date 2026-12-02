import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { api } from '../lib/api';
import { useOwner } from '../lib/owner';
import { farmCan } from '../lib/permissions';
import { recordsStore } from '../lib/records/store';
import type { Crop } from '../lib/types';
import { useMode } from './theme';
import { Banner, Button, TextField, TextLink } from './ui';

/**
 * "+ New crop" under a crop picker, so a missing crop is added right where
 * it's needed instead of on the Crops screen. Owners and Managers with
 * field:write only (hidden for workers and Viewers). Sent straight to the
 * API like the Crops screen (it needs signal, and a clear answer such as
 * "already on the list"); the phone's records copy is then refreshed so
 * every list knows the new crop. `onAdded` gets the new crop to select it.
 */
export function NewCropLink(props: { onAdded: (crop: Crop) => void; /** Prefills the name (e.g. what was searched). */ initialName?: string }) {
  // Worker screens have no owner sign-in (and may sit outside OwnerProvider).
  return useMode() === 'owner' ? <OwnerNewCrop {...props} /> : null;
}

function OwnerNewCrop(props: { onAdded: (crop: Crop) => void; initialName?: string }) {
  const { farm, token } = useOwner();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!farm || !farmCan(farm, 'field:write')) return null;
  const farmId = farm.id;

  if (!open) {
    const typed = props.initialName?.trim();
    return (
      <TextLink
        label={typed ? `New crop “${typed}”` : 'New crop'}
        icon="plus"
        onPress={() => {
          setName(typed ?? '');
          setOpen(true);
        }}
      />
    );
  }

  async function add() {
    const n = name.trim();
    if (!n) {
      setError('Type the crop’s name');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const crop = await api.addCrop(await token(), farmId, { name: n });
      void recordsStore(farmId).sync(true);
      props.onAdded(crop);
      setOpen(false);
      setName('');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not add the crop');
    }
    setBusy(false);
  }

  return (
    <View style={styles.box} testID="new-crop-inline">
      <TextField label="New crop name" accessibilityLabel="New crop name" value={name} onChangeText={setName} autoFocus />
      {error ? <Banner tone="error">{error}</Banner> : null}
      <View style={styles.row}>
        <View style={styles.grow}>
          <Button label="Add crop" icon="plus" busy={busy} onPress={() => void add()} testID="add-crop-inline" />
        </View>
        <View style={styles.grow}>
          <Button
            label="Cancel"
            variant="secondary"
            onPress={() => {
              setOpen(false);
              setError(null);
            }}
          />
        </View>
      </View>
    </View>
  );
}

/** The picker's crops plus any added here, without repeats. */
export function withAdded(crops: Crop[], added: Crop[]): Crop[] {
  const ids = new Set(crops.map((c) => c.id));
  return [...crops, ...added.filter((c) => !ids.has(c.id))];
}

const styles = StyleSheet.create({
  box: { gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  grow: { flex: 1 },
});
