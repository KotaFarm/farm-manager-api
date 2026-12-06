import { render, screen, userEvent } from '@testing-library/react-native';
import { Linking } from 'react-native';
import FarmReviewScreen, { groupCrops } from '../../src/app/farm-review';
import { router } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';
import type { FarmReviewView } from '../../src/lib/types';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));

const mockData: { allowed: boolean; view: FarmReviewView | null; error: string | null; offline: boolean; refresh: jest.Mock } = {
  allowed: true,
  view: null,
  error: null,
  offline: false,
  refresh: jest.fn(),
};
jest.mock('../../src/lib/useFarmReview', () => ({ useFarmReview: () => mockData }));

const crop = (cropId: string, name: string, verdict: string, detail = '') => ({ cropId, name, verdict, line: `${name} line`, detail });
const review: NonNullable<FarmReviewView['review']> = {
  id: '1',
  createdAt: '2026-12-06T04:48:59Z',
  headline: 'Guava carries the farm.',
  status: [
    { area: 'water', level: 'risk', line: 'Salty: EC 2.94 dS/m' },
    { area: 'soil', level: 'watch', line: 'Labs disagree' },
    { area: 'trees', level: 'good', line: '44 of 47 healthy' },
  ],
  crops: [crop('5', 'Guava', 'grow more', 'Main earner.'), crop('6', 'Okra', 'keep'), crop('7', 'Garlic', 'odd'), crop('8', 'Chilli', 'watch')],
  documentUrl: 'https://api/v1/photos?p=doc.pdf',
};

beforeEach(() => {
  jest.clearAllMocks();
  ownerState.ready = true;
  ownerState.farm = ownerFarm;
  Object.assign(mockData, { allowed: true, view: null, error: null, offline: false });
});

test('groups crops best first; an unknown verdict counts as too early', () => {
  expect(groupCrops(review.crops).map((g) => [g.label, g.crops.map((c) => c.name)])).toEqual([
    ['Grow more', ['Guava']],
    ['Keep', ['Okra']],
    ['Watch', ['Chilli']],
    ['Too early', ['Garlic']],
  ]);
});

test('waits for the sign-in; signed out goes to the start, a Viewer to More', async () => {
  ownerState.ready = false;
  const r = await render(<FarmReviewScreen />);
  expect(r.toJSON()).toBeNull();
  ownerState.ready = true;
  ownerState.farm = null;
  await r.rerender(<FarmReviewScreen />);
  expect(screen.getByText('redirect:/')).toBeOnTheScreen();
  ownerState.farm = ownerFarm;
  mockData.allowed = false;
  await r.rerender(<FarmReviewScreen />);
  expect(screen.getByText('redirect:/more')).toBeOnTheScreen();
});

test('loading, an error to retry, offline, then before the first review', async () => {
  const r = await render(<FarmReviewScreen />);
  expect(screen.getByText('Loading…')).toBeOnTheScreen();
  mockData.error = 'Server error';
  await r.rerender(<FarmReviewScreen />);
  await userEvent.setup().press(screen.getByRole('button', { name: 'Try again' }));
  expect(mockData.refresh).toHaveBeenCalled();
  expect(screen.queryByText('Loading…')).not.toBeOnTheScreen();
  Object.assign(mockData, { error: null, offline: true });
  await r.rerender(<FarmReviewScreen />);
  expect(screen.queryByText('Loading…')).not.toBeOnTheScreen();
  mockData.refresh.mockClear();
  await userEvent.setup().press(screen.getByTestId('offline-line'));
  expect(mockData.refresh).toHaveBeenCalled();
  Object.assign(mockData, { offline: false, view: { on: true, review: null } });
  await r.rerender(<FarmReviewScreen />);
  expect(screen.getByText('No review yet')).toBeOnTheScreen();
  mockData.view = { on: false, review: null };
  await r.rerender(<FarmReviewScreen />);
  expect(screen.getByText('Farm review is off')).toBeOnTheScreen();
});

test('the lights, crops by verdict (tap for the line), and the full report', async () => {
  mockData.view = { on: true, review };
  const r = await render(<FarmReviewScreen />);
  expect(screen.getByTestId('review-headline')).toHaveTextContent('Guava carries the farm.');
  expect(screen.getByLabelText('Irrigation water: Risk. Salty: EC 2.94 dS/m')).toBeOnTheScreen();
  expect(screen.getByText('Grow more · 1')).toBeOnTheScreen();
  expect(screen.getByText('Too early · 1')).toBeOnTheScreen();
  const user = userEvent.setup();
  await user.press(screen.getByTestId('review-crop-5'));
  expect(screen.getByText('Guava line')).toBeOnTheScreen();
  expect(screen.getByText('Main earner.')).toBeOnTheScreen();
  await user.press(screen.getByTestId('review-crop-6'));
  expect(screen.queryByText('Guava line')).not.toBeOnTheScreen();
  expect(screen.getByText('Okra line')).toBeOnTheScreen();
  await user.press(screen.getByTestId('review-crop-6'));
  expect(screen.queryByText('Okra line')).not.toBeOnTheScreen();
  const open = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
  await user.press(screen.getByRole('button', { name: 'Full report (PDF)' }));
  expect(open).toHaveBeenCalledWith('https://api/v1/photos?p=doc.pdf');
  await user.press(screen.getByLabelText('Back'));
  expect(router.back).toHaveBeenCalled();
  router.canGoBack.mockReturnValueOnce(false);
  await user.press(screen.getByLabelText('Back'));
  expect(router.replace).toHaveBeenCalledWith('/more');
  // An older review: no lights, no filed copy.
  mockData.view = { on: true, review: { ...review, status: [], documentUrl: null } };
  await r.rerender(<FarmReviewScreen />);
  expect(screen.queryByTestId('review-lights')).not.toBeOnTheScreen();
  expect(screen.queryByRole('button', { name: 'Full report (PDF)' })).not.toBeOnTheScreen();
});
