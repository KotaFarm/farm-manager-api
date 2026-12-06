import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, screen, userEvent } from '@testing-library/react-native';
import { FarmReviewRow } from '../../src/components/FarmReviewRow';
import { router } from '../mocks/expo-router';
import { ownerFarm, ownerState } from '../mocks/owner';
import type { FarmReviewView } from '../../src/lib/types';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
const mockData: { view: FarmReviewView | null } = { view: null };
jest.mock('../../src/lib/useFarmReview', () => ({
  ...jest.requireActual('../../src/lib/useFarmReview'),
  useFarmReview: () => mockData,
}));

const review: NonNullable<FarmReviewView['review']> = {
  id: '7',
  createdAt: '2026-12-06T04:48:59Z',
  headline: 'Guava carries the farm.',
  status: [
    { area: 'water', level: 'risk', line: 'Salty' },
    { area: 'sales', level: 'good', line: '₹6,485' },
  ],
  crops: [],
  documentUrl: null,
};

beforeEach(async () => {
  jest.clearAllMocks();
  await AsyncStorage.clear();
  ownerState.farm = ownerFarm;
  mockData.view = null;
});

test('nothing before the first review', async () => {
  const r = await render(<FarmReviewRow />);
  expect(r.toJSON()).toBeNull();
  mockData.view = { on: true, review: null };
  await r.rerender(<FarmReviewRow />);
  expect(r.toJSON()).toBeNull();
});

test('a new review shows until it is opened, then stays off Today', async () => {
  mockData.view = { on: true, review };
  const r = await render(<FarmReviewRow />);
  const row = screen.getByTestId('today-farm-review');
  expect(screen.getByText('Farm review · Dec')).toBeOnTheScreen();
  expect(row.props.accessibilityLabel).toBe('Farm review, Dec: Guava carries the farm.. Irrigation water Risk, Sales Good');
  await userEvent.setup().press(row);
  expect(router.push).toHaveBeenCalledWith('/farm-review');
  expect(screen.queryByTestId('today-farm-review')).not.toBeOnTheScreen();
  // An older review without lights shows only its headline.
  mockData.view = { on: true, review: { ...review, id: '8', status: [] } };
  await r.rerender(<FarmReviewRow />);
  expect(screen.getByTestId('today-farm-review').props.accessibilityLabel).toBe('Farm review, Dec: Guava carries the farm.');
});
