import { render, screen, userEvent } from '@testing-library/react-native';
import { Linking } from 'react-native';
import DocumentsScreen from '../../src/app/documents';
import InfrastructureScreen from '../../src/app/infrastructure';
import { router } from '../mocks/expo-router';
import { managerFarm, ownerFarm, ownerState } from '../mocks/owner';
import type { FarmAsset, FarmDocument, ManagedZone } from '../../src/lib/types';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));

const mockSetup: {
  zones: ManagedZone[] | null;
  assets: FarmAsset[] | null;
  error: string | null;
  offline: boolean;
  refresh: jest.Mock;
  addAsset: jest.Mock;
  updateAsset: jest.Mock;
} = { zones: null, assets: null, error: null, offline: false, refresh: jest.fn(), addAsset: jest.fn(), updateAsset: jest.fn() };
jest.mock('../../src/lib/useFarmSetup', () => ({ useFarmSetup: () => mockSetup }));

const mockDocs: {
  documents: FarmDocument[] | null;
  error: string | null;
  offline: boolean;
  refresh: jest.Mock;
  add: jest.Mock;
  update: jest.Mock;
  remove: jest.Mock;
} = { documents: null, error: null, offline: false, refresh: jest.fn(), add: jest.fn(), update: jest.fn(), remove: jest.fn() };
jest.mock('../../src/lib/useFarmDocuments', () => ({ useFarmDocuments: () => mockDocs }));

const mockPick = jest.fn();
jest.mock('../../src/lib/documentFile', () => ({
  DOCUMENT_SOURCES: [{ key: 'camera', label: 'Take photo', icon: 'camera' }],
  pickDocumentFile: (s: string) => mockPick(s),
}));

const forest: ManagedZone = { id: '3', name: 'Food forest', crop: null, active: true, area: 1 };
const oldZone: ManagedZone = { id: '9', name: 'Old', crop: null, active: false, area: null };
const tubewell: FarmAsset = {
  id: '7', kind: 'tubewell', name: 'Tubewell 1', zoneId: '3', sourceId: null, zone: { id: '3', name: 'Food forest' }, source: null,
  details: '250 ft', working: true, installedOn: null, active: true,
};
const drip: FarmAsset = {
  id: '8', kind: 'drip', name: 'Drip A', zoneId: null, sourceId: '7', zone: null, source: { id: '7', name: 'Tubewell 1', kind: 'tubewell' },
  details: null, working: false, installedOn: null, active: true,
};
const net: FarmAsset = { ...tubewell, id: '10', kind: 'shade_net', name: 'Old net', zoneId: null, zone: null, details: null, active: false };

const isoIn = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const khasra: FarmDocument = {
  id: '1', title: 'Khasra', kind: 'land_record', url: 'https://api/v1/photos?p=x', contentType: 'application/pdf',
  expiresOn: null, zoneId: '3', assetId: '7', zone: { id: '3', name: 'Food forest' }, asset: { id: '7', name: 'Tubewell 1', kind: 'tubewell' },
  notes: 'Copy', createdAt: '2026-12-01T00:00:00Z',
};
const cert: FarmDocument = { ...khasra, id: '2', title: 'Organic cert', kind: 'certificate', expiresOn: isoIn(10), zoneId: null, assetId: null, zone: null, asset: null, notes: null };
const lease: FarmDocument = { ...cert, id: '3', title: 'Lease', kind: 'lease', expiresOn: '2020-01-05' };
const permit: FarmDocument = { ...cert, id: '4', title: 'Permit', kind: 'mystery', expiresOn: '2099-01-05' };

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.ready = true;
  ownerState.farm = ownerFarm;
  Object.assign(mockSetup, { zones: [forest, oldZone], assets: [tubewell, drip, net], error: null, offline: false });
  Object.assign(mockDocs, { documents: [khasra, cert, lease, permit], error: null, offline: false });
  for (const f of [mockSetup.addAsset, mockSetup.updateAsset, mockDocs.add, mockDocs.update, mockDocs.remove]) f.mockResolvedValue(null);
});

