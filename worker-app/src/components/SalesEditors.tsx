import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { customerBody, customerForm, customerProblem, saleBody, saleForm, saleProblem, type CustomerForm, type SaleForm } from '../lib/records/forms';
import type { Body } from '../lib/records/ops';
import type { Crop, CustomerView, SaleView } from '../lib/types';
import { AuditText, Chips, DateField, EditorActions, Field, Hint, Input, Muted, SearchBox, recordStyles as rs } from './records';
import { CropPicker } from './CropPicker';
import { Button, TextLink } from './ui';

/** The buyer chip for a market sale (someone took produce out to sell). */
const MARKET = 'market';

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
  /** Quick-add a buyer (name, and contact / location if typed); returns its (local) id. */
  onNewCustomer: (name: string, more?: { phone?: string; location?: string }) => string;
}) {
  const [f, setF] = useState<SaleForm>(() => saleForm(props.sale));
  const [hint, setHint] = useState<string | null>(null);
  const [find, setFind] = useState('');
  const set = (patch: Partial<SaleForm>) => setF((x) => ({ ...x, ...patch }));

  const crops = props.crops.filter((c) => c.category !== 'TREE');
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
  // The picked buyer's contact and location, so the right one is easy to confirm.
  const chosenInfo = chosen ? [chosen.phone, chosen.location].filter(Boolean).join(' · ') : '';
  const exact = active.some((c) => c.name.toLowerCase() === q);
  // "+ New buyer": name, contact and location in place; saved with the sale (works offline).
  const [adding, setAdding] = useState(false);
  const [newName, setNewName] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newPlace, setNewPlace] = useState('');
  const [nameHint, setNameHint] = useState<string | null>(null);

  function closeAdd() {
    setAdding(false);
    setNewName('');
    setNewPhone('');
    setNewPlace('');
    setNameHint(null);
  }

  function addBuyer() {
    const name = newName.trim().replace(/\s+/g, ' ');
    if (!name) {
      setNameHint('Type the buyer’s name');
      return;
    }
    const problem = customerProblem({ name, phone: newPhone, location: newPlace });
    if (problem) {
      setNameHint(problem);
      return;
    }
    // Same name already on the list (also a turned-off one): pick it instead of a duplicate.
    const same = props.customers.find((c) => c.name.trim().toLowerCase() === name.toLowerCase());
    const { phone, location } = customerBody({ name, phone: newPhone, location: newPlace });
    const more = { ...(phone ? { phone: phone as string } : {}), ...(location ? { location: location as string } : {}) };
    set({ market: false, customerId: same ? same.id : props.onNewCustomer(name, more) });
    closeAdd();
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
        <CropPicker crops={crops} ranked={props.topCrops} value={f.cropId} onChange={(cropId) => set({ cropId })} allowClear />
      </Field>
      <Field en="Kilograms" hi="किलो (optional)">
        <Input label="Kilograms sold" value={f.kg} onChangeText={(kg) => set({ kg })} keyboardType="decimal-pad" suffix="kg" placeholder="—" />
      </Field>
      <Field en="Buyer" hi="ग्राहक">
        <SearchBox value={find} onChangeText={setFind} placeholder="Find or add a buyer" />
        <Chips
          label="Buyer"
          options={[
            { value: '', en: 'Walk-in', hi: 'फुटकर' },
            { value: MARKET, en: 'Market', hi: 'बाज़ार' },
            ...shown.map((c) => ({ value: c.id, en: c.name })),
          ]}
          value={f.market ? MARKET : (f.customerId ?? '')}
          onChange={(v) => set(v === MARKET ? { market: true, customerId: null } : { market: false, customerId: v || null })}
        />
        {chosenInfo ? <Muted>{chosenInfo}</Muted> : null}
        {q && !exact ? (
          <Chips
            label="Add buyer"
            options={[{ value: 'new', en: `+ Add “${find.trim()}”`, hi: 'नया ग्राहक' }]}
            value={null}
            onChange={() => {
              set({ market: false, customerId: props.onNewCustomer(find.trim()) });
              setFind('');
            }}
          />
        ) : null}
        {adding ? (
          <View style={rs.editor} testID="new-buyer-inline">
            <Input label="New buyer name" value={newName} onChangeText={setNewName} placeholder="e.g. Sunita" autoFocus />
            <Input label="New buyer contact" value={newPhone} onChangeText={setNewPhone} keyboardType="phone-pad" placeholder="Contact number · संपर्क (optional)" />
            <Input label="New buyer location" value={newPlace} onChangeText={setNewPlace} placeholder="Location · जगह (optional), e.g. Kota" />
            <Hint text={nameHint} />
            <View style={styles.row}>
              <View style={styles.grow}>
                <Button label="Add buyer" icon="plus" onPress={addBuyer} testID="add-buyer-inline" />
              </View>
              <View style={styles.grow}>
                <Button
                  label="Cancel"
                  variant="secondary"
                  onPress={closeAdd}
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

/** Customer editor: name, contact (phone), location; existing ones can be turned off. */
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
      <Field en="Contact" hi="संपर्क">
        <Input label="Contact number" value={f.phone} onChangeText={(phone) => set({ phone })} keyboardType="phone-pad" placeholder="e.g. 98765 43210" />
      </Field>
      <Field en="Location" hi="जगह">
        <Input label="Location" value={f.location} onChangeText={(location) => set({ location })} placeholder="Village or town, e.g. Kota" />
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
