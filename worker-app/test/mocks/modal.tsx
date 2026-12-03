import { useEffect, useRef, type ComponentProps } from 'react';

/**
 * React Native's <Modal> as on an iPhone: once it closes it calls
 * `onDismiss` (iOS sends that when the sheet has finished sliding away).
 * Set `modalDismiss.auto = false` to act as if the event never came.
 */
// React Native's own test stand-in (shows nothing while closed).
const Actual = jest.requireActual('@react-native/jest-preset/jest/mocks/Modal').default;

export const modalDismiss = { auto: true };

function Modal(props: ComponentProps<typeof Actual>) {
  const { onDismiss, visible } = props;
  const was = useRef(visible);
  useEffect(() => {
    if (was.current && !visible && modalDismiss.auto) onDismiss?.();
    was.current = visible;
  }, [visible, onDismiss]);
  return <Actual {...props} onDismiss={undefined} />;
}

export default Modal;
