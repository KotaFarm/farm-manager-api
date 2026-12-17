import { render, screen, userEvent } from '@testing-library/react-native';
import { Text, useWindowDimensions } from 'react-native';
import { ActivityGrid, Stepper, ZoneChips, iconFor } from '../../src/components/pickers';
import { paperSettings, screenOptions } from '../../src/app/_layout';
import { Banner, Button, CheckBox, Header, Heading, Screen, TextField, TextLink, Tile } from '../../src/components/ui';
import { colors, ownerColors } from '../../src/components/theme';

jest.mock('../../src/lib/useWorkTeller', () => ({ useWorkTeller: () => null }));
jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({
  __esModule: true,
  default: jest.fn(),
}));
const windowSize = useWindowDimensions as jest.Mock;
beforeEach(() =>
  windowSize.mockReturnValue({
    width: 390,
    height: 844,
    scale: 2,
    fontScale: 1,
  }),
);

const types = [
  { id: '1', name: 'Irrigation', localName: 'सिंचाई', icon: 'irrigation' },
  { id: '9', name: 'Mulching', localName: null, icon: null },
];
const zones = [
  { id: '7', name: 'Okra Field', crop: null },
  { id: '8', name: 'Gourds', crop: null },
];

test('icons: known keys map to icons, anything else is "more"', () => {
  expect(iconFor('weeding')).toBe('sprout');
  expect(iconFor('unknown')).toBe('dots-horizontal');
  expect(iconFor(null)).toBe('dots-horizontal');
});

test('ActivityGrid shows names and local names and reports taps', async () => {
  const onSelect = jest.fn();
  await render(<ActivityGrid types={types} selectedId="1" onSelect={onSelect} />);
  expect(screen.getByRole('button', { name: 'Irrigation' })).toBeSelected();
  expect(screen.getByText('सिंचाई')).toBeOnTheScreen();
  await userEvent.setup().press(screen.getByRole('button', { name: 'Mulching' }));
  expect(onSelect).toHaveBeenCalledWith('9');
});

test('ZoneChips select, and tapping the selected zone clears it', async () => {
  const onSelect = jest.fn();
  const user = userEvent.setup();
  await render(<ZoneChips zones={zones} selectedId="7" onSelect={onSelect} />);
  await user.press(screen.getByRole('button', { name: 'Gourds' }));
  expect(onSelect).toHaveBeenLastCalledWith('8');
  await user.press(screen.getByRole('button', { name: 'Okra Field' }));
  expect(onSelect).toHaveBeenLastCalledWith(null);
});

test('worker ZoneChips are tiles: picture, Hindi big, English small; owner screens keep plain chips', async () => {
  const { setCurrentLang } = jest.requireActual('../../src/lib/lang');
  const hindi = [
    { id: '7', name: 'Okra Field', localName: 'भिंडी खेत', crop: null },
    { id: '8', name: 'Native Forest', localName: null, crop: null },
  ];
  await render(<ZoneChips zones={hindi} selectedId="7" onSelect={jest.fn()} />);
  expect(screen.getByRole('button', { name: 'भिंडी खेत, Okra Field' })).toBeSelected();
  expect(screen.getByText('भिंडी खेत')).toBeOnTheScreen();
  expect(screen.getByText('🌲')).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'Native Forest' })).not.toBeSelected();
  setCurrentLang('en');
  await render(<ZoneChips zones={hindi} selectedId={null} onSelect={jest.fn()} />);
  expect(screen.getByRole('button', { name: 'Okra Field' })).toBeOnTheScreen();
  expect(screen.queryByText('भिंडी खेत')).not.toBeOnTheScreen();
  setCurrentLang('both');
  const onSelect = jest.fn();
  await render(
    <Screen mode="owner">
      <ZoneChips zones={hindi} selectedId="8" onSelect={onSelect} />
    </Screen>,
  );
  expect(screen.queryByText('🌲')).not.toBeOnTheScreen();
  await userEvent.setup().press(screen.getByRole('button', { name: 'Okra Field' }));
  expect(onSelect).toHaveBeenLastCalledWith('7');
  await userEvent.setup().press(screen.getByRole('button', { name: 'Native Forest' }));
  expect(onSelect).toHaveBeenLastCalledWith(null);
});