describe.each([
  ['Infrastructure', InfrastructureScreen],
  ['Documents', DocumentsScreen],
])('%s', (title, Screen) => {
  test('waits for the sign-in, goes to the start screen when signed out, and Back goes to More', async () => {
    ownerState.ready = false;
    const first = await render(<Screen />);
    expect(first.toJSON()).toBeNull();
    await first.unmount();
    ownerState.ready = true;
    ownerState.farm = null;
    const second = await render(<Screen />);
    expect(screen.getByText('redirect:/')).toBeOnTheScreen();
    await second.unmount();
    ownerState.farm = ownerFarm;
    const user = userEvent.setup();
    await render(<Screen />);
    expect(screen.getAllByText(title).length).toBeGreaterThan(0);
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.back).toHaveBeenCalled();
    router.canGoBack.mockReturnValueOnce(false);
    await user.press(screen.getByRole('button', { name: 'Back' }));
    expect(router.replace).toHaveBeenCalledWith('/more');
  });

  test('loading, no signal and errors', async () => {
    Object.assign(mockSetup, { zones: null, assets: null });
    mockDocs.documents = null;
    const r = await render(<Screen />);
    Object.assign(mockSetup, { offline: true });
    mockDocs.offline = true;
    await r.rerender(<Screen />);
    await userEvent.setup().press(screen.getByText(/Offline/));
    expect(mockSetup.refresh.mock.calls.length + mockDocs.refresh.mock.calls.length).toBeGreaterThan(0);
    Object.assign(mockSetup, { offline: false, error: 'Not allowed' });
    Object.assign(mockDocs, { offline: false, error: 'Not allowed' });
    await r.rerender(<Screen />);
    expect(screen.getByText('Not allowed')).toBeOnTheScreen();
  });
});

