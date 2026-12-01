import { render, screen, userEvent } from '@testing-library/react-native';
import { ActivityGrid, Stepper, ZoneChips, iconFor } from '../../src/components/pickers';
import { Banner, Button, Header, Heading } from '../../src/components/ui';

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