test('Stepper buttons', async () => {
  const onMinus = jest.fn();
  const onPlus = jest.fn();
  const user = userEvent.setup();
  await render(<Stepper label="Workers" unitLabel="workers" value={3} onMinus={onMinus} onPlus={onPlus} />);
  expect(screen.getByText('3')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Fewer workers' }));
  await user.press(screen.getByRole('button', { name: 'More workers' }));
  expect(onMinus).toHaveBeenCalledTimes(1);
  expect(onPlus).toHaveBeenCalledTimes(1);
});

test('Button variants, busy and disabled states', async () => {
  const onPress = jest.fn();
  await render(
    <>
      <Button label="Save" onPress={onPress} icon="check" />
      <Button label="Later" variant="secondary" onPress={onPress} disabled />
      <Button label="Busy" onPress={onPress} busy testID="busy" />
    </>,
  );
  await userEvent.setup().press(screen.getByRole('button', { name: 'Save' }));
  expect(onPress).toHaveBeenCalledTimes(1);
  expect(screen.getByRole('button', { name: 'Later' })).toBeDisabled();
  // Busy: a spinner, and it can't be pressed twice.
  expect(screen.getByTestId('busy')).toBeDisabled();
  expect(screen.getByRole('progressbar')).toBeOnTheScreen();
});

test('Header with back button and extra content; Banner tones; Heading', async () => {
  const onBack = jest.fn();
  await render(
    <>
      <Header title="Add Work" subtitle="काम जोड़ें" onBack={onBack} />
      <Header title="Plain" />
      <Banner tone="info">Saved</Banner>
      <Banner tone="warn">Waiting</Banner>
      <Banner tone="error">Oops</Banner>
      <Heading en="Where?" hi="कहाँ?" />
      <Heading en="Only English" />
    </>,
  );
  await userEvent.setup().press(screen.getByRole('button', { name: 'Back' }));
  expect(onBack).toHaveBeenCalled();
  expect(screen.getAllByRole('alert')).toHaveLength(3);
  expect(screen.getByText('Only English')).toBeOnTheScreen();
});

test('Screen: worker screens are green, owner screens indigo with a mode label', async () => {
  await render(
    <Screen>
      <Header title="Home" />
      <Button label="Go" onPress={jest.fn()} testID="go" />
    </Screen>,
  );
  expect(screen.getByTestId('go-container')).toHaveStyle({
    backgroundColor: colors.primary,
  });
  expect(screen.queryByTestId('mode-badge')).not.toBeOnTheScreen();
  await screen.unmount();

  await render(
    <Screen mode="owner">
      <Header title="Welcome" badge="Owner mode" />
      <Button label="Go" onPress={jest.fn()} testID="go" />
      <Button label="Other" variant="secondary" onPress={jest.fn()} testID="other" />
    </Screen>,
  );
  expect(screen.getByTestId('go-container')).toHaveStyle({
    backgroundColor: ownerColors.primary,
  });
  expect(screen.getByTestId('other-container')).toHaveStyle({
    borderColor: ownerColors.primary,
  });
  expect(screen.getByTestId('mode-badge')).toHaveTextContent('Owner mode');
});

test('Screen: phone width fills the screen; wide screens get a centred column', async () => {
  await render(
    <Screen>
      <Text>Hi</Text>
    </Screen>,
  );
  expect(screen.getByTestId('page')).toHaveStyle({
    backgroundColor: colors.ground,
  });
  expect(screen.getByTestId('screen')).not.toHaveStyle({ borderLeftWidth: 1 });
  await screen.unmount();

  windowSize.mockReturnValue({
    width: 1280,
    height: 800,
    scale: 1,
    fontScale: 1,
  });
  await render(
    <Screen mode="owner">
      <Text>Hi</Text>
    </Screen>,
  );
  expect(screen.getByTestId('page')).toHaveStyle({
    backgroundColor: ownerColors.gutter,
  });
  expect(screen.getByTestId('screen')).toHaveStyle({
    maxWidth: 640,
    borderLeftWidth: 1,
    borderColor: ownerColors.border,
  });
});

test('Tile and TextLink work with just a label', async () => {
  const onTile = jest.fn();
  const onLink = jest.fn();
  const user = userEvent.setup();
  await render(
    <>
      <Tile en="Workers" icon="account-group" onPress={onTile} />
      <Tile en="Harvests" hi="तुड़ाई" note="Kilograms by crop" icon="basket" onPress={onTile} />
      <TextLink label="Owner login" onPress={onLink} />
    </>,
  );
  await user.press(screen.getByRole('button', { name: 'Workers' }));
  await user.press(screen.getByRole('link', { name: 'Owner login' }));
  expect(onTile).toHaveBeenCalled();
  expect(onLink).toHaveBeenCalled();
});

test('Header: the house at the top left is Home on worker screens, next to the back arrow; owner screens have none', async () => {
  const { router } = jest.requireMock('expo-router') as {
    router: { replace: jest.Mock };
  };
  router.replace.mockClear();
  const user = userEvent.setup();
  const onBack = jest.fn();
  const r = await render(<Header title="Add Work" onBack={onBack} />);
  expect(screen.getByTestId('brand')).toHaveTextContent('Kovana Natural Farm');
  await user.press(screen.getByRole('button', { name: 'Home' }));
  expect(router.replace).toHaveBeenLastCalledWith('/');
  await user.press(screen.getByRole('button', { name: 'Back' }));
  expect(onBack).toHaveBeenCalledTimes(1);

  // Owner screens: one slim row, no house (the Today tab is always at the bottom).
  await r.rerender(
    <Screen mode="owner">
      <Header title="Reports" subtitle="This month" badge="Owner" onBack={onBack} right={<Text>R</Text>} />
    </Screen>,
  );
  expect(screen.queryByTestId('brand')).toBeNull();
  expect(screen.getByText('This month')).toBeOnTheScreen();
  expect(screen.getByText('R')).toBeOnTheScreen();
  await user.press(screen.getByRole('button', { name: 'Back' }));
  expect(onBack).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('button', { name: 'Home' })).toBeNull();
  await r.rerender(
    <Screen mode="owner">
      <Header title="Today" />
      <Heading en="Only" hi="हिंदी" />
    </Screen>,
  );
  expect(screen.queryByRole('button', { name: 'Back' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Home' })).toBeNull();
  expect(screen.queryByText(/हिंदी/)).toBeNull(); // owner screens are English only
});

test('CheckBox: English · Hindi for workers, English only for owners; TextField labels', async () => {
  const onPress = jest.fn();
  const onChange = jest.fn();
  const r = await render(
    <>
      <CheckBox en="Harvests" hi="तुड़ाई" checked onPress={onPress} />
      <TextField label="Farm code" value="" onChangeText={onChange} />
    </>,
  );
  expect(screen.getByText('तुड़ाई · Harvests', { includeHiddenElements: true })).toBeOnTheScreen();
  expect(screen.getByRole('checkbox', { name: 'Harvests' })).toBeChecked();
  await userEvent.setup().press(screen.getByRole('checkbox', { name: 'Harvests' }));
  expect(onPress).toHaveBeenCalled();
  await userEvent.setup().type(screen.getByLabelText('Farm code'), 'A');
  expect(onChange).toHaveBeenCalledWith('A');
  await r.rerender(
    <Screen mode="owner">
      <CheckBox en="Harvests" hi="तुड़ाई" checked={false} onPress={onPress} />
    </Screen>,
  );
  expect(screen.getByText('Harvests', { includeHiddenElements: true })).toBeOnTheScreen();
  expect(screen.getByRole('checkbox', { name: 'Harvests' })).not.toBeChecked();
});

test('Paper icons use the app icon set', async () => {
  await render(paperSettings.icon({ name: 'home', size: 20, color: 'red' }));
  expect(screen.toJSON()).toBeTruthy();
});

test('switching tabs is instant; other screens keep the usual transition', () => {
  expect(screenOptions({ route: { name: 'sales' } })).toEqual({ headerShown: false, animation: 'none' });
  expect(screenOptions({ route: { name: 'harvests' } }).animation).toBe('none');
  expect(screenOptions({ route: { name: 'owner-add-harvest' } }).animation).toBe('default');
});
