import { render, screen, userEvent } from '@testing-library/react-native';
import { CropPicker } from '../../src/components/CropPicker';

jest.mock('expo-router', () => require('../mocks/expo-router'));
jest.mock('../../src/lib/owner', () => require('../mocks/owner'));

test('crop chips show the Hindi name first, English after it; picked by name', async () => {
  const user = userEvent.setup();
  const onChange = jest.fn();
  const crops = [
    { id: '17', name: 'Okra', localName: 'भिंडी' },
    { id: '33', name: 'Kalibatli', localName: null },
  ];
  await render(<CropPicker crops={crops} value={null} onChange={onChange} />);
  expect(screen.getByText('भिंडी · Okra')).toBeOnTheScreen();
  expect(screen.getByText('Kalibatli')).toBeOnTheScreen();
  await user.press(screen.getByLabelText('Okra'));
  expect(onChange).toHaveBeenCalledWith('17');
});