describe('Infrastructure', () => {
  test('lists items with kind, zone, water source and state; hidden apart; empty', async () => {
    await render(<InfrastructureScreen />);
    expect(screen.getByText('Infrastructure (2)')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Tubewell 1, Tubewell · Food forest' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Drip A, Drip irrigation · fed by Tubewell 1 · not working' })).toBeOnTheScreen();
    expect(screen.getByText('Hidden (1)')).toBeOnTheScreen();
    mockSetup.assets = [];
    await render(<InfrastructureScreen />);
    expect(screen.getByText(/Nothing yet/)).toBeOnTheScreen();
  });

  test('adds an irrigation system fed by a water source', async () => {
    const user = userEvent.setup();
    await render(<InfrastructureScreen />);
    await user.press(screen.getByTestId('new-asset'));
    await user.press(screen.getAllByRole('button', { name: 'Close form' })[0]);
    await user.press(screen.getByTestId('new-asset'));
    expect(screen.getByRole('button', { name: 'Add' })).toBeDisabled();
    await user.press(screen.getByLabelText('Drip irrigation'));
    await user.type(screen.getByLabelText('Item name'), ' Drip B ');
    await user.press(screen.getAllByLabelText('Food forest').at(-1)!);
    await user.press(screen.getAllByLabelText('Tubewell 1').at(-1)!);
    await user.press(screen.getByRole('tab', { name: 'Not working' }));
    await user.type(screen.getByLabelText('Details'), ' 2 lines ');
    mockSetup.addAsset.mockResolvedValueOnce('An item with this name already exists');
    await user.press(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByText('An item with this name already exists')).toBeOnTheScreen();
    await user.press(screen.getByRole('tab', { name: 'Working' }));
    await user.press(screen.getByRole('button', { name: 'Add' }));
    expect(mockSetup.addAsset).toHaveBeenLastCalledWith({ kind: 'drip', name: 'Drip B', zoneId: '3', sourceId: '7', working: true, details: '2 lines' });
    expect(await screen.findByText('Drip B added.')).toBeOnTheScreen();
  });

  test('a non-irrigation item has no water source; with no sources, says to add one first; no zones, no zone picker', async () => {
    Object.assign(mockSetup, { zones: [], assets: [] });
    const user = userEvent.setup();
    await render(<InfrastructureScreen />);
    await user.press(screen.getByTestId('new-asset'));
    expect(screen.queryByText('Zone (optional)')).toBeNull();
    await user.press(screen.getByLabelText('Drip irrigation'));
    expect(screen.getByText(/Add the tubewell, tank or pond first/)).toBeOnTheScreen();
    await user.press(screen.getByLabelText('Tubewell'));
    expect(screen.queryByText('Fed by (water source)')).toBeNull();
    await user.type(screen.getByLabelText('Item name'), 'TW');
    await user.press(screen.getByRole('button', { name: 'Add' }));
    expect(mockSetup.addAsset).toHaveBeenLastCalledWith({ kind: 'tubewell', name: 'TW', zoneId: null, sourceId: null, working: true, details: null });
  });

  test('edits, hides and shows an item again', async () => {
    const user = userEvent.setup();
    await render(<InfrastructureScreen />);
    await user.press(screen.getByRole('button', { name: 'Drip A, Drip irrigation · fed by Tubewell 1 · not working' }));
    await user.type(screen.getByLabelText('Item name'), ' East');
    mockSetup.updateAsset.mockResolvedValueOnce('No signal');
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('No signal')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(mockSetup.updateAsset).toHaveBeenLastCalledWith('8', { kind: 'drip', name: 'Drip A East', zoneId: null, sourceId: '7', working: false, details: null });
    expect(await screen.findByText('Saved.')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Tubewell 1, Tubewell · Food forest' }));
    await user.press(screen.getByRole('button', { name: 'Hide' }));
    expect(mockSetup.updateAsset).toHaveBeenLastCalledWith('7', { active: false });
    expect(await screen.findByText('Tubewell 1 hidden.')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Old net, Shade net' }));
    mockSetup.updateAsset.mockResolvedValueOnce('No signal');
    await user.press(screen.getByRole('button', { name: 'Show again' }));
    expect(await screen.findByText('No signal')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Old net, Shade net' }));
    await user.press(screen.getByRole('button', { name: 'Show again' }));
    expect(await screen.findByText('Old net is back on the list.')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Old net, Shade net' }));
    for (const b of screen.getAllByRole('button', { name: 'Close form' })) await user.press(b);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });
});

describe('Documents', () => {
  test('only Owners see documents', async () => {
    ownerState.farm = managerFarm;
    await render(<DocumentsScreen />);
    expect(screen.getByText("Only the farm's Owners can see its documents.")).toBeOnTheScreen();
    expect(screen.queryByTestId('new-document')).toBeNull();
  });

  test('lists documents with their date first, then kind and expiry; empty', async () => {
    mockDocs.documents = [{ ...khasra, datedOn: '2026-10-19T00:00:00.000Z' }, cert, lease, permit];
    await render(<DocumentsScreen />);
    expect(screen.getByText('Documents (4)')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Khasra, 19 Oct 2026 · Land record' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: /^Organic cert, Added 1 Dec 2026 · Certificate \(organic…\) · Expires .* \(soon\)$/ })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Lease, Added 1 Dec 2026 · Lease / agreement · Expired 5 Jan 2020' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Permit, Added 1 Dec 2026 · mystery · Expires 5 Jan 2099' })).toBeOnTheScreen();
    mockDocs.documents = [];
    await render(<DocumentsScreen />);
    expect(screen.getByText(/No documents yet/)).toBeOnTheScreen();
  });

  test('adds a document: needs a file, title and kind; a bad date blocks', async () => {
    Object.assign(mockSetup, { zones: null, assets: null });
    const user = userEvent.setup();
    await render(<DocumentsScreen />);
    await user.press(screen.getByTestId('new-document'));
    await user.press(screen.getAllByRole('button', { name: 'Close form' })[0]);
    await user.press(screen.getByTestId('new-document'));
    expect(screen.getByTestId('picked-file')).toHaveTextContent('No file chosen yet.');
    await user.press(screen.getByLabelText('More (12)'));
    expect(screen.getByLabelText('Water test')).toBeOnTheScreen();
    expect(screen.queryByLabelText('AI farm review')).toBeNull();
    expect(screen.queryByText('Zone (optional)')).toBeNull();
    expect(screen.queryByText('Infrastructure (optional)')).toBeNull();
    await user.type(screen.getByLabelText('Document title'), ' Khasra 2026 ');
    await user.press(screen.getByLabelText('Land record'));
    expect(screen.getByRole('button', { name: 'Add document' })).toBeDisabled();
    mockPick.mockResolvedValueOnce(null);
    await user.press(screen.getByRole('button', { name: 'Take photo' }));
    expect(screen.getByTestId('picked-file')).toHaveTextContent('No file chosen yet.');
    mockPick.mockResolvedValueOnce({ uri: 'file:///k.jpg', mimeType: 'image/jpeg' });
    await user.press(screen.getByRole('button', { name: 'Take photo' }));
    expect(screen.getByTestId('picked-file')).toHaveTextContent('File ready: photo');
    await user.type(screen.getByLabelText('Expires on'), '31-03-2027');
    expect(screen.getByText('Type the date as YYYY-MM-DD, e.g. 2027-03-31')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Add document' })).toBeDisabled();
    await user.clear(screen.getByLabelText('Expires on'));
    await user.type(screen.getByLabelText('Expires on'), '2027-03-31');
    await user.type(screen.getByLabelText('Date on the document'), '2026');
    expect(screen.getByRole('button', { name: 'Add document' })).toBeDisabled();
    await user.type(screen.getByLabelText('Date on the document'), '-03-31');
    await user.type(screen.getByLabelText('Notes'), ' original with Gagan ');
    mockDocs.add.mockResolvedValueOnce('Photo upload failed');
    await user.press(screen.getByRole('button', { name: 'Add document' }));
    expect(await screen.findByText('Photo upload failed')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Add document' }));
    expect(mockDocs.add).toHaveBeenLastCalledWith(
      { uri: 'file:///k.jpg', mimeType: 'image/jpeg' },
      { title: 'Khasra 2026', kind: 'land_record', datedOn: '2026-03-31', expiresOn: '2027-03-31', zoneId: null, assetId: null, notes: 'original with Gagan' },
    );
    expect(await screen.findByText('Khasra 2026 added.')).toBeOnTheScreen();
  });

  test('names a picked PDF', async () => {
    const user = userEvent.setup();
    await render(<DocumentsScreen />);
    await user.press(screen.getByTestId('new-document'));
    mockPick.mockResolvedValueOnce({ uri: 'blob:1', mimeType: 'application/pdf' });
    await user.press(screen.getByRole('button', { name: 'Take photo' }));
    expect(screen.getByTestId('picked-file')).toHaveTextContent('File ready: PDF');
    mockPick.mockResolvedValueOnce({ uri: 'blob:2', mimeType: 'application/pdf', name: 'lease.pdf' });
    await user.press(screen.getByRole('button', { name: 'Take photo' }));
    expect(screen.getByTestId('picked-file')).toHaveTextContent('File ready: lease.pdf');
    await user.type(screen.getByLabelText('Document title'), 'Lease');
    await user.press(screen.getByLabelText('Lease / agreement'));
    await user.press(screen.getByRole('button', { name: 'Add document' }));
    expect(mockDocs.add).toHaveBeenLastCalledWith(
      { uri: 'blob:2', mimeType: 'application/pdf', name: 'lease.pdf' },
      { title: 'Lease', kind: 'lease', datedOn: null, expiresOn: null, zoneId: null, assetId: null, notes: null },
    );
  });

  test('opening a document shows only its date, summary and file; Edit shows the form', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    const user = userEvent.setup();
    mockDocs.documents = [{ ...khasra, datedOn: '2026-10-19T00:00:00.000Z' }, cert, lease, permit];
    await render(<DocumentsScreen />);
    await user.press(screen.getByRole('button', { name: /^Khasra/ }));
    expect(screen.getByTestId('document-date')).toHaveTextContent('19 Oct 2026');
    expect(screen.getByTestId('document-summary')).toHaveTextContent('Copy');
    expect(screen.queryByLabelText('Expires on')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete document' })).toBeNull();
    await user.press(screen.getByRole('button', { name: 'Open file' }));
    expect(open).toHaveBeenCalledWith(khasra.url);
    for (const b of screen.getAllByRole('button', { name: 'Close form' })) await user.press(b);
    await user.press(screen.getByRole('button', { name: /^Organic cert/ }));
    expect(screen.getByTestId('document-date')).toHaveTextContent('Added 1 Dec 2026');
    expect(screen.getByText(/^Expires .* \(soon\)$/)).toBeOnTheScreen();
    expect(screen.getByText('No summary yet.')).toBeOnTheScreen();
  });

  test('edits and deletes a document', async () => {
    const user = userEvent.setup();
    await render(<DocumentsScreen />);
    await user.press(screen.getByRole('button', { name: /^Khasra/ }));
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText('Expires on')).toHaveDisplayValue('');
    expect(screen.getByLabelText('Date on the document')).toHaveDisplayValue('');
    await user.press(screen.getAllByLabelText('Food forest').at(-1)!);
    await user.press(screen.getAllByLabelText('Tubewell 1').at(-1)!);
    mockDocs.update.mockResolvedValueOnce('No signal');
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('No signal')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Save' }));
    expect(mockDocs.update).toHaveBeenLastCalledWith('1', { title: 'Khasra', kind: 'land_record', datedOn: null, expiresOn: null, zoneId: null, assetId: null, notes: 'Copy' });
    expect(await screen.findByText('Saved.')).toBeOnTheScreen();

    await user.press(screen.getByRole('button', { name: /^Organic cert/ }));
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getByLabelText('Expires on')).toHaveDisplayValue(cert.expiresOn as string);
    await user.press(screen.getByRole('button', { name: 'Delete document' }));
    await user.press(screen.getByRole('button', { name: 'Cancel' }));
    await user.press(screen.getByRole('button', { name: 'Delete document' }));
    expect(screen.getByText("Delete Organic cert and its file? This can't be undone.")).toBeOnTheScreen();
    mockDocs.remove.mockResolvedValueOnce('No signal');
    await user.press(screen.getByRole('button', { name: 'Yes, delete it' }));
    expect(await screen.findByText('No signal')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: 'Yes, delete it' }));
    expect(mockDocs.remove).toHaveBeenLastCalledWith('2');
    expect(await screen.findByText('Organic cert deleted.')).toBeOnTheScreen();
    await user.press(screen.getByRole('button', { name: /^Lease/ }));
    for (const b of screen.getAllByRole('button', { name: 'Close form' })) await user.press(b);
    mockDocs.documents = [{ ...cert, id: '5', title: 'Farm review', kind: 'ai_review', expiresOn: null }];
    await render(<DocumentsScreen />);
    await user.press(screen.getByRole('button', { name: 'Farm review, Added 1 Dec 2026 · AI farm review' }));
    await user.press(screen.getByRole('button', { name: 'Edit' }));
    expect(screen.getAllByLabelText('AI farm review').length).toBeGreaterThan(0);
    for (const b of screen.getAllByRole('button', { name: 'Close form' })) await user.press(b);
    expect(screen.queryByRole('button', { name: 'Save' })).toBeNull();
  });
});
