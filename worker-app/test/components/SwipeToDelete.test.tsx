import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Text } from 'react-native';
import { ACTION_W, SwipeToDelete, dragOffset, isSwipe, settlesOpen } from '../../src/components/SwipeToDelete';

const at = (pageX: number, pageY = 100) => ({ nativeEvent: { pageX, pageY } });

describe('swipe rules', () => {
  test('only a clearly sideways move is a swipe; a closed row only opens to the left', () => {
    expect(isSwipe(-5, 0, false)).toBe(false); // too small
    expect(isSwipe(-20, 20, false)).toBe(false); // more of a scroll
    expect(isSwipe(-30, 5, false)).toBe(true);
    expect(isSwipe(30, 5, false)).toBe(false);
    expect(isSwipe(30, 5, true)).toBe(true); // an open row closes to the right
  });

  test('the row stays between closed and open, and settles past half', () => {
    expect(dragOffset(0, 40)).toBe(0);
    expect(dragOffset(0, -500)).toBe(-ACTION_W);
    expect(dragOffset(-ACTION_W, 30)).toBe(-ACTION_W + 30);
    expect(settlesOpen(-ACTION_W / 2 - 1)).toBe(true);
    expect(settlesOpen(-ACTION_W / 2)).toBe(false);
  });
});

describe('SwipeToDelete', () => {
  test('without onDelete it is just the row', async () => {
    await render(
      <SwipeToDelete label="Okra" testID="h">
        <Text>Okra</Text>
      </SwipeToDelete>,
    );
    expect(screen.getByText('Okra')).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Delete Okra' })).not.toBeOnTheScreen();
  });

  test('swiping left uncovers Delete; a tap on the open row or a scroll closes it', async () => {
    const onDelete = jest.fn();
    await render(
      <SwipeToDelete label="Okra" onDelete={onDelete} testID="h">
        <Text>Okra</Text>
      </SwipeToDelete>,
    );
    const row = screen.getByTestId('h-row');
    // Closed: the button is hidden from screen readers, a touch isn't taken.
    expect(screen.queryByRole('button', { name: 'Delete Okra' })).not.toBeOnTheScreen();
    expect(row.props.onStartShouldSetResponderCapture(at(200))).toBe(false);
    expect(row.props.onMoveShouldSetResponderCapture(at(195, 130))).toBe(false); // a scroll
    expect(row.props.onMoveShouldSetResponderCapture(at(150))).toBe(true);
    expect(row.props.onResponderTerminationRequest()).toBe(false);
    // A short drag springs back closed.
    await act(async () => {
      row.props.onResponderMove(at(170));
      row.props.onResponderRelease(at(170));
    });
    expect(screen.queryByRole('button', { name: 'Delete Okra' })).not.toBeOnTheScreen();
    // A long one opens.
    row.props.onStartShouldSetResponderCapture(at(200));
    await act(async () => {
      row.props.onResponderMove(at(100));
      row.props.onResponderRelease(at(100));
    });
    expect(screen.getByRole('button', { name: 'Delete Okra' })).toBeOnTheScreen();
    // Open: the row takes a tap itself, and the tap closes it.
    expect(row.props.onStartShouldSetResponderCapture(at(150))).toBe(true);
    await act(async () => row.props.onResponderRelease(at(152)));
    expect(screen.queryByRole('button', { name: 'Delete Okra' })).not.toBeOnTheScreen();
    // Opened again, then the list takes the touch: it stays as it was.
    row.props.onStartShouldSetResponderCapture(at(200));
    await act(async () => row.props.onResponderRelease(at(100)));
    await act(async () => {
      row.props.onStartShouldSetResponderCapture(at(100));
      row.props.onResponderMove(at(160));
      row.props.onResponderTerminate();
    });
    expect(screen.getByRole('button', { name: 'Delete Okra' })).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Delete Okra' }));
    expect(onDelete).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Delete Okra' })).not.toBeOnTheScreen();
  });

  test('screen readers delete with an action', async () => {
    const onDelete = jest.fn();
    await render(
      <SwipeToDelete label="Okra" onDelete={onDelete} testID="h">
        <Text>Okra</Text>
      </SwipeToDelete>,
    );
    await fireEvent(screen.getByTestId('h'), 'accessibilityAction', { nativeEvent: { actionName: 'activate' } });
    expect(onDelete).not.toHaveBeenCalled();
    await fireEvent(screen.getByTestId('h'), 'accessibilityAction', { nativeEvent: { actionName: 'delete' } });
    expect(onDelete).toHaveBeenCalledTimes(1);
  });
});
