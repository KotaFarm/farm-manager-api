import { render, screen, userEvent } from '@testing-library/react-native';
import WorkLogScreen, { dayLine, lineText } from '../../src/app/work';
import { useWorkLog } from '../../src/lib/useWorkLog';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/useWorkLog', () => ({ useWorkLog: jest.fn() }));
jest.mock('../../src/lib/photoFiles', () => ({ useShownUri: (u: string) => u }));
const mockLog = useWorkLog as jest.Mock;

const line = (over = {}) => ({ id: 'l1', activityType: { id: 't1', name: 'Weeding', localName: null }, zone: { id: 'z1', name: 'Okra Field' }, workerCount: 3, hoursEach: 2, labourHours: 6, notes: null, ...over });
const entry = (id: string, date: string, over = {}) => ({ id, activityDate: date, description: null, clientId: null, enteredByLabel: 'Ramesh', photos: [], lines: [line()], labourHours: 6, ...over });
const log = (over = {}) => ({
  entries: [
    entry('3', '2026-12-09', { description: 'Soil dry', photos: [{ url: 'https://p/a.jpg' }] }),
    entry('2', '2026-12-09', { enteredByLabel: 'Sita', lines: [line({ id: 'l2', zone: null, workerCount: 1, hoursEach: 1.5, labourHours: 1.5, notes: 'near gate' })], labourHours: 1.5 }),
    entry('1', '2026-12-08', { lines: [], labourHours: 0, photos: [{ url: 'https://p/b.jpg', caption: 'Food forest' }] }),
    entry('0', '2026-12-08', { enteredByLabel: 'Gagan', lines: [], labourHours: 0, photos: [{ url: 'https://p/c.jpg' }] }),
  ],
  more: false, error: null, offline: false, loadingMore: false, refresh: jest.fn(), showEarlier: jest.fn(), allowed: true, ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.farm = ownerFarm;
  ownerState.ready = true;
  mockLog.mockReturnValue(log());
});

test('waits for sign-in; signed out goes home', async () => {
  ownerState.ready = false;
  const a = await render(<WorkLogScreen />);
  expect(screen.queryByText('Ramesh')).toBeNull();
  await a.unmount();
  ownerState.ready = true;
  ownerState.farm = null;
  await render(<WorkLogScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
});

test('work by day: who, the lines, the note, photos; a photo update says so', async () => {
  await render(<WorkLogScreen />);
  expect(screen.getByText(/· 7\.5 h · 2 people$/)).toBeOnTheScreen();
  expect(screen.getByText(/8 Dec(?: 2026)? · 2 people$/)).toBeOnTheScreen();
  expect(screen.getAllByText('Ramesh')).toHaveLength(2);
  expect(screen.getByText('Photo update')).toBeOnTheScreen();
  expect(screen.getByText('Sita')).toBeOnTheScreen();
  expect(screen.getByText('Weeding · Okra Field · 3 people × 2 h')).toBeOnTheScreen();
  expect(screen.getByText(/Weeding · 1 person × 1\.5 h/)).toBeOnTheScreen();
  expect(screen.getByText(' · near gate')).toBeOnTheScreen();
  expect(screen.getByText('Soil dry')).toBeOnTheScreen();
  expect(screen.getByText('Photo update · Food forest')).toBeOnTheScreen();
  expect(screen.getByRole('tab', { name: 'Work' })).toBeOnTheScreen();
});

test('more pages: the last day waits for its totals; "Show earlier work"', async () => {
  const l = log({ more: true });
  mockLog.mockReturnValue(l);
  await render(<WorkLogScreen />);
  expect(screen.getByText(/· 7\.5 h · 2 people$/)).toBeOnTheScreen();
  expect(screen.queryByText(/8 Dec(?: 2026)? · 2 people$/)).toBeNull();
  await userEvent.press(screen.getByTestId('show-earlier'));
  expect(l.showEarlier).toHaveBeenCalled();
});

test('loading, offline, empty and error states', async () => {
  mockLog.mockReturnValue(log({ entries: null }));
  const a = await render(<WorkLogScreen />);
  expect(screen.getByText('Loading…')).toBeOnTheScreen();
  await a.unmount();
  const off = log({ entries: null, offline: true });
  mockLog.mockReturnValue(off);
  const b = await render(<WorkLogScreen />);
  expect(screen.getByText('Shows when there is signal.')).toBeOnTheScreen();
  screen.getByTestId('work-scroll').props.refreshControl.props.onRefresh();
  await userEvent.press(screen.getByTestId('offline-line'));
  expect(off.refresh).toHaveBeenCalled();
  await b.unmount();
  mockLog.mockReturnValue(log({ entries: [], error: 'Not allowed', more: true }));
  await render(<WorkLogScreen />);
  expect(screen.getByText(/No work saved yet/)).toBeOnTheScreen();
  expect(screen.getByText('Not allowed')).toBeOnTheScreen();
  expect(screen.queryByTestId('show-earlier')).toBeNull();
});

test('line and day text', () => {
  expect(lineText(line({ zone: null, workerCount: 1, hoursEach: 8 }) as never)).toBe('Weeding · 1 person × 8 h');
  expect(dayLine('2026-12-09', [entry('1', '2026-12-09', { labourHours: 0 })] as never, true)).toMatch(/^9 Dec(?: 2026)? · 1 person$/);
  expect(dayLine('2026-12-09', [] as never, false)).toMatch(/^9 Dec(?: 2026)?$/);
});
