import { render, screen, userEvent } from '@testing-library/react-native';
import { act, fireEvent } from '@testing-library/react-native';
import { AddFab, FabScrollProvider, OwnerScroll, SectionTabs, SyncDot } from '../../src/components/ownerNav';
import { addActions, addGroups, fieldSections, listSections, moreGroups, ownerTabs, reportSections, setupSections, tabFor } from '../../src/lib/ownerNav';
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
  await render(<SectionTabs sections={fieldSections({ ...managerFarm, role: 'office' })} current="sales" />);
  expect(screen.queryByRole('tab')).toBeNull();
});

test('tabs, sections and + Add follow permissions', () => {
  expect(ownerTabs(ownerFarm).map((t) => t.key)).toEqual(['today', 'harvest', 'sales', 'field', 'menu']);
  expect(ownerTabs(null).map((t) => t.key)).toEqual(['today', 'menu']);
  // A Viewer: every tab, Field opening on Work.
  expect(ownerTabs({ ...managerFarm, role: 'viewer' }).find((t) => t.key === 'field')?.path).toBe('/work');
  // An Admin (office): Workers · Hours · More, and More doesn't repeat them.
  const office = { ...managerFarm, role: 'office' };
  expect(ownerTabs(office).map((t) => t.key)).toEqual(['workers', 'hours', 'menu']);
  expect(tabFor(office, 'workers')).toBe('workers');
  expect(tabFor(ownerFarm, 'workers')).toBe('menu');
  expect(moreGroups(office)).toEqual([]);
  expect(addActions(office)).toEqual([]);
  // More is for looking things up: Reports, Lists, and the Owner's Farm setup.
  expect(moreGroups(ownerFarm).map((g) => g.key)).toEqual(['reports', 'lists', 'setup']);
  expect(moreGroups(managerFarm).map((g) => g.key)).toEqual(['reports', 'lists']);
  // Farm setup (with People & roles) is for Owners only.
  expect(setupSections(managerFarm)).toEqual([]);
  expect([...listSections(null), ...reportSections(null), ...setupSections(null)]).toEqual([]);
  // Plantings change every season: they sit with the field work, not in setup.
  expect(fieldSections(ownerFarm).map((s) => s.key)).toEqual(['work', 'photos', 'trees', 'plantings']);
  expect(setupSections(ownerFarm).map((s) => s.key)).toEqual(['farm-profile', 'zones', 'infrastructure', 'documents', 'work-types', 'people']);
  expect(listSections(ownerFarm).map((s) => s.label)).toEqual(['Crops', 'Buyers', 'Workers']);
  // The Workers note says the farm code only to those who can see it (not Viewers).
  expect(listSections(ownerFarm)[2].note).toBe('Farm code, add workers, reset PINs');
  expect(listSections(managerFarm)[2].note).toBe('Who works here and the farm code');
  expect(listSections({ ...managerFarm, role: 'viewer' })[2].note).toBe('Who works here');
  expect(listSections({ ...managerFarm, role: 'viewer' })[0].note).toBe('Crops and their notes');
  expect(reportSections(ownerFarm).map((s) => s.key)).toEqual(['farm-review', 'harvest-months', 'sale-prices', 'farm-health', 'reports']);
  // The Sales tab is "Money" for those who see expenses too.
  expect(ownerTabs(managerFarm).find((t) => t.key === 'sales')?.label).toBe('Money');
  expect(ownerTabs({ ...managerFarm, role: 'viewer' }).find((t) => t.key === 'sales')?.label).toBe('Sales');
  // "+ Add": everything you add, in three groups, the same on every tab.
  expect(addGroups(ownerFarm).map((g) => [g.title, g.links.map((l) => l.key)])).toEqual([
    ['Every day', ['work', 'harvest', 'photo']],
    ['Money', ['sale', 'expense']],
    ['Plants & trees', ['planting', 'check', 'tag-tree']],
  ]);
  expect(addActions(managerFarm).map((a) => a.key)).toEqual(['work', 'harvest', 'photo', 'sale', 'expense', 'planting', 'check', 'tag-tree']);
  expect(addActions({ ...managerFarm, role: 'viewer' })).toEqual([]);
});

test('section tabs: tapping the current screen stays put, another switches', async () => {
  const { router } = require('../mocks/expo-router');
  router.replace.mockClear();
  await render(<SectionTabs sections={fieldSections(ownerFarm)} current="photos" />);
  await userEvent.setup().press(screen.getByRole('tab', { name: 'Photos' }));
  expect(router.replace).not.toHaveBeenCalled();
  await userEvent.setup().press(screen.getByRole('tab', { name: 'Trees' }));
  expect(router.replace).toHaveBeenCalledWith('/trees');
});
