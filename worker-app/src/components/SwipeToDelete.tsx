import { useRef, useState, type ReactNode } from 'react';
import { Animated, Platform, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { Icon, Text, TouchableRipple } from 'react-native-paper';
import { ownerColors as c, radius } from './theme';

/** Width of the red Delete button a swipe uncovers (px). */
export const ACTION_W = 96;
/** A finger must move this far sideways before the row follows it (px). */
const SLOP = 10;

/**
 * Whether a finger moving (dx, dy) from where it went down is a sideways
 * swipe of this row rather than a scroll: clearly more sideways than up or
 * down. A closed row only follows a swipe to the left.
 */
export function isSwipe(dx: number, dy: number, open: boolean): boolean {
  if (Math.abs(dx) < SLOP || Math.abs(dx) < Math.abs(dy) * 1.5) return false;
  return open || dx < 0;
}

/** Where the row sits while dragged: between closed (0) and fully open (-ACTION_W). */
export function dragOffset(start: number, dx: number): number {
  return Math.min(0, Math.max(-ACTION_W, start + dx));
}

/** Open when let go past half the button, else closed. */
export function settlesOpen(offset: number): boolean {
  return offset < -ACTION_W / 2;
}

const native = Platform.OS !== 'web';

/**
 * A list row that slides left to show a red Delete button (like a phone's
 * mail list). Built on React Native's own touch responders, so it needs no
 * new native module and works on the web app too. Taps on the row still
 * open it; a tap on an open row closes it. Screen readers get a "Delete"
 * action on the row instead of the gesture. Without `onDelete` the row is
 * plain (people who may not delete).
 */
export function SwipeToDelete(props: { children: ReactNode; label: string; onDelete?: () => void; testID: string }) {
  const [x] = useState(() => new Animated.Value(0));
  const [open, setOpenState] = useState(false);
  const openRef = useRef(false);
  const start = useRef({ x: 0, y: 0, offset: 0 });
  // Followed live while dragging (the Animated value isn't readable synchronously everywhere).
  const offset = useRef(0);

  if (!props.onDelete) return <>{props.children}</>;
  const onDelete = props.onDelete;

  const setOpen = (o: boolean) => {
    openRef.current = o;
    offset.current = o ? -ACTION_W : 0;
    setOpenState(o);
    Animated.spring(x, { toValue: offset.current, useNativeDriver: native, bounciness: 0 }).start();
  };
  const moved = (e: GestureResponderEvent) => ({ dx: e.nativeEvent.pageX - start.current.x, dy: e.nativeEvent.pageY - start.current.y });

  return (
    <View
      style={styles.wrap}
      testID={props.testID}
      accessibilityActions={[{ name: 'delete', label: 'Delete' }]}
      onAccessibilityAction={(e) => {
        if (e.nativeEvent.actionName === 'delete') onDelete();
      }}
    >
      <View style={styles.behind} accessibilityElementsHidden={!open} importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}>
        <TouchableRipple
          accessibilityRole="button"
          accessibilityLabel={`Delete ${props.label}`}
          onPress={() => {
            setOpen(false);
            onDelete();
          }}
          style={styles.action}
          rippleColor="rgba(255,255,255,0.3)"
        >
          <View style={styles.actionInner}>
            <Icon source="trash-can-outline" size={22} color={c.onPrimary} />
            <Text style={styles.actionLabel}>Delete</Text>
          </View>
        </TouchableRipple>
      </View>
      <Animated.View
        testID={`${props.testID}-row`}
        style={{ transform: [{ translateX: x }] }}
        // Note where every touch starts; never take it yet, so taps still reach the row.
        onStartShouldSetResponderCapture={(e) => {
          start.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY, offset: offset.current };
          // An open row takes a tap itself, to close.
          return openRef.current;
        }}
        // Take the touch from the row's button (and the list) once it is clearly sideways.
        onMoveShouldSetResponderCapture={(e) => {
          const { dx, dy } = moved(e);
          return isSwipe(dx, dy, openRef.current);
        }}
        onResponderTerminationRequest={() => false}
        onResponderMove={(e) => {
          offset.current = dragOffset(start.current.offset, moved(e).dx);
          x.setValue(offset.current);
        }}
        onResponderRelease={(e) => {
          const { dx } = moved(e);
          // A tap on an open row closes it.
          if (Math.abs(dx) < SLOP) return setOpen(false);
          setOpen(settlesOpen(dragOffset(start.current.offset, dx)));
        }}
        // The list took over (a scroll): go back to how it was.
        onResponderTerminate={() => setOpen(openRef.current)}
      >
        {props.children}
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'relative' },
  behind: {
    ...StyleSheet.absoluteFill,
    flexDirection: 'row',
    justifyContent: 'flex-end',
    borderRadius: radius.lg,
    backgroundColor: c.errorText,
    overflow: 'hidden',
  },
  action: { width: ACTION_W, justifyContent: 'center', alignItems: 'center' },
  actionInner: { alignItems: 'center', gap: 2 },
  actionLabel: { color: c.onPrimary, fontWeight: '700', fontSize: 13 },
});
