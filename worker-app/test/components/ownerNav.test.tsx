import { render, screen, userEvent } from '@testing-library/react-native';
import { act, fireEvent } from '@testing-library/react-native';
import { AddFab, FabScrollProvider, OwnerScroll, SectionTabs, SyncDot } from '../../src/components/ownerNav';
import { addActions, fieldSections, ownerTabs, teamSections } from '../../src/lib/ownerNav';
import { managerFarm, ownerFarm } from '../mocks/owner';

jest.mock('expo-router', () => require('../mocks/expo-router'));

const dot = { syncing: false, waiting: 0, refused: 0, online: true, syncedAt: null, onPress: jest.fn() };

describe('SyncDot', () => {
  test.each([
    [{}, 'Loading. Tap to refresh'],
    [{ syncedAt: new Date().toISOString() }, 'All saved, updated just now. Tap to refresh'],
    [{ refused: 2, waiting: 1 }, '2 not accepted. Tap to refresh'],
    [{ waiting: 3 }, '3 waiting to send. Tap to refresh'],
    [{ waiting: 3, online: false }, '3 waiting to send. Tap to refresh'],
    [{ online: false }, 'Offline, showing saved copy. Tap to refresh'],
    [{ syncing: true }, 'Loading. Tap to refresh'],
  ])('%o', async (over, label) => {
    const onPress = jest.fn();
    await render(<SyncDot {...dot} {...over} onPress={onPress} />);
    await userEvent.setup().press(screen.getByRole('button', { name: label }));
    expect(onPress).toHaveBeenCalled();
  });

  test.each([
    [{ syncedAt: new Date().toISOString() }, null],
    [{ refused: 2, waiting: 1 }, '2 not sent'],
    [{ waiting: 3 }, '3 waiting'],
    [{ online: false }, 'Offline'],
  ])('a short word next to the icon when something is not right: %o', async (over, word) => {
    await render(<SyncDot {...dot} {...over} />);
    if (word) expect(screen.getByTestId('sync-label')).toHaveTextContent(word);
    else expect(screen.queryByTestId('sync-label')).not.toBeOnTheScreen();
  });
});

describe('+ button and scrolling', () => {
  test('AddFab drops its label once the list is scrolled', async () => {
    await render(
      <FabScrollProvider>
        <OwnerScroll testID="s" />
        <AddFab label="Sale" onPress={jest.fn()} />
      </FabScrollProvider>,
    );
    expect(screen.getByText('Sale')).toBeOnTheScreen();
    await act(() => fireEvent.scroll(screen.getByTestId('s'), { nativeEvent: { contentOffset: { y: 25 } } }));
    expect(screen.queryByText('Sale')).not.toBeOnTheScreen();
  });

  test('outside a Screen, scrolling does nothing', async () => {
    await render(<OwnerScroll testID="s" />);
    await act(() => fireEvent.scroll(screen.getByTestId('s'), { nativeEvent: { contentOffset: { y: 25 } } }));
    expect(screen.getByTestId('s')).toBeOnTheScreen();
  });
});

test('section tabs hide when there is only one screen', async () => {
  await render(<SectionTabs sections={fieldSections({ ...managerFarm, permissions: ['sales:write'] })} current="sales" />);
  expect(screen.queryByRole('tab')).toBeNull();
});

test('tabs, sections and + Add follow permissions', () => {
  expect(ownerTabs(ownerFarm).map((t) => t.key)).toEqual(['today', 'field', 'sales', 'team']);
  expect(ownerTabs(null).map((t) => t.key)).toEqual(['today', 'team']);
  // A Viewer: every tab, opening on Photos.
  expect(ownerTabs({ ...managerFarm, role: 'viewer' }).find((t) => t.key === 'field')?.path).toBe('/photos');
  expect(ownerTabs({ ...managerFarm, permissions: ['sales:read'] }).map((t) => t.key)).toEqual(['today', 'sales', 'team']);
  expect(teamSections(ownerFarm).map((s) => s.key)).toEqual(['workers', 'reports', 'people', 'crops']);
  expect(addActions(ownerFarm).map((a) => a.key)).toEqual(['sale', 'work', 'harvest', 'planting', 'tree']);
  expect(addActions({ ...managerFarm, role: 'viewer' })).toEqual([]);
});
