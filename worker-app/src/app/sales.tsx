import { Redirect, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { Text } from 'react-native-paper';
import { pullToRefresh, AddButton, Chips, Muted, ReadOnly, RecordCard, Segmented, SyncBar, recordStyles as rs } from '../components/records';
import { CustomerEditor, SaleEditor } from '../components/SalesEditors';
import { AddFab, SyncDot } from '../components/ownerNav';
import { Header, Screen } from '../components/ui';
import { PERIODS, type Period } from '../lib/harvest';
import { useOwner } from '../lib/owner';
import { formatDate, formatInr, formatKg } from '../lib/records/format';
import { compact, diff, saleBody, saleForm, customerBody, customerForm } from '../lib/records/forms';
import { localId } from '../lib/records/ops';
import { byDay, customerStats, mostUsed, regulars, salesInPeriod, salesTotals } from '../lib/records/summary';
import { canSeeSales, modeBadge } from '../lib/records/access';
import { useRecords } from '../lib/records/useRecords';
import type { CustomerView, SaleView } from '../lib/types';

/** Sales shown at first; "Show more" adds this many. */
export const PAGE = 40;

/** Owner screen: sales with totals, and customers. Everything edits in place and works offline. */
export default function SalesScreen() {
  const owner = useOwner();
  const r = useRecords();
  // From the Today tab's "+ Add": open the new-sale form at once.
  const { add } = useLocalSearchParams<{ add?: string }>();
  const [tab, setTab] = useState<'sales' | 'customers'>('sales');
  const [period, setPeriod] = useState<Period>('month');
  const [open, setOpen] = useState<string | null>(add && r.can.sales ? 'new-sale' : null);
  const [limit, setLimit] = useState(PAGE);

  const { sales, customers, crops } = r.data;
  const inPeriod = useMemo(() => salesInPeriod(sales, period), [sales, period]);
  const totals = useMemo(() => salesTotals(inPeriod), [inPeriod]);
  const stats = useMemo(() => customerStats(sales), [sales]);
  const regularIds = useMemo(() => regulars(sales), [sales]);
  const topCrops = useMemo(() => mostUsed(sales, (s) => s.crop?.id), [sales]);

  // Wait for the saved sign-in before deciding (a reload lands here directly).
  if (!owner.ready) return null;
  if (!owner.farm) return <Redirect href="/" />;
  if (!canSeeSales(owner.farm)) return <Redirect href="/owner" />;
  const toggle = (id: string) => setOpen((o) => (o === id ? null : id));
  const refused = r.ops.filter((o) => o.stuck).length;

  function newCustomer(name: string): string {
    const clientId = r.newClientId();
    void r.change({ type: 'create', kind: 'customer', clientId, body: { name } });
    return localId(clientId);
  }

  function saveSale(sale: SaleView | undefined, body: Record<string, unknown>) {
    if (sale) {
      const changed = diff(saleBody(saleForm(sale)), body);
      if (Object.keys(changed).length) void r.change({ type: 'update', kind: 'sale', id: sale.id, body: changed });
    } else void r.change({ type: 'create', kind: 'sale', clientId: r.newClientId(), body: compact(body) });
    setOpen(null);
  }

  function saveCustomer(c: CustomerView | undefined, body: Record<string, unknown>) {
    if (c) {
      const changed = diff(customerBody(customerForm(c)), body);
      if (Object.keys(changed).length) void r.change({ type: 'update', kind: 'customer', id: c.id, body: changed });
    } else void r.change({ type: 'create', kind: 'customer', clientId: r.newClientId(), body: compact(body) });
    setOpen(null);
  }

  const saleEditor = (s?: SaleView) => (
    <SaleEditor
      sale={s}
      crops={crops}
      customers={customers}
      regulars={regularIds}
      topCrops={topCrops}
      onSave={(body) => saveSale(s, body)}
      onCancel={() => setOpen(null)}
      onDelete={
        s
          ? () => {
              void r.change({ type: 'delete', kind: 'sale', id: s.id });
              setOpen(null);
            }
          : undefined
      }
      onNewCustomer={newCustomer}
    />
  );

  // One "+" in the corner: a sale on the Sales tab, a customer on Customers. Hidden while its form is open.
  function fab() {
    if (!r.can.sales) return null;
    if (tab === 'sales') return open === 'new-sale' ? null : <AddFab label="Sale" onPress={() => setOpen('new-sale')} testID="new-sale" />;
    return open === 'new-customer' ? null : <AddFab label="Customer" onPress={() => setOpen('new-customer')} testID="new-customer" />;
  }

  return (
    <Screen mode="owner" tab="sales" fab={fab()}>
      <Header badge={modeBadge(owner.farm.role)} title="Sales" right={<SyncDot syncing={r.syncing} waiting={r.waiting} refused={refused} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />} />
      <ScrollView testID="records-scroll"
        contentContainerStyle={rs.body}
        keyboardShouldPersistTaps="handled"
        refreshControl={pullToRefresh(() => void r.refresh())}
      >
        <SyncBar syncing={r.syncing} waiting={r.waiting} refused={refused} online={r.online} syncedAt={r.syncedAt} onPress={() => void r.refresh()} />
        <Segmented
          options={[
            { value: 'sales', en: 'Sales', hi: 'बिक्री' },
            { value: 'customers', en: 'Customers', hi: 'ग्राहक', count: customers.filter((c) => c.active).length },
          ]}
          value={tab}
          onChange={(v) => {
            setTab(v as 'sales' | 'customers');
            setOpen(null);
          }}
        />

        {tab === 'sales' ? (
          <>
            <View style={rs.summary} testID="sales-summary">
              <Chips dark options={PERIODS.map((p) => ({ value: p.value, en: p.en }))} value={period} onChange={(v) => v && setPeriod(v as Period)} />
              <Text style={rs.summaryLabel}>Received</Text>
              <Text testID="sales-total" style={rs.summaryValue}>
                {formatInr(totals.amountInr)}
              </Text>
              <Text style={rs.summaryMeta}>
                {totals.count} sale{totals.count === 1 ? '' : 's'}
                {totals.quantityKg ? ` · ${formatKg(totals.quantityKg)}` : ''}
              </Text>
              {totals.byCrop.slice(0, 4).map((g) => (
                <View key={g.key} style={{ gap: 4 }}>
                  <View style={rs.summaryRow}>
                    <Text style={rs.summaryRowLabel}>{g.label}</Text>
                    <Text style={rs.summaryRowValue}>{formatInr(g.amountInr)}</Text>
                  </View>
                  <View style={[rs.bar, { width: `${Math.max(4, Math.round(g.share * 100))}%` }]} />
                </View>
              ))}
            </View>

            {r.can.sales ? (
              open === 'new-sale' ? (
                <RecordCard title="New sale" open>
                  {saleEditor()}
                </RecordCard>
              ) : null
            ) : (
              <Muted>You can look, not change. Adding sales needs the Sales permission (ask an Admin).</Muted>
            )}

            {r.ready && inPeriod.length === 0 ? <Muted>No sales in this period.</Muted> : null}
            {byDay(inPeriod.slice(0, limit), (s) => s.saleDate).map((g) => (
              <View key={g.day} style={{ gap: 8 }}>
                <Text style={rs.dayHeader}>{formatDate(g.day)}</Text>
                {g.rows.map((s) => (
                  <RecordCard
                    key={s.id}
                    title={`${s.crop?.name ?? 'Other goods'} · ${s.customer?.name ?? 'Walk-in'}`}
                    subtitle={[s.quantityKg ? formatKg(s.quantityKg) : null, s.notes].filter(Boolean).join(' · ') || null}
                    value={formatInr(s.amountInr)}
                    pending={r.pending.has(s.id)}
                    error={r.errors.get(s.id)}
                    open={open === s.id}
                    onPress={() => toggle(s.id)}
                  >
                    {open === s.id ? (r.can.sales ? saleEditor(s) : <ReadOnly row={s} />) : null}
                  </RecordCard>
                ))}
              </View>
            ))}
            {inPeriod.length > limit ? <AddButton label={`Show more (${inPeriod.length - limit})`} onPress={() => setLimit(limit + PAGE)} /> : null}
          </>
        ) : (
          <>
            {r.can.sales ? (
              open === 'new-customer' ? (
                <RecordCard title="New customer" open>
                  <CustomerEditor onSave={(b) => saveCustomer(undefined, b)} onCancel={() => setOpen(null)} />
                </RecordCard>
              ) : null
            ) : null}
            {r.ready && customers.length === 0 ? <Muted>No customers yet.</Muted> : null}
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
                  open={open === c.id}
                  onPress={() => toggle(c.id)}
                >
                  {open === c.id ? (
                    r.can.sales ? (
                      <CustomerEditor
                        customer={c}
                        onSave={(b) => saveCustomer(c, b)}
                        onCancel={() => setOpen(null)}
                        onToggleActive={() => void r.change({ type: 'update', kind: 'customer', id: c.id, body: { active: !c.active } })}
                      />
                    ) : (
                      <ReadOnly row={c} />
                    )
                  ) : null}
                </RecordCard>
              );
            })}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}
