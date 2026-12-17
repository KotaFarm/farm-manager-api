import { Redirect, useLocalSearchParams } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { View } from 'react-native';
import { Text } from 'react-native-paper';
import { SavedInvoices, isBillPdf } from '../components/Bills';
import { ExpenseEditor } from '../components/ExpenseEditor';
import { AddButton, Chips, Details, EditSheet, EntryCard, Muted, SyncBar, pullToRefresh, recordStyles as rs, useSavedNotice } from '../components/records';
import { AddMenu, OwnerScroll, SectionTabs, SyncDot } from '../components/ownerNav';
import { Banner, Button, Header, Screen } from '../components/ui';
import { api } from '../lib/api';
import { saveCsv } from '../lib/download';
import { todayISO } from '../lib/draft';
import { PERIODS, type Period } from '../lib/harvest';
import type { PendingPhoto } from '../lib/outbox';
import { useOwner } from '../lib/owner';
import { canSeeExpenses, modeBadge } from '../lib/records/access';
import { categoryInfo, expenseBody, expenseForm, expenseTotals, expensesInPeriod, salesSections } from '../lib/records/expenses';
import { formatDate, formatInr } from '../lib/records/format';
import { compact, diff } from '../lib/records/forms';
import { localId } from '../lib/records/ops';
import { byDay } from '../lib/records/summary';
import { useRecords } from '../lib/records/useRecords';
import type { ExpenseView } from '../lib/types';

/** Expenses shown at first; "Show more" adds this many. */
export const PAGE = 40;

/**
 * Sales tab → Expenses (Owners and Managers only, Gagan, Dec 2026): what the
 * farm spent, by category, and what is still to pay. Rows come from the
 * records copy (the expense sheet's rows too, copied before the app took over); "+ Add" → Expense
 * adds one with a bill photo. Works offline like Sales.
 */
