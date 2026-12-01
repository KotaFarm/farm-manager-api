import { render, screen, userEvent } from '@testing-library/react-native';
import { currentLocation, newClientId, pickPhoto } from '../../src/lib/device';
import { enqueue } from '../../src/lib/outbox';
import { useCatalog } from '../../src/lib/useCatalog';
import { router } from '../mocks/expo-router';
import { session, state } from '../mocks/session';
import AddWorkScreen from '../../src/app/add-work';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/session', () => require('../mocks/session'));
jest.mock('../../src/lib/useCatalog', () => ({ useCatalog: jest.fn() }));
jest.mock('../../src/lib/outbox', () => ({ enqueue: jest.fn() }));
jest.mock('../../src/lib/device', () => ({
  newClientId: jest.fn(() => 'client-1'),
  pickPhoto: jest.fn(),
  currentLocation: jest.fn(),
}));
jest.mock('../../src/lib/draft', () => ({ ...jest.requireActual('../../src/lib/draft'), todayISO: () => '2026-11-29' }));

const mockCatalog = useCatalog as jest.Mock;
const mockEnqueue = enqueue as jest.Mock;
const mockPick = pickPhoto as jest.Mock;
const mockLocation = currentLocation as jest.Mock;

const catalog = {
  zones: [
    { id: '7', name: 'Okra Field', crop: null },
    { id: '8', name: 'Vegetable Beds', crop: null },
  ],
  activityTypes: [
    { id: '1', name: 'Irrigation', localName: 'सिंचाई', icon: 'irrigation' },
    { id: '2', name: 'Weeding', localName: 'निराई', icon: 'weeding' },
  ],
};
const refresh = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(state, { ready: true, session });
  mockCatalog.mockReturnValue({ catalog, error: null, refresh });
  mockLocation.mockResolvedValue({ latitude: 25.18, longitude: 75.83 });
  router.canGoBack.mockReturnValue(true);
});

test('needs a login', async () => {
  state.session = null;
  await render(<AddWorkScreen />);
  expect(screen.getByText('redirect:/login')).toBeOnTheScreen();
});

test('loading, and a load error with retry', async () => {
  mockCatalog.mockReturnValue({ catalog: null, error: null, refresh });
  const r = await render(<AddWorkScreen />);
  expect(screen.queryByText('What work?')).not.toBeOnTheScreen();
  mockCatalog.mockReturnValue({ catalog: null, error: 'No internet connection', refresh });
  await r.rerender(<AddWorkScreen />);
  await userEvent.setup().press(screen.getByRole('button', { name: 'Try again' }));
  expect(refresh).toHaveBeenCalled();
});

test('records two lines, a photo and a note, then saves on the phone', async () => {
  mockPick.mockResolvedValueOnce({ uri: 'file:///p.jpg', mimeType: 'image/jpeg' }).mockResolvedValueOnce(null);
  const user = userEvent.setup();
  await render(<AddWorkScreen />);

  await user.press(screen.getByRole('button', { name: 'Weeding' }));
  await user.press(screen.getByRole('button', { name: 'Okra Field' }));
  await user.press(screen.getByRole('button', { name: 'More workers' }));
  await user.press(screen.getByRole('button', { name: 'More hours' }));
  await user.press(screen.getByRole('button', { name: 'More hours' }));
  expect(screen.getByText('= 6 labour-hours')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: '+ Add line' }));
  expect(screen.getByText('6 h')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Weeding' })).not.toBeSelected();

  await user.press(screen.getByRole('button', { name: 'Irrigation' }));
  await user.press(screen.getByRole('button', { name: 'Fewer workers' }));
  await user.press(screen.getByRole('button', { name: 'Fewer hours' }));
  await user.press(screen.getByRole('button', { name: /Take photo/ }));
  expect(await screen.findByLabelText('Work photo')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: /Take photo/ })); // cancelled
  await user.type(screen.getByLabelText('Note'), 'Drip line checked');
  await user.press(screen.getByRole('button', { name: /Save/ }));

  expect(mockEnqueue).toHaveBeenCalledWith({
    payload: {
      activityDate: '2026-11-29',
      clientId: 'client-1',
      lines: [
        { activityTypeId: '2', zoneId: '7', workerCount: 2, hoursEach: 3 },
        { activityTypeId: '1', workerCount: 1, hoursEach: 2.5 },
      ],
      description: 'Drip line checked',
      latitude: 25.18,
      longitude: 75.83,
    },
    photos: [{ uri: 'file:///p.jpg', mimeType: 'image/jpeg' }],
    queuedAt: expect.any(String),
  });
  expect(router.back).toHaveBeenCalled();
  expect(newClientId).toHaveBeenCalled();
});

test('asks to pick the work first', async () => {
  const user = userEvent.setup();
  await render(<AddWorkScreen />);
  await user.press(screen.getByRole('button', { name: '+ Add line' }));
  expect(screen.getByText(/Pick the work first/)).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: /Save/ }));
  expect(mockEnqueue).not.toHaveBeenCalled();
});

test('a note alone can be saved; without history, back goes home', async () => {
  router.canGoBack.mockReturnValue(false);
  mockLocation.mockResolvedValue(null);
  const user = userEvent.setup();
  await render(<AddWorkScreen />);
  await user.type(screen.getByLabelText('Note'), 'Rain all day, no work');
  await user.press(screen.getByRole('button', { name: /Save/ }));
  expect(mockEnqueue.mock.calls[0][0].payload).toEqual({
    activityDate: '2026-11-29', clientId: 'client-1', lines: [], description: 'Rain all day, no work',
  });
  expect(router.replace).toHaveBeenCalledWith('/home');
});

test('lines show "Work" for an activity type that has since disappeared; back button', async () => {
  const user = userEvent.setup();
  const r = await render(<AddWorkScreen />);
  await user.press(screen.getByRole('button', { name: 'Weeding' }));
  await user.press(screen.getByRole('button', { name: '+ Add line' }));
  mockCatalog.mockReturnValue({ catalog: { zones: [], activityTypes: [] }, error: null, refresh });
  await r.rerender(<AddWorkScreen />);
  expect(screen.getByText(/^Work 1/)).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Back' }));
  expect(router.back).toHaveBeenCalled();
});
