import { useRef, useState } from 'react';
import { Linking, Modal, Platform, StyleSheet, View } from 'react-native';
import { Icon, Surface, Text, TouchableRipple } from 'react-native-paper';
import { CAN_PICK_BILL_FILE, pickBillFile } from '../lib/billFile';
import { pickFromGallery, pickPhoto } from '../lib/device';
import { isPdf, isPdfUri } from '../lib/media';
import { forgetPhotos, type PendingPhoto } from '../lib/outbox';
import { SHEET_GONE_MAX_MS } from './PhotoAdd';
import { PhotoImage } from './Photos';
import { ownerColors as c, radius } from './theme';
import { Tap } from './ui';

/** The red of a PDF tile (paper-red, readable on white). */
const PDF_BG = '#FDECEC';
const PDF_EDGE = '#F3C9C9';

/** A saved bill is a PDF invoice: the API says so (`pdf`); older answers and local copies by the address. */
export function isBillPdf(bill: { url: string; pdf?: boolean }): boolean {
  return bill.pdf ?? isPdfUri(bill.url);
}

/** The name shown for a PDF: its file name (the caption), else "Invoice (PDF)". */
export function billName(bill: { caption?: string | null }, i: number, count: number): string {
  return bill.caption || (count > 1 ? `Invoice ${i + 1} (PDF)` : 'Invoice (PDF)');
}

/** Names of bills not sent yet: a PDF by its file name, photos "Photo of bill" (numbered when there are several). */
function billNames(bills: PendingPhoto[]): string[] {
  const photos = bills.filter((b) => !isPdf(b));
  return bills.map((b) => {
    if (isPdf(b)) return b.caption || 'Invoice (PDF)';
    return photos.length > 1 ? `Photo of bill ${photos.indexOf(b) + 1}` : 'Photo of bill';
  });
}

/** The little paper tile: red with "PDF" for an invoice, the photo itself otherwise. */
function BillTile(props: { uri: string; pdf: boolean }) {
  if (!props.pdf) return <PhotoImage uri={props.uri} style={s.tile} label="Bill photo" />;
  return (
    <View style={[s.tile, s.pdfTile]} accessible={false} importantForAccessibility="no-hide-descendants">
      <Icon source="file" size={20} color={c.errorText} />
      <Text style={s.pdfMark}>PDF</Text>
    </View>
  );
}

/** One bill as a row: tile, name, one detail line, then Open (saved) or ✕ (not sent yet). */
function BillRow(props: { uri: string; pdf: boolean; name: string; detail: string; onOpen?: () => void; onRemove?: () => void; testID?: string }) {
  return (
    <View style={s.row} testID={props.testID}>
      <BillTile uri={props.uri} pdf={props.pdf} />
      <View style={s.rowText}>
        <Text numberOfLines={1} ellipsizeMode="middle" style={s.name}>
          {props.name}
        </Text>
        <Text style={s.detail}>{props.detail}</Text>
      </View>
      {props.onOpen ? (
        <Tap accessibilityRole="link" accessibilityLabel={`Open ${props.name}`} onPress={props.onOpen} style={s.open}>
          <Text style={s.openText}>Open</Text>
        </Tap>
      ) : null}
      {props.onRemove ? (
        <Tap accessibilityRole="button" accessibilityLabel={`Remove ${props.name}`} onPress={props.onRemove} style={s.remove}>
          <Icon source="close" size={20} color={c.muted} />
        </Tap>
      ) : null}
    </View>
  );
}

/** Rows in one rounded box with hairlines between them. */
function BillBox(props: { children: React.ReactNode[] }) {
  return (
    <View style={s.box}>
      {props.children.map((child, i) => (
        <View key={i}>
          {i ? <View style={s.hair} /> : null}
          {child}
        </View>
      ))}
    </View>
  );
}

/**
 * A saved expense's PDF invoices, as cards with "Open" (the phone's PDF
 * viewer, or a new tab in the web app, where it can be shared or saved).
 * Photos of bills stay in the photo strip above.
 */
