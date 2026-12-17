import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { categoryTiles, expenseBody, expenseForm, expenseProblem, type ExpenseForm } from '../lib/records/expenses';
import type { PendingPhoto } from '../lib/outbox';
import type { Body } from '../lib/records/ops';
import type { ExpenseCategory, ExpenseView } from '../lib/types';
import { BillAdd, SavedInvoices, isBillPdf } from './Bills';
import { AuditText, DateField, EditorActions, Field, Hint, Input, Segmented, Thumbs, recordStyles as rs } from './records';
import { ownerColors as c, radius } from './theme';
import { Tap } from './ui';

/**
 * Add / fix an expense on one screen (Owners and Managers): bills (photos
 * or PDF invoices, `BillAdd`),
 * the amount, what it was for (eight tiles), the day, a note, Paid / To pay.
 */
export function ExpenseEditor(props: {
  expense?: ExpenseView;
  /** The form's fields, and any bill photos added. */
  onSave: (body: Body, photos: PendingPhoto[]) => void;
  onCancel: () => void;
  onDelete?: () => void;
}) {
  const [photos, setPhotos] = useState<PendingPhoto[]>([]);
  const [f, setF] = useState<ExpenseForm>(() => expenseForm(props.expense));
  const [hint, setHint] = useState<string | null>(null);
  const set = (patch: Partial<ExpenseForm>) => setF((x) => ({ ...x, ...patch }));

  function save() {
    const problem = expenseProblem(f);
    setHint(problem);
    if (!problem) props.onSave(expenseBody(f), photos);
  }

  return (
    <View style={rs.editor}>
      <Field en="Bills and invoices" hi="बिल">
        <View style={s.bills}>
          {props.expense ? <Thumbs urls={props.expense.photos.filter((p) => !isBillPdf(p)).map((p) => p.url)} /> : null}
          {props.expense ? <SavedInvoices bills={props.expense.photos} /> : null}
          <BillAdd bills={photos} onChange={setPhotos} hasSaved={!!props.expense?.photos.length} />
        </View>
      </Field>
      <Field en="Amount" hi="रकम">
        <Input label="Amount in rupees" value={f.amount} onChangeText={(amount) => set({ amount })} keyboardType="decimal-pad" prefix="₹" placeholder="0" big />
      </Field>
      <Field en="What for" hi="किस लिए">
        <View style={s.grid}>
          {categoryTiles(f.category).map((t) => {
            const on = t.key === f.category;
            return (
              <Tap
                key={t.key}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={t.en}
                onPress={() => set({ category: t.key as ExpenseCategory })}
                style={[s.tile, on && s.tileOn]}
              >
                <Text style={s.emoji} accessible={false} importantForAccessibility="no">
                  {t.emoji}
                </Text>
                <Text numberOfLines={1} style={[s.tileText, on && s.tileTextOn]}>
                  {t.en}
                </Text>
              </Tap>
            );
          })}
        </View>
      </Field>
      <Field en="Date" hi="तारीख">
        <DateField value={f.date} onChange={(date) => set({ date })} />
      </Field>
      <Field en="Note" hi="नोट">
        <Input label="Note" value={f.note} onChangeText={(note) => set({ note })} placeholder="Shop, what was bought…" multiline />
      </Field>
      <Segmented
        options={[
          { value: 'paid', en: 'Paid' },
          { value: 'due', en: 'To pay' },
        ]}
        value={f.paid ? 'paid' : 'due'}
        onChange={(v) => set({ paid: v === 'paid' })}
      />
      <Hint text={hint} />
      {props.expense ? <AuditText row={props.expense} /> : null}
      <EditorActions onSave={save} onCancel={props.onCancel} onDelete={props.onDelete} />
    </View>
  );
}

const s = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  bills: { gap: 10 },
  tile: {
    width: '23.5%',
    minHeight: 72,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 4,
    borderWidth: 2,
    borderColor: c.border,
    borderRadius: radius.md,
    backgroundColor: c.surface,
  },
  tileOn: { borderColor: c.primary, backgroundColor: c.primaryTint },
  emoji: { fontSize: 24, lineHeight: 30 },
  tileText: { fontSize: 12, fontWeight: '600', color: c.text },
  tileTextOn: { color: c.primary },
});
