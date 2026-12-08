import { useState } from 'react';
import { View } from 'react-native';
import { searchCrops } from '../lib/cropSuggest';
import { cropParts } from '../lib/lang';
import type { Crop } from '../lib/types';
import { NewCropLink, withAdded } from './NewCrop';
import { Chips, Muted, PickChips, SearchBox } from './records';

/**
 * The owner forms' crop picker (sale, planting, tree): a search box always
 * on top (English or Hindi name, starts-with first), the usual crops first
 * (`ranked`) with the rest behind "All N", and "+ New crop" (prefilled with
 * what was searched when nothing matches). Works from the phone's copy, so
 * it's instant and offline.
 */
export function CropPicker(props: {
  crops: Crop[];
  value: string | null;
  onChange: (cropId: string | null) => void;
  /** Crop ids to offer first (most used / most recent). */
  ranked?: string[];
  allowClear?: boolean;
  /** What the list is called ("Crop", "Species"). */
  label?: string;
}) {
  const [query, setQuery] = useState('');
  const [added, setAdded] = useState<Crop[]>([]);
  const crops = withAdded(props.crops, added);
  const label = props.label ?? 'Crop';
  const searching = query.trim() !== '';
  const found = searching ? searchCrops(crops, query) : [];
  // Hindi name first (Gagan, Dec 2026), English after it: `cropParts` with owner on.
  const toOption = (c: Crop) => {
    const name = cropParts(c.name, c.localName, true);
    return { value: c.id, en: c.name, hi: c.localName, shown: name.second ? `${name.main} · ${name.second}` : undefined };
  };

  return (
    <View style={{ gap: 6 }}>
      <SearchBox value={query} onChangeText={setQuery} placeholder={`Search ${label.toLowerCase()}`} />
      {searching ? (
        found.length ? (
          <Chips
            label={label}
            options={found.map(toOption)}
            value={props.value}
            allowClear={props.allowClear}
            onChange={(id) => {
              props.onChange(id);
              setQuery('');
            }}
          />
        ) : (
          <Muted>{`No ${label.toLowerCase()} matches “${query.trim()}”`}</Muted>
        )
      ) : (
        <PickChips label={label} options={crops.map(toOption)} ranked={props.ranked} value={props.value} onChange={props.onChange} allowClear={props.allowClear} search={false} />
      )}
      <NewCropLink
        initialName={searching && !found.length ? query : undefined}
        onAdded={(crop) => {
          setAdded((xs) => [...xs, crop]);
          setQuery('');
          props.onChange(crop.id);
        }}
      />
    </View>
  );
}