export function SavedInvoices(props: { bills: { url: string; caption?: string | null; pdf?: boolean }[] }) {
  const pdfs = props.bills.filter(isBillPdf);
  if (!pdfs.length) return null;
  return (
    <View style={s.wrap} testID="saved-invoices">
      <BillBox>
        {pdfs.map((b, i) => (
          <BillRow key={b.url} uri={b.url} pdf name={billName(b, i, pdfs.length)} detail="PDF invoice" onOpen={() => void Linking.openURL(b.url)} />
        ))}
      </BillBox>
    </View>
  );
}

/**
 * "Bills and invoices" on Add / fix expense (Gagan, Dec 2026: "allow to
 * upload file, not just photo… PDF files as invoice… make it look
 * professional"): each bill not sent yet as a row (photo or red PDF tile,
 * file name, ✕), then "Add bill or invoice", which opens a sheet with
 * Take a photo · Choose from photos · Upload PDF or file. Like PhotoAdd,
 * on iOS a picker opens only once the sheet has gone (see PhotoAdd).
 */
export function BillAdd(props: { bills: PendingPhoto[]; onChange: (bills: PendingPhoto[]) => void; hasSaved?: boolean }) {
  const [open, setOpen] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const afterClose = useRef<(() => void) | null>(null);
  const close = () => setOpen(false);

  function sheetGone() {
    const run = afterClose.current;
    afterClose.current = null;
    run?.();
  }

  function closeSheet(): Promise<void> {
    if (Platform.OS !== 'ios') {
      close();
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const timer = setTimeout(sheetGone, SHEET_GONE_MAX_MS);
      afterClose.current = () => {
        clearTimeout(timer);
        resolve();
      };
      close();
    });
  }

  async function add(source: 'camera' | 'gallery' | 'file') {
    await closeSheet();
    setProblem(null);
    let got: PendingPhoto[] = [];
    if (source === 'camera') got = [await pickPhoto()].filter((x) => x !== null);
    else if (source === 'gallery') got = await pickFromGallery();
    else {
      const picked = await pickBillFile();
      if (picked && 'problem' in picked) setProblem(picked.problem);
      else if (picked) got = [picked.bill];
    }
    if (got.length) props.onChange([...props.bills, ...got]);
  }

  function drop(uri: string) {
    props.onChange(props.bills.filter((x) => x.uri !== uri));
    void forgetPhotos(props.bills.filter((x) => x.uri === uri));
  }

  const names = billNames(props.bills);
  const label = props.bills.length || props.hasSaved ? 'Add another bill or invoice' : 'Add bill or invoice';

  return (
    <View style={s.wrap}>
      {props.bills.length ? (
        <BillBox>
          {props.bills.map((b, i) => {
            const pdf = isPdf(b);
            return <BillRow key={b.uri} uri={b.uri} pdf={pdf} name={names[i]} detail={pdf ? 'PDF · sends when you save' : 'Photo · sends when you save'} onRemove={() => drop(b.uri)} testID="bill-row" />;
          })}
        </BillBox>
      ) : null}
      {problem ? (
        <Text style={s.problem} testID="bill-problem">
          {problem}
        </Text>
      ) : null}
      <Tap accessibilityRole="button" accessibilityLabel={label} testID="add-bill" onPress={() => setOpen(true)} style={s.add}>
        <Icon source="plus" size={20} color={c.primary} />
        <Text style={s.addText}>{label}</Text>
      </Tap>

      <Modal visible={open} transparent animationType="slide" onRequestClose={close} onDismiss={sheetGone}>
        <View style={s.backdrop}>
          <TouchableRipple accessibilityRole="button" accessibilityLabel="Close" onPress={close} style={s.outside}>
            <View />
          </TouchableRipple>
          <Surface elevation={4} style={s.sheet} testID="bill-sheet">
            <View style={s.grabber} />
            <Text style={s.title}>Add a bill or invoice</Text>
            <SheetOption icon="camera" en="Take a photo" sub="Paper bill or receipt" onPress={() => void add('camera')} testID="bill-camera" />
            <SheetOption icon="image" en="Choose from photos" sub="A picture already on the phone" onPress={() => void add('gallery')} testID="bill-gallery" />
            {CAN_PICK_BILL_FILE ? (
              <SheetOption icon="file" pdf en="Upload PDF or file" sub="Invoice from email or WhatsApp, up to 15 MB" onPress={() => void add('file')} testID="bill-file" />
            ) : (
              <Text style={s.note} testID="bill-pdf-note">
                PDF invoices: add them from the web app (kovana-farm-app.vercel.app) for now.
              </Text>
            )}
            <Tap accessibilityRole="button" accessibilityLabel="Cancel" onPress={close} style={s.cancel}>
              <Text style={s.cancelText}>Cancel</Text>
            </Tap>
          </Surface>
        </View>
      </Modal>
    </View>
  );
}

