import { Redirect, useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState, type ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import { pullToRefresh, AddButton, Chips, Details, EditSheet, EntryCard, GroupCard, Muted, RecordCard, SyncBar, recordStyles as rs, useSavedNotice } from './records';
import { CustomerEditor, SaleEditor } from './SalesEditors';
import { FeatureTip } from './FeatureTip';
import { AddFab, AddMenu, SectionTabs, SyncDot, OwnerScroll } from './ownerNav';
import { Header, Screen, Tap, TextLink } from './ui';
import { ownerColors } from './theme';
import { PERIODS, formatKgShort, type Period } from '../lib/harvest';
import { useOwner } from '../lib/owner';
import { formatDate, formatInr, formatKg, formatMonth, perKgLabel } from '../lib/records/format';
import { compact, diff, saleBody, saleForm, customerBody, customerForm } from '../lib/records/forms';
import { localId } from '../lib/records/ops';
import { buyerLabel, byDay, customerStats, firstMonth, mostUsed, regulars, salesInMonth, salesInPeriod, salesMonths, salesTotals } from '../lib/records/summary';
import { canSeeSales, modeBadge } from '../lib/records/access';
import { salesSections } from '../lib/records/expenses';
import { useRecords } from '../lib/records/useRecords';
import type { CustomerView, SaleView } from '../lib/types';

/** Sales shown at first; "Show more" adds this many. */
export const PAGE = 40;

/** The period chips plus "By month", which opens a row of months (Gagan, Jan 2027). */
const [THIS_MONTH, ...LONGER] = PERIODS;
const SALES_PERIODS: { value: Period | 'pick'; en: string }[] = [THIS_MONTH, { value: 'pick', en: 'By month' }, ...LONGER];

/**
 * Owner screens for sales (the Sales tab, daily) and customers (More → Farm
 * setup → Customers, rarely changed). One component, so both share the same
 * copy on the phone and editors. A tapped sale or customer opens read only;
 * the sheet's pencil opens the form. Every change says Saved, with Undo; works offline.
 */
/** A day's heading note on Sales: "₹60", or "₹110 · 2 sales". */
export function salesDayTotal(rows: SaleView[]): string {
  const amount = formatInr(rows.reduce((sum, s) => sum + s.amountInr, 0));
  return rows.length > 1 ? `${amount} · ${rows.length} sales` : amount;
}

export function SalesAndCustomers({ view: tab }: { view: 'sales' | 'customers' }) {
  const router = useRouter();
  const owner = useOwner();
  const r = useRecords();
  // From "+ Add" → Sale: open the new-sale form at once. From Today's latest sales (?sale=<id>): open that sale.
  const { add, sale } = useLocalSearchParams<{ add?: string; sale?: string }>();
  const [period, setPeriod] = useState<Period | 'pick'>('month');
  const [pickedMonth, setPickedMonth] = useState<string | null>(null);
  const [open, setOpenKey] = useState<string | null>(add && r.can.sales ? 'new-sale' : sale ? `sale:${sale}` : null);
  // A reload or link lands here before the saved sign-in is read: open the form once the role allows it.
  const [addSeen, setAddSeen] = useState(!!add && r.can.sales);
  if (add && r.can.sales && !addSeen) {
    setAddSeen(true);
    setOpenKey((key) => key ?? 'new-sale');
  }
  // An existing sale or customer opens read only; the pencil turns this on.
  const [editing, setEditing] = useState(false);
  const setOpen = (key: string | null) => {
    setOpenKey(key);
    setEditing(false);
  };
  const [limit, setLimit] = useState(PAGE);
  const { notify, notice } = useSavedNotice();

  const { sales, customers, crops } = r.data;
  const months = useMemo(() => salesMonths(sales), [sales]);
  // A month whose last sale was deleted or moved is no longer listed: fall back.
  const month = pickedMonth && months.includes(pickedMonth) ? pickedMonth : firstMonth(months);
  const inPeriod = useMemo(() => (period === 'pick' ? salesInMonth(sales, month) : salesInPeriod(sales, period)), [sales, period, month]);
  const totals = useMemo(() => salesTotals(inPeriod), [inPeriod]);
  const stats = useMemo(() => customerStats(sales), [sales]);
  const regularIds = useMemo(() => regulars(sales), [sales]);
  const topCrops = useMemo(() => mostUsed(sales, (s) => s.crop?.id), [sales]);

  // Wait for the saved sign-in before deciding (a reload lands here directly).
  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  if (!canSeeSales(owner.farm)) return <Redirect href="/owner" />;
  const refused = r.ops.filter((o) => o.stuck).length;

  function newCustomer(name: string, more: { phone?: string; location?: string } = {}): string {
    const clientId = r.newClientId();
    void r.change({ type: 'create', kind: 'customer', clientId, body: { name, ...more } });
    return localId(clientId);
  }

  /** Undo a new sale: delete it by the id it has now (local until sent, then the server's). */
  const undoNewSale = (clientId: string) => () => {
    const id = r.latest().data.sales.find((x) => x.clientId === clientId)?.id ?? localId(clientId);
    void r.change({ type: 'delete', kind: 'sale', id });
  };

  function saveSale(sale: SaleView | undefined, body: Record<string, unknown>) {
    if (sale) {
      const before = saleBody(saleForm(sale));
      const changed = diff(before, body);
      if (Object.keys(changed).length) {
        void r.change({ type: 'update', kind: 'sale', id: sale.id, body: changed });
        notify('Sale saved', () => void r.change({ type: 'update', kind: 'sale', id: sale.id, body: diff(body, before) }));
      }
    } else {
      const clientId = r.newClientId();
      void r.change({ type: 'create', kind: 'sale', clientId, body: compact(body) });
      notify('Sale added', undoNewSale(clientId));
    }
    setOpen(null);
  }

  function saveCustomer(c: CustomerView | undefined, body: Record<string, unknown>) {
    if (c) {
      const before = customerBody(customerForm(c));
      const changed = diff(before, body);
      if (Object.keys(changed).length) {
        void r.change({ type: 'update', kind: 'customer', id: c.id, body: changed });
        notify('Customer saved', () => void r.change({ type: 'update', kind: 'customer', id: c.id, body: diff(body, before) }));
      }
    } else {
      void r.change({ type: 'create', kind: 'customer', clientId: r.newClientId(), body: compact(body) });
      notify('Customer added');
    }
    setOpen(null);
  }

  function deleteSale(s: SaleView) {
    void r.change({ type: 'delete', kind: 'sale', id: s.id });
    setOpen(null);
    notify('Sale deleted', () => void r.change({ type: 'create', kind: 'sale', clientId: r.newClientId(), body: compact(saleBody(saleForm(s))) }));
  }

  function toggleCustomer(c: CustomerView) {
    void r.change({ type: 'update', kind: 'customer', id: c.id, body: { active: !c.active } });
    notify(c.active ? 'Customer turned off' : 'Customer turned on', () => void r.change({ type: 'update', kind: 'customer', id: c.id, body: { active: c.active } }));
  }

  const saleEditor = (s?: SaleView) => (
    <SaleEditor
      sale={s}
      crops={crops}
      customers={customers}
      regulars={regularIds}
      topCrops={topCrops}
      onSave={(body) => saveSale(s, body)}
      onCancel={s ? () => setEditing(false) : () => setOpen(null)}
      onDelete={s ? () => deleteSale(s) : undefined}
      onNewCustomer={newCustomer}
    />
  );

  // On Money (Sales), the same "+ Add" sheet as every tab; its Sale opens the form here.
  function fab() {
    if (tab === 'sales') return open === 'new-sale' ? null : <AddMenu here={{ sale: () => setOpen('new-sale') }} />;
    if (!r.can.sales) return null;
    return open === 'new-customer' ? null : <AddFab label="Buyer" onPress={() => setOpen('new-customer')} testID="new-customer" />;
  }

  // Sales and customers are numbered separately, so the open one is named with its kind.
  const openSale = sales.find((s) => `sale:${s.id}` === open);
  const openCustomer = customers.find((c) => `customer:${c.id}` === open);
  const edit = r.can.sales && editing;
  const pencil = r.can.sales && !editing ? () => setEditing(true) : undefined;
  let sheet: { title: string; body: ReactNode; onEdit?: () => void } | null = null;
  if (open === 'new-sale') sheet = { title: 'New sale', body: saleEditor() };
  else if (open === 'new-customer') sheet = { title: 'New customer', body: <CustomerEditor onSave={(b) => saveCustomer(undefined, b)} onCancel={() => setOpen(null)} /> };
  else if (openSale) sheet = { title: 'Sale', body: edit ? saleEditor(openSale) : <SaleDetails sale={openSale} customers={customers} />, onEdit: pencil };
  else if (openCustomer) {
    const st = stats.get(openCustomer.id);
    sheet = {
      title: openCustomer.name,
      onEdit: pencil,
      body: edit ? (
        <CustomerEditor customer={openCustomer} onSave={(b) => saveCustomer(openCustomer, b)} onCancel={() => setEditing(false)} onToggleActive={() => toggleCustomer(openCustomer)} />
      ) : (
        <Details
          rows={[
            ['Contact', openCustomer.phone],
            ['Location', openCustomer.location],
            ['Sales', st ? `${st.count} · ${formatInr(st.amountInr)}` : 'None yet'],
            ['Status', openCustomer.active ? null : 'Turned off'],
          ]}
          audit={openCustomer}
        />
      ),
    };
  }

  return (
    <Screen mode="owner" tab={tab === 'sales' ? 'sales' : 'menu'} fab={fab()}>
      <Header
        badge={modeBadge(owner.farm.role)}
        title={tab === 'sales' ? (salesSections(owner.farm).length ? 'Money' : 'Sales') : 'Buyers'}
        subtitle={tab === 'customers' ? `${customers.filter((c) => c.active).length} active` : undefined}
        onBack={tab === 'customers' ? () => (router.canGoBack() ? router.back() : router.replace('/more')) : undefined}
        right={<SyncDot syncing={r.syncing} waiting={r.waiting} refused={refused} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />} />
      <OwnerScroll testID="records-scroll"
        contentContainerStyle={rs.body}
        keyboardShouldPersistTaps="handled"
        refreshControl={pullToRefresh(() => void r.refresh())}
      >
        <SyncBar syncing={r.syncing} waiting={r.waiting} refused={refused} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />

        {tab === 'sales' ? (
          <>
            <SectionTabs sections={salesSections(owner.farm)} current="sales" />
            {/* Announced under the switch, where Expenses is (Owners and Managers). */}
            <FeatureTip id="2026-12-expenses" />
            <Chips row label="Period" options={SALES_PERIODS} value={period} onChange={(v) => setPeriod(v as Period | 'pick')} />
            {period === 'pick' && months.length ? (
              <Chips row label="Month" options={months.map((m) => ({ value: m, en: formatMonth(m) }))} value={month} onChange={setPickedMonth} />
            ) : null}
            <View style={rs.summary} testID="sales-summary">
              <Text style={rs.summaryLabel}>Received</Text>
              <Text testID="sales-total" style={rs.summaryValue}>
                {formatInr(totals.amountInr)}
              </Text>
              <Text style={rs.summaryMeta}>
                {totals.count} sale{totals.count === 1 ? '' : 's'}
                {totals.quantityKg ? ` · ${formatKgShort(totals.quantityKg)}` : ''}
              </Text>
              {totals.byCrop.slice(0, 4).map((g) => {
                const row = (
                  <View style={{ gap: 4 }}>
                    <View style={rs.summaryRow}>
                      <Text style={rs.summaryRowLabel}>{g.label}</Text>
                      {g.perKg !== null ? <Text style={styles.perKg}>{perKgLabel(g.perKg)}</Text> : null}
                      <Text style={rs.summaryRowValue}>
                        {formatInr(g.amountInr)}
                        {g.key !== 'other' ? ' ›' : ''}
                      </Text>
                    </View>
                    <View style={[rs.bar, { width: `${Math.max(4, Math.round(g.share * 100))}%` }]} />
                  </View>
                );
                // A crop opens its price by month; "Other goods" has none.
                return g.key === 'other' ? (
                  <View key={g.key}>{row}</View>
                ) : (
                  <Tap
                    key={g.key}
                    onPress={() => router.push(`/sale-prices?crop=${g.key}`)}
                    accessibilityRole="button"
                    accessibilityLabel={`${g.label}: price by month`}
                    testID={`sales-crop-${g.key}`}
                  >
                    {row}
                  </Tap>
                );
              })}
              {totals.byCrop.length ? <TextLink label="Prices by month" icon="calendar" onPress={() => router.push('/sale-prices')} /> : null}
            </View>
            <FeatureTip id="2026-12-crop-prices" />

            {r.can.sales ? null : (
              <Muted>You can look, not change. Adding sales needs Write on Sales (ask the Owner).</Muted>
            )}

            {r.ready && inPeriod.length === 0 ? (
              <Muted>
                {sales.length > 0
                  ? 'No sales in this period.'
                  : r.can.sales
                    ? 'No sales yet. Tap “+ Add”, then Sale; you can add the buyer in the same form.'
                    : 'No sales yet. They show here as soon as someone records one.'}
              </Muted>
            ) : null}
            {byDay(inPeriod.slice(0, limit), (s) => s.saleDate).map((g) => (
              <GroupCard key={g.day} title={formatDate(g.day)} note={salesDayTotal(g.rows)}>
                {g.rows.map((s) => (
                  <EntryCard
                    flat
                    key={s.id}
                    title={`${s.crop?.name ?? 'Other goods'} · ${buyerLabel(s)}`}
                    details={[s.quantityKg ? formatKgShort(s.quantityKg) : null]}
                    by={s.enteredByLabel}
                    note={s.notes}
                    value={formatInr(s.amountInr)}
                    pending={r.pending.has(s.id)}
                    error={r.errors.get(s.id)}
                    onPress={() => setOpen(`sale:${s.id}`)}
                  />
                ))}
              </GroupCard>
            ))}
            {inPeriod.length > limit ? <AddButton label={`Show more (${inPeriod.length - limit})`} onPress={() => setLimit(limit + PAGE)} /> : null}
          </>
        ) : (
          <>
            {r.ready && customers.length === 0 ? <Muted>{r.can.sales ? 'No buyers yet. Tap “+ Buyer”, or add a buyer from the sale form.' : 'No buyers yet.'}</Muted> : null}
            {customers.map((c) => {
              const st = stats.get(c.id);
              return (
                <RecordCard
                  key={c.id}
                  title={c.active ? c.name : `${c.name} (off)`}
                  subtitle={[c.phone, c.location, st ? `${st.count} sale${st.count === 1 ? '' : 's'}` : 'No sales yet'].filter(Boolean).join(' · ')}
                  value={st ? formatInr(st.amountInr) : null}
                  pending={r.pending.has(c.id)}
                  error={r.errors.get(c.id)}
                  onPress={() => setOpen(`customer:${c.id}`)}
                />
              );
            })}
          </>
        )}
      </OwnerScroll>
      <EditSheet visible={!!sheet} title={sheet?.title ?? ''} onClose={() => setOpen(null)} onEdit={sheet?.onEdit}>
        {sheet?.body}
      </EditSheet>
      {notice}
    </Screen>
  );
}

/** One sale, read only: day, what, buyer (with contact and location), how much, amount, note, who. */
function SaleDetails({ sale: s, customers }: { sale: SaleView; customers: CustomerView[] }) {
  const buyer = s.customer ? customers.find((c) => c.id === s.customer?.id) : undefined;
  return (
    <Details
      rows={[
        ['Date', formatDate(s.saleDate)],
        ['Crop', s.crop?.name ?? 'Other goods'],
        ['Buyer', buyerLabel(s)],
        ['Buyer contact', buyer?.phone ?? null],
        ['Buyer location', buyer?.location ?? null],
        ['Quantity', s.quantityKg ? formatKg(s.quantityKg) : null],
        ['Amount', formatInr(s.amountInr)],
      ]}
      note={s.notes}
      audit={s}
    />
  );
}

const styles = StyleSheet.create({
  perKg: { fontSize: 13, color: ownerColors.muted },
});