export default function ExpensesScreen() {
  const owner = useOwner();
  const r = useRecords();
  // From "+ Add" → Expense: the new-expense form. From a notification (?expense=<id>): that expense.
  const { add, expense } = useLocalSearchParams<{ add?: string; expense?: string }>();
  const allowed = canSeeExpenses(owner.farm);
  const [period, setPeriod] = useState<Period>('month');
  const [open, setOpenKey] = useState<string | null>(add && allowed ? 'new' : (expense ?? null));
  // A reload or link lands here before the saved sign-in is read: open the form once the role allows it.
  const [addSeen, setAddSeen] = useState(!!add && allowed);
  if (add && allowed && !addSeen) {
    setAddSeen(true);
    setOpenKey((key) => key ?? 'new');
  }
  const [editing, setEditing] = useState(false);
  const setOpen = (key: string | null) => {
    setOpenKey(key);
    setEditing(false);
  };
  const [limit, setLimit] = useState(PAGE);
  const { notify, notice } = useSavedNotice();
  const [exporting, setExporting] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const expenses = r.data.expenses;
  const inPeriod = useMemo(() => expensesInPeriod(expenses, period), [expenses, period]);
  const totals = useMemo(() => expenseTotals(inPeriod), [inPeriod]);

  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  if (!allowed) return <Redirect href="/owner" />;
  const refused = r.ops.filter((o) => o.stuck).length;

  function save(e: ExpenseView | undefined, body: Record<string, unknown>, photos: PendingPhoto[]) {
    const withPhotos = photos.length ? { photos } : {};
    if (e) {
      const before = expenseBody(expenseForm(e));
      const changed = diff(before, body);
      if (Object.keys(changed).length || photos.length) {
        void r.change({ type: 'update', kind: 'expense', id: e.id, body: changed, ...withPhotos });
        notify('Expense saved', () => void r.change({ type: 'update', kind: 'expense', id: e.id, body: diff(body, before) }));
      }
    } else {
      const clientId = r.newClientId();
      void r.change({ type: 'create', kind: 'expense', clientId, body: compact(body), ...withPhotos });
      notify('Expense added', () => {
        const id = r.latest().data.expenses.find((x) => x.clientId === clientId)?.id ?? localId(clientId);
        void r.change({ type: 'delete', kind: 'expense', id });
      });
    }
    setOpen(null);
  }

  /** All expenses as a spreadsheet, from the server (Gagan, Dec 2026: the app is where they live now). */
  async function download(farmId: string) {
    setExporting(true);
    setExportError(null);
    try {
      await saveCsv(`expenses-${todayISO()}.csv`, await api.expensesCsv(await owner.token(), farmId));
    } catch (e) {
      setExportError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setExporting(false);
    }
  }

  function remove(e: ExpenseView) {
    void r.change({ type: 'delete', kind: 'expense', id: e.id });
    setOpen(null);
    notify('Expense deleted', () => void r.change({ type: 'create', kind: 'expense', clientId: r.newClientId(), body: compact(expenseBody(expenseForm(e))) }));
  }

  const openExpense = expenses.find((e) => e.id === open);
  let sheet: { title: string; body: ReactNode; onEdit?: () => void } | null = null;
  if (open === 'new') sheet = { title: 'Add expense', body: <ExpenseEditor onSave={(b, p) => save(undefined, b, p)} onCancel={() => setOpen(null)} /> };
  else if (openExpense)
    sheet = {
      title: 'Expense',
      onEdit: editing ? undefined : () => setEditing(true),
      body: editing ? (
        <ExpenseEditor expense={openExpense} onSave={(b, p) => save(openExpense, b, p)} onCancel={() => setEditing(false)} onDelete={() => remove(openExpense)} />
      ) : (
        <ExpenseDetails expense={openExpense} />
      ),
    };

  return (
    <Screen mode="owner" tab="sales" fab={open === 'new' ? null : <AddMenu here={{ expense: () => setOpen('new') }} />}>
      <Header
        badge={modeBadge(owner.farm.role)}
        title="Money"
        right={<SyncDot syncing={r.syncing} waiting={r.waiting} refused={refused} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />}
      />
      <OwnerScroll testID="records-scroll" contentContainerStyle={rs.body} keyboardShouldPersistTaps="handled" refreshControl={pullToRefresh(() => void r.refresh())}>
        <SectionTabs sections={salesSections(owner.farm)} current="expenses" />
        <SyncBar syncing={r.syncing} waiting={r.waiting} refused={refused} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />
        <Chips row label="Period" options={PERIODS.map((p) => ({ value: p.value, en: p.en }))} value={period} onChange={(v) => v && setPeriod(v as Period)} />
        <View style={rs.summary} testID="expenses-summary">
          <Text style={rs.summaryLabel}>Spent</Text>
          <Text testID="expenses-total" style={rs.summaryValue}>
            {formatInr(totals.amountInr)}
          </Text>
          <Text style={rs.summaryMeta}>
            {totals.count} expense{totals.count === 1 ? '' : 's'}
            {totals.unpaidInr ? ` · ${formatInr(totals.unpaidInr)} still to pay` : ''}
          </Text>
          {totals.byCategory.slice(0, 5).map((g) => (
            <View key={g.key} style={{ gap: 4 }}>
              <View style={rs.summaryRow}>
                <Text style={rs.summaryRowLabel}>{g.label}</Text>
                <Text style={rs.summaryRowValue}>{formatInr(g.amountInr)}</Text>
              </View>
              <View style={[rs.bar, { width: `${Math.max(4, Math.round(g.share * 100))}%` }]} />
            </View>
          ))}
        </View>
        {r.ready && inPeriod.length === 0 ? (
          <Muted>{expenses.length > 0 ? 'No expenses in this period.' : 'No expenses yet. Tap “+ Add”, then Expense, and take a photo of the bill.'}</Muted>
        ) : null}
        {byDay(inPeriod.slice(0, limit), (e) => e.spentOn).map((g) => (
          <View key={g.day} style={{ gap: 8 }}>
            <Text style={rs.dayHeader}>{formatDate(g.day)}</Text>
            {g.rows.map((e) => (
              <EntryCard
                key={e.id}
                title={`${categoryInfo(e.category).emoji} ${categoryInfo(e.category).en}${e.paid ? '' : ' · to pay'}`}
                details={[invoiceLabel(e.photos.filter(isBillPdf).length)]}
                by={e.enteredByLabel}
                photos={e.photos.filter((p) => !isBillPdf(p)).length}
                note={e.notes}
                value={formatInr(e.amountInr)}
                pending={r.pending.has(e.id)}
                error={r.errors.get(e.id)}
                onPress={() => setOpen(e.id)}
              />
            ))}
          </View>
        ))}
        {inPeriod.length > limit ? <AddButton label={`Show more (${inPeriod.length - limit})`} onPress={() => setLimit(limit + PAGE)} /> : null}
        <Button label="Download all (spreadsheet)" variant="secondary" busy={exporting} onPress={() => void download(owner.farm!.id)} testID="expenses-download" />
        {exportError ? <Banner tone="error">{exportError}</Banner> : null}
      </OwnerScroll>
      <EditSheet visible={!!sheet} title={sheet?.title ?? ''} onClose={() => setOpen(null)} onEdit={sheet?.onEdit}>
        {sheet?.body}
      </EditSheet>
      {notice}
    </Screen>
  );
}

/** "PDF invoice" / "2 PDF invoices" on a row, nothing without one. */
export function invoiceLabel(n: number): string | null {
  return n ? (n === 1 ? 'PDF invoice' : `${n} PDF invoices`) : null;
}

/** One expense, read only: bill photos first, then PDF invoices with Open, then day, what for, amount, paid or not, note, who. */
function ExpenseDetails({ expense: e }: { expense: ExpenseView }) {
  return (
    <Details
      photos={e.photos.filter((p) => !isBillPdf(p)).map((p) => p.url)}
      files={<SavedInvoices bills={e.photos} />}
      rows={[
        ['Date', formatDate(e.spentOn)],
        ['What for', categoryInfo(e.category).en],
        ['Amount', formatInr(e.amountInr)],
        ['Paid', e.paid ? 'Paid' : 'Still to pay'],
        ['From', e.fromSheet ? 'Expense sheet (before Dec 17 2026)' : null],
      ]}
      note={e.notes}
      audit={e}
    />
  );
}