function SheetOption(props: { icon: string; en: string; sub: string; pdf?: boolean; onPress: () => void; testID: string }) {
  return (
    <Tap accessibilityRole="button" accessibilityLabel={props.en} testID={props.testID} onPress={props.onPress} style={s.option}>
      <View style={s.optionInner}>
        <View style={[s.optionIcon, props.pdf && { backgroundColor: PDF_BG }]}>
          <Icon source={props.icon} size={22} color={props.pdf ? c.errorText : c.primary} />
        </View>
        <View style={s.rowText}>
          <Text style={s.optionText}>{props.en}</Text>
          <Text style={s.detail}>{props.sub}</Text>
        </View>
      </View>
    </Tap>
  );
}

const s = StyleSheet.create({
  wrap: { gap: 8 },
  box: { backgroundColor: c.surface, borderWidth: 1, borderColor: c.border, borderRadius: radius.md, overflow: 'hidden' },
  hair: { height: StyleSheet.hairlineWidth, backgroundColor: c.border, marginHorizontal: 12 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 12 },
  tile: { width: 44, height: 54, borderRadius: 6 },
  pdfTile: { backgroundColor: PDF_BG, borderWidth: 1, borderColor: PDF_EDGE, alignItems: 'center', justifyContent: 'center', gap: 1 },
  pdfMark: { fontSize: 10, fontWeight: '800', color: c.errorText, letterSpacing: 0.5 },
  rowText: { flex: 1, minWidth: 0, gap: 2 },
  name: { fontSize: 15, fontWeight: '700', color: c.text },
  detail: { fontSize: 13, color: c.muted },
  open: { minHeight: 44, paddingHorizontal: 14, borderRadius: radius.sm, backgroundColor: c.primaryTint, alignItems: 'center', justifyContent: 'center' },
  openText: { fontSize: 14, fontWeight: '700', color: c.primary },
  remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  problem: { fontSize: 14, fontWeight: '600', color: c.errorText },
  add: { minHeight: 48, borderRadius: radius.md, borderWidth: 1.5, borderStyle: 'dashed', borderColor: c.primary, backgroundColor: c.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  addText: { fontSize: 15, fontWeight: '700', color: c.primary },
  backdrop: { flex: 1, backgroundColor: 'rgba(22,27,46,0.42)', justifyContent: 'flex-end' },
  outside: { flex: 1 },
  sheet: { backgroundColor: c.surface, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, paddingTop: 10, gap: 4, paddingBottom: 24, width: '100%', maxWidth: 640, alignSelf: 'center' },
  grabber: { width: 40, height: 4, borderRadius: 2, backgroundColor: c.border, alignSelf: 'center', marginBottom: 10 },
  title: { fontSize: 17, fontWeight: '800', color: c.text, paddingHorizontal: 4, paddingBottom: 8 },
  note: { fontSize: 13, color: c.muted, paddingHorizontal: 4, paddingVertical: 10 },
  option: { minHeight: 60, borderRadius: radius.md, justifyContent: 'center', paddingHorizontal: 4 },
  optionInner: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  optionIcon: { width: 40, height: 40, borderRadius: 10, backgroundColor: c.primaryTint, alignItems: 'center', justifyContent: 'center' },
  optionText: { fontSize: 16, fontWeight: '700', color: c.text },
  cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  cancelText: { fontSize: 15, fontWeight: '700', color: c.muted },
});
