import type { ComponentProps } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { render, renderHook, screen, userEvent, waitFor } from '@testing-library/react-native';
import { Text } from 'react-native';
import { LangChooser } from '../../src/components/LangChooser';
import { Heading, Tile } from '../../src/components/ui';
import { HarvestForm } from '../../src/components/HarvestForm';
import { LangProvider, bi, biParts, cropParts, getLang, setCurrentLang, useLang } from '../../src/lib/lang';
import { pinLengthFor, rememberPinLength } from '../../src/lib/pinLength';

jest.mock('expo-router', () => require('../mocks/expo-router'));

beforeEach(async () => {
  await AsyncStorage.clear();
  setCurrentLang('both');
});
afterAll(() => setCurrentLang('both'));

test('bi and biParts follow the language', () => {
  expect(getLang()).toBe('both');
  expect(bi('Save', 'सेव करें')).toBe('सेव करें · Save');
  expect(biParts('Save', 'सेव करें')).toEqual({ main: 'सेव करें', second: 'Save' });
  expect(biParts('Save')).toEqual({ main: 'Save' });
  setCurrentLang('en');
  expect(bi('Save', 'सेव करें')).toBe('Save');
  expect(biParts('Save', 'सेव करें')).toEqual({ main: 'Save' });
  setCurrentLang('hi');
  expect(bi('Save', 'सेव करें')).toBe('सेव करें');
  expect(biParts('Save', 'सेव करें')).toEqual({ main: 'सेव करें' });
});

test('crop names are Hindi first unless the phone is set to English', () => {
  expect(cropParts('Okra', 'भिंडी')).toEqual({ main: 'भिंडी', second: 'Okra' });
  expect(cropParts('Kalibatli', null)).toEqual({ main: 'Kalibatli' });
  expect(cropParts('Okra', 'भिंडी', true)).toEqual({ main: 'भिंडी', second: 'Okra' });
  setCurrentLang('en');
  expect(cropParts('Okra', 'भिंडी')).toEqual({ main: 'Okra' });
  expect(cropParts('Okra', 'भिंडी', true)).toEqual({ main: 'भिंडी', second: 'Okra' });
  setCurrentLang('hi');
  expect(cropParts('Okra', 'भिंडी')).toEqual({ main: 'भिंडी' });
});

test('useLang outside the provider is "both" and does nothing', async () => {
  const { result } = await renderHook(() => useLang());
  expect(result.current.lang).toBe('both');
  await result.current.setLang('hi');
});

test('the chooser switches labels at once and the phone remembers it', async () => {
  const user = userEvent.setup();
  await render(
    <LangProvider>
      <Heading en="Your PIN" hi="अपना पिन" />
      <Tile en="Add work" hi="काम जोड़ें" icon="sprout" onPress={() => undefined} />
      <LangChooser />
    </LangProvider>,
  );
  expect(screen.getByText(/^अपना पिन · Your PIN/)).toBeOnTheScreen();
  expect(screen.getByRole('button', { name: 'दोनों · Both' })).toBeSelected();
  await user.press(screen.getByRole('button', { name: 'हिन्दी' }));
  expect(screen.getByText('अपना पिन')).toBeOnTheScreen();
  expect(screen.queryByText(/Your PIN/)).not.toBeOnTheScreen();
  expect(screen.getByText('काम जोड़ें')).toBeOnTheScreen();
  expect(screen.queryByText('Add work')).not.toBeOnTheScreen();
  expect(await AsyncStorage.getItem('farmwork.lang')).toBe('"hi"');
  await user.press(screen.getByRole('button', { name: 'English' }));
  expect(screen.getByText('Your PIN')).toBeOnTheScreen();
  expect(screen.queryByText(/अपना पिन/)).not.toBeOnTheScreen();
});

test('a saved language is used when the app opens; junk is ignored', async () => {
  await AsyncStorage.setItem('farmwork.lang', '"en"');
  const Show = () => <Text>{useLang().lang}</Text>;
  await render(
    <LangProvider>
      <Show />
    </LangProvider>,
  );
  await waitFor(() => expect(screen.getByText('en')).toBeOnTheScreen());
  expect(getLang()).toBe('en');

  setCurrentLang('both');
  await AsyncStorage.setItem('farmwork.lang', '"fr"');
  await render(
    <LangProvider>
      <Show />
    </LangProvider>,
  );
  expect(await screen.findByText('both')).toBeOnTheScreen();
});

test('harvest form in English only and in Hindi only', async () => {
  const crops = [{ id: '17', name: 'Okra', localName: 'भिंडी', category: null }];
  setCurrentLang('en');
  const props: ComponentProps<typeof HarvestForm> = { crops: crops as never, onSave: jest.fn() };
  const { unmount } = await render(<HarvestForm {...props} />);
  expect(screen.getByText('Okra')).toBeOnTheScreen();
  expect(screen.queryByText('भिंडी')).not.toBeOnTheScreen();
  expect(screen.getByText('High')).toBeOnTheScreen();
  expect(screen.queryByText('बढ़िया')).not.toBeOnTheScreen();
  await unmount();
  setCurrentLang('hi');
  await render(<HarvestForm {...props} />);
  expect(screen.getByText('भिंडी')).toBeOnTheScreen();
  expect(screen.getByText('बढ़िया')).toBeOnTheScreen();
});

test('PIN length is remembered per worker, never the PIN', async () => {
  expect(await pinLengthFor('w1')).toBeUndefined();
  await rememberPinLength('w1', 5);
  await rememberPinLength('w2', 4);
  expect(await pinLengthFor('w1')).toBe(5);
  expect(await AsyncStorage.getItem('farmwork.pinLengths')).toBe('{"w1":5,"w2":4}');
});
