import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { customerBody, customerForm, customerProblem, saleBody, saleForm, saleProblem, type CustomerForm, type SaleForm } from '../lib/records/forms';
import type { Body } from '../lib/records/ops';
import type { Crop, CustomerView, SaleView } from '../lib/types';
import { AuditText, Chips, PickChips, DateField, EditorActions, Field, Hint, Input, SearchBox, recordStyles as rs } from './records';
import { NewCropLink, withAdded } from './NewCrop';
import { Button, TextLink } from './ui';

/** How many customers to show as chips before asking to search. */
export const CUSTOMER_CHIPS = 8;

/**
 * Sale editor, opened in place in the list. Amount first (the one thing
 * every sale has), then crop, kilograms, buyer, note.
 */
export function SaleEditor(props: {
  sale?: SaleView;
  crops: Crop[];
  customers: CustomerView[];
  /** Most-used customer ids first, to put regulars on the chips. */
  regulars: string[];
  /** Most-sold crop ids first. */
  topCrops?: string[];
  onSave: (body: Body, form: SaleForm) => void;
  onCancel: () => void;
  onDelete?: () => void;
  /** Quick-add a buyer by name; returns its (local) id. */
  onNewCustomer: (name: string) => string;
}) {
  const [f, setF] = useState<SaleForm>(() => saleForm(props.sale));
  const [hint, setHint] = useState<string | null>(null);
  const [find, setFind] = useState('');
  const set = (patch: Partial<SaleForm>) => setF((x) => ({ ...x, ...patch }));

  const [added, setAdded] = useState<Crop[]>([]);
  const crops = withAdded(props.crops, added).filter((c) => c.category !== 'TREE');
  const active = props.customers.filter((c) => c.active || c.id === f.customerId);
  const q = find.trim().toLowerCase();
  const rank = (id: string) => {
    const i = props.regulars.indexOf(id);
    return i === -1 ? Number.MAX_SAFE_INTEGER : i;
  };
  const shown = q
    ? active.filter((c) => c.name.toLowerCase().includes(q) || (c.phone ?? '').includes(q))
    : [...active].sort((a, b) => rank(a.id) - rank(b.id)).slice(0, CUSTOMER_CHIPS);
  const chosen = active.find((c) => c.id === f.customerId);
  if (chosen && !shown.includes(chosen)) shown.unshift(chosen);
  const exact = active.some((c) => c.name.toLowerCase() === q);
  // "+ New buyer": type a name in place; it is saved with the sale (works offline).
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [nameHint, setNameHint] = useState<string | null>(null);

  function addBuyer() {
    const name = newName.trim().replace(/\s+/g, ' ');
    if (!name) {
      setNameHint('Type the buyer’s name');
      return;
    }
    // Same name already on the list (also a turned-off one): pick it instead of a duplicate.
    const same = props.customers.find((c) => c.name.trim().toLowerCase() === name.toLowerCase());
    set({ customerId: same ? same.id : props.onNewCustomer(name) });
    setAdding(false);
    setNewName('');
    setNameHint(null);
    setFind('');
  }

  function save() {
    const problem = saleProblem(f);
    setHint(problem);
    if (!problem) props.onSave(saleBody(f), f);
  }

  return (
    <View style={rs.editor}>
      <Field en="Amount received" hi="मिली रकम">
        <Input label="Amount in rupees" value={f.amount} onChangeText={(amount) => set({ amount })} keyboardType="decimal-pad" prefix="₹" placeholder="0" big autoFocus={!props.sale} />
      </Field>
      <Field en="Date" hi="तारीख">
        <DateField value={f.date} onChange={(date) => set({ date })} />
      </Field>
      <Field en="What was sold" hi="क्या बेचा">
        <PickChips label="Crop" options={crops.map((c) => ({ value: c.id, en: c.name, hi: c.localName }))} ranked={props.topCrops} value={f.cropId} onChange={(cropId) => set({ cropId })} allowClear />
        <NewCropLink
          onAdded={(crop) => {
            setAdded((xs) => [...xs, crop]);
            set({ cropId: crop.id });
          }}
        />
      </Field>
      <Field en="Kilograms" hi="किलो (optional)">
        <Input label="Kilograms sold" value={f.kg} onChangeText={(kg) => set({ kg })} keyboardType="decimal-pad" suffix="kg" placeholder="—" />
      </Field>
      <Field en="Buyer" hi="ग्राहक">
        <SearchBox value={find} onChangeText={setFind} placeholder="Find or add a buyer" />
        <Chips
          label="Buyer"
          options={[{ value: '', en: 'Walk-in', hi: 'फुटकर' }, ...shown.map((c) => ({ value: c.id, en: c.name }))]}
          value={f.customerId ?? ''}
          onChange={(v) => set({ customerId: v || null })}
        />
        {q && !exact ? (
          <Chips
            label="Add buyer"
            options={[{ value: 'new', en: `+ Add “${find.trim()}”`, hi: 'नया ग्राहक' }]}
            value={null}
            onChange={() => {
              set({ customerId: props.onNewCustomer(find.trim()) });
              setFind('');
            }}
          />
        ) : null}
        {adding ? (
          <View style={rs.editor} testID="new-buyer-inline">
            <Input label="New buyer name" value={newName} onChangeText={setNewName} placeholder="e.g. Sunita" autoFocus />
            <Hint text={nameHint} />
            <View style={styles.row}>
              <View style={styles.grow}>
                <Button label="Add buyer" icon="plus" onPress={addBuyer} testID="add-buyer-inline" />
              </View>
              <View style={styles.grow}>
                <Button
                  label="Cancel"
                  variant="secondary"
                  onPress={() => {
                    setAdding(false);
                    setNameHint(null);
                  }}
                />
              </View>
            </View>
          </View>
        ) : (
          <TextLink
            label="New buyer"
            icon="plus"
            onPress={() => {
              setNewName(find.trim());
              setAdding(true);
            }}
          />
        )}
      </Field>
      <Field en="Note" hi="नोट">
        <Input label="Note" value={f.note} onChangeText={(note) => set({ note })} placeholder="e.g. paid by UPI" multiline />
      </Field>
      <Hint text={hint} />
      {props.sale ? <AuditText row={props.sale} /> : null}
      <EditorActions onSave={save} onCancel={props.onCancel} onDelete={props.onDelete} />
    </View>
  );
}

