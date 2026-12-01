import { render, screen, userEvent } from '@testing-library/react-native';
import { Text, useWindowDimensions } from 'react-native';
import { ActivityGrid, Stepper, ZoneChips, iconFor } from '../../src/components/pickers';
import { Banner, Button, Header, Heading, Screen, TextLink, Tile } from '../../src/components/ui';
import { colors, ownerColors } from '../../src/components/theme';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('react-native/Libraries/Utilities/useWindowDimensions', () => ({ __esModule: true, default: jest.fn() }));
const windowSize = useWindowDimensions as jest.Mock;
beforeEach(() => windowSize.mockReturnValue({ width: 390, height: 844, scale: 2, fontScale: 1 }));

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
  expect(screen.getByTestId('busy')).toBeBusy();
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
      <Button label="Go" onPress={jest.fn()} />
    </Screen>,
  );
  expect(screen.getByRole('button', { name: 'Go' })).toHaveStyle({ backgroundColor: colors.primary });
  expect(screen.queryByTestId('mode-badge')).not.toBeOnTheScreen();
  await screen.unmount();

  await render(
    <Screen mode="owner">
      <Header title="Welcome" badge="Owner mode" />
      <Button label="Go" onPress={jest.fn()} />
      <Button label="Other" variant="secondary" onPress={jest.fn()} />
    </Screen>,
  );
  expect(screen.getByRole('button', { name: 'Go' })).toHaveStyle({ backgroundColor: ownerColors.primary });
  expect(screen.getByRole('button', { name: 'Other' })).toHaveStyle({ borderColor: ownerColors.primary });
  expect(screen.getByTestId('mode-badge')).toHaveTextContent('Owner mode');
});

test('Screen: phone width fills the screen; wide screens get a centred column', async () => {
  await render(
    <Screen>
      <Text>Hi</Text>
    </Screen>,
  );
  expect(screen.getByTestId('page')).toHaveStyle({ backgroundColor: colors.ground });
  expect(screen.getByTestId('screen')).not.toHaveStyle({ borderLeftWidth: 1 });
  await screen.unmount();

  windowSize.mockReturnValue({ width: 1280, height: 800, scale: 1, fontScale: 1 });
  await render(
    <Screen mode="owner">
      <Text>Hi</Text>
    </Screen>,
  );
  expect(screen.getByTestId('page')).toHaveStyle({ backgroundColor: ownerColors.gutter });
  expect(screen.getByTestId('screen')).toHaveStyle({ maxWidth: 640, borderLeftWidth: 1, borderColor: ownerColors.border });
});

test('Tile and TextLink work with just a label', async () => {
  const onTile = jest.fn();
  const onLink = jest.fn();
  const user = userEvent.setup();
  await render(
    <>
      <Tile en="Workers" icon="account-group" onPress={onTile} />
      <TextLink label="Owner login" onPress={onLink} />
    </>,
  );
  await user.press(screen.getByRole('button', { name: 'Workers' }));
  await user.press(screen.getByRole('link', { name: 'Owner login' }));
  expect(onTile).toHaveBeenCalled();
  expect(onLink).toHaveBeenCalled();
});

test('Header shows the farm brand and a Home button for the right side of the app', async () => {
  const { router } = jest.requireMock('expo-router') as { router: { replace: jest.Mock } };
  router.replace.mockClear();
  const user = userEvent.setup();
  const r = await render(<Header title="Add Work" />);
  expect(screen.getByTestId('brand')).toHaveTextContent('Kovana Natural Farm');
  await user.press(screen.getByRole('button', { name: 'Home' }));
  expect(router.replace).toHaveBeenLastCalledWith('/');

  await r.rerender(
    <Screen mode="owner">
      <Header title="Reports" farm="Other Farm" />
    </Screen>,
  );
  expect(screen.getByTestId('brand')).toHaveTextContent('Other Farm');
  await user.press(screen.getByRole('button', { name: 'Home' }));
  expect(router.replace).toHaveBeenLastCalledWith('/owner');

  await r.rerender(<Header title="Home" home={false} />);
  expect(screen.queryByRole('button', { name: 'Home' })).not.toBeOnTheScreen();
});
