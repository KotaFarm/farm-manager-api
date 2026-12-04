import { render, screen } from '@testing-library/react-native';
import { UsageInsights } from '../../src/components/UsageInsights';
import type { UsageSummary } from '../../src/lib/types';

jest.mock('expo-router', () => require('../mocks/expo-router'));

const now = new Date('2026-12-04T10:00:00Z');
const summary: UsageSummary = {
  days: 30,
  since: '2026-11-04T10:00:00Z',
  people: [
    { key: 'member:u1', label: 'Gagan', kind: 'member', lastAt: '2026-12-04T08:00:00Z', activeDays: 12, screens: 80, actions: 5, minutes: 95 },
    { key: 'worker:w1', label: 'Sonu', kind: 'worker', lastAt: '2026-12-04T09:55:00Z', activeDays: 1, screens: 2, actions: 0, minutes: 0.2 },
    { key: 'worker:w2', label: 'Yogendra', kind: 'worker', lastAt: '2026-12-04T09:00:00Z', activeDays: 2, screens: 3, actions: 1, minutes: 12 },
  ],
  events: [
    { kind: 'screen', name: 'owner', screen: null, count: 40, people: 2, minutes: 30 },
    { kind: 'screen', name: 'owner-add-work', screen: null, count: 10, people: 1, minutes: 5 },
    { kind: 'screen', name: 'add-harvest', screen: null, count: 4, people: 1, minutes: 2 },
    { kind: 'action', name: 'save:work', screen: 'owner-add-work', count: 8, people: 1, minutes: 0 },
    { kind: 'action', name: 'save:harvest', screen: 'add-harvest', count: 1, people: 1, minutes: 0 },
  ],
};

test('shows who used the app, the screens opened most and forms opened → saved', async () => {
  await render(<UsageInsights summary={summary} error={null} now={now} />);
  expect(screen.getByText('App use · last 30 days')).toBeOnTheScreen();
  expect(screen.getByText('Gagan')).toBeOnTheScreen();
  expect(screen.getByText('12 days · 1.6 h · 5 saved or changed')).toBeOnTheScreen();
  expect(screen.getByText('1 day · <1 min · 0 saved or changed')).toBeOnTheScreen();
  expect(screen.getByText('2 days · 12 min · 1 saved or changed')).toBeOnTheScreen();
  expect(screen.getByText('2 h ago')).toBeOnTheScreen();
  expect(screen.getByText('Today')).toBeOnTheScreen();
  expect(screen.getByText('40× · 2 people')).toBeOnTheScreen();
  expect(screen.getByText('10× · 1 person')).toBeOnTheScreen();
  expect(screen.getAllByText('Add work')).toHaveLength(2);
  expect(screen.getByText('10 → 8')).toBeOnTheScreen();
  expect(screen.getByText('4 → 1')).toBeOnTheScreen();
});

test('nothing yet, an error, or not loaded', async () => {
  const { rerender } = await render(<UsageInsights summary={{ ...summary, days: 7, people: [], events: [] }} error="Not allowed" />);
  expect(screen.getByText('App use · last 7 days')).toBeOnTheScreen();
  expect(screen.getByText(/Nothing yet/)).toBeOnTheScreen();
  expect(screen.getByText('Not allowed')).toBeOnTheScreen();
  await rerender(<UsageInsights summary={null} error={null} />);
  expect(screen.getByText('App use · last 30 days')).toBeOnTheScreen();
  expect(screen.queryByText(/Nothing yet/)).not.toBeOnTheScreen();
});