/** Customer editor: name, phone, place; existing ones can be turned off. */
export function CustomerEditor(props: {
  customer?: CustomerView;
  onSave: (body: Body) => void;
  onCancel: () => void;
  onToggleActive?: () => void;
}) {
  const [f, setF] = useState<CustomerForm>(() => customerForm(props.customer));
  const [hint, setHint] = useState<string | null>(null);
  const set = (patch: Partial<CustomerForm>) => setF((x) => ({ ...x, ...patch }));

  function save() {
    const problem = customerProblem(f);
    setHint(problem);
    if (!problem) props.onSave(customerBody(f));
  }

  return (
    <View style={rs.editor}>
      <Field en="Name" hi="नाम">
        <Input label="Customer name" value={f.name} onChangeText={(name) => set({ name })} autoFocus={!props.customer} />
      </Field>
      <Field en="Phone" hi="फ़ोन">
        <Input label="Phone" value={f.phone} onChangeText={(phone) => set({ phone })} keyboardType="phone-pad" placeholder="—" />
      </Field>
      <Field en="Village / town" hi="गाँव / शहर">
        <Input label="Village or town" value={f.location} onChangeText={(location) => set({ location })} placeholder="e.g. Kota" />
      </Field>
      {props.customer && props.onToggleActive ? (
        <Chips
          label="Active"
          options={[
            { value: 'on', en: 'Active', hi: 'चालू' },
            { value: 'off', en: 'Turned off', hi: 'बंद' },
          ]}
          value={props.customer.active ? 'on' : 'off'}
          onChange={(v) => {
            if ((v === 'on') !== props.customer?.active) props.onToggleActive?.();
          }}
        />
      ) : null}
      <Hint text={hint} />
      {props.customer ? <AuditText row={props.customer} /> : null}
      <EditorActions onSave={save} onCancel={props.onCancel} />
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', gap: 8 },
  grow: { flex: 1 },
});
