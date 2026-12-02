import { render, screen, userEvent } from '@testing-library/react-native';
import type { ReactNode } from 'react';
import { HarvestForm } from '../../src/components/HarvestForm';
import { NewCropLink, withAdded } from '../../src/components/NewCrop';
import { PlantingEditor } from '../../src/components/PlantingEditor';
import { SaleEditor } from '../../src/components/SalesEditors';
import { TreeEditor } from '../../src/components/TreeEditors';
import { ModeProvider } from '../../src/components/theme';
import { api } from '../../src/lib/api';
import { setCurrentLang } from '../../src/lib/lang';
import { recordsStore } from '../../src/lib/records/store';
import { managerFarm, ownerFarm, ownerState } from '../mocks/owner';
import { okra } from '../lib/records/fixtures';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/photoFiles', () => ({ useShownUri: (u: string) => u }));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { addCrop: jest.fn() } }));
const mockSync = jest.fn();
jest.mock('../../src/lib/records/store', () => ({ recordsStore: jest.fn(() => ({ sync: mockSync })) }));

const mockAdd = api.addCrop as jest.Mock;
const papaya = { id: '77', name: 'Papaya', localName: null };
const owner = (ui: ReactNode) => <ModeProvider value="owner">{ui}</ModeProvider>;

beforeEach(() => {
  jest.clearAllMocks();
  setCurrentLang('en');
  ownerState.farm = ownerFarm;
  mockAdd.mockResolvedValue(papaya);
});

test('hidden for workers and for people who may not change field data', async () => {
  const r = await render(<NewCropLink onAdded={jest.fn()} />);
  expect(screen.queryByText('New crop')).toBeNull();
  ownerState.farm = { ...managerFarm, role: 'viewer' };
  await r.rerender(owner(<NewCropLink onAdded={jest.fn()} />));
  expect(screen.queryByText('New crop')).toBeNull();
  ownerState.farm = null;
  await r.rerender(owner(<NewCropLink onAdded={jest.fn()} />));
  expect(screen.queryByText('New crop')).toBeNull();
});

test('adds a crop by name, refreshes the phone copy and hands it back; errors stay on the form; cancel', async () => {
  const user = userEvent.setup();
  const onAdded = jest.fn();
  mockAdd.mockRejectedValueOnce(new Error('Already on the list')).mockRejectedValueOnce('odd');
  await render(owner(<NewCropLink onAdded={onAdded} />));
  await user.press(screen.getByRole('link', { name: 'New crop' }));
  await user.press(screen.getByTestId('add-crop-inline'));
  expect(screen.getByText('Type the crop’s name')).toBeOnTheScreen();
  await user.type(screen.getByLabelText('New crop name'), ' Papaya ');
  await user.press(screen.getByTestId('add-crop-inline'));
  expect(await screen.findByText('Already on the list')).toBeOnTheScreen();
  await user.press(screen.getByTestId('add-crop-inline'));
  expect(await screen.findByText('Could not add the crop')).toBeOnTheScreen();
  await user.press(screen.getByTestId('add-crop-inline'));
  expect(mockAdd).toHaveBeenLastCalledWith('gtok', 'f1', { name: 'Papaya' });
  expect(recordsStore).toHaveBeenCalledWith('f1');
  expect(mockSync).toHaveBeenCalledWith(true);
  expect(onAdded).toHaveBeenCalledWith(papaya);
  expect(screen.queryByTestId('new-crop-inline')).toBeNull();
  await user.press(screen.getByRole('link', { name: 'New crop' }));
  await user.press(screen.getByRole('button', { name: 'Cancel' }));
  expect(screen.queryByTestId('new-crop-inline')).toBeNull();
});

test('withAdded keeps the list and adds new crops once', () => {
  expect(withAdded([okra], [okra, papaya]).map((c) => c.id)).toEqual(['1', '77']);
});

/** Add Papaya from the picker's "+ New crop"; it shows up chosen. */
async function addPapaya() {
  const user = userEvent.setup();
  await user.press(screen.getByRole('link', { name: 'New crop' }));
  await user.type(screen.getByLabelText('New crop name'), 'Papaya');
  await user.press(screen.getByTestId('add-crop-inline'));
  return user;
}

test('every crop picker offers it and picks the new crop', async () => {
  const onSale = jest.fn();
  const s = await render(owner(<SaleEditor crops={[okra]} customers={[]} regulars={[]} onSave={onSale} onCancel={jest.fn()} onNewCustomer={jest.fn()} />));
  await addPapaya();
  expect(screen.getByRole('button', { name: 'Papaya' })).toBeSelected();
  await s.unmount();

  const p = await render(owner(<PlantingEditor crops={[okra]} zones={[]} onSave={jest.fn()} onCancel={jest.fn()} />));
  await addPapaya();
  expect(screen.getByRole('button', { name: 'Papaya' })).toBeSelected();
  await p.unmount();

  const t = await render(owner(<TreeEditor trees={[]} crops={[okra]} zones={[]} onSave={jest.fn()} onCancel={jest.fn()} />));
  await addPapaya();
  expect(screen.getByRole('button', { name: 'Papaya' })).toBeSelected();
  await t.unmount();

  await render(owner(<HarvestForm crops={[okra]} onSave={jest.fn()} />));
  await addPapaya();
  expect(screen.getByRole('button', { name: 'Papaya' })).toBeSelected();
});
