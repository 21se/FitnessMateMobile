import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Gesture, type GestureType } from 'react-native-gesture-handler';
import Animated, {
  LinearTransition,
  runOnJS,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
} from 'react-native-reanimated';
import {
  moveItem,
  offsetForReorder,
  targetIndexForDrag,
  type TItemLayout,
} from '@/shared/lib/reorder';

export type TSortableDragGesture = GestureType;

type TProps<T> = {
  data: readonly T[];
  keyExtractor: (item: T) => string;
  onReorder: (from: number, to: number) => void;
  renderItem: (item: T, index: number, dragGesture: TSortableDragGesture) => ReactNode;
  accessibilityHint?: string;
  disabled?: boolean;
  gap?: number;
};

type TDragState = {
  key: string;
  from: number;
  to: number;
  layouts: TItemLayout[];
  settling: boolean;
  committed: boolean;
};

const spring = { damping: 26, stiffness: 260, overshootClamping: true };

export function SortableList<T>({
  data,
  keyExtractor,
  onReorder,
  renderItem,
  accessibilityHint = 'Long press and drag to change position',
  disabled = false,
  gap = 14,
}: TProps<T>) {
  const layouts = useRef(new Map<string, TItemLayout>());
  const dragRef = useRef<TDragState | null>(null);
  const [drag, setDrag] = useState<TDragState | null>(null);
  const [settlingLayout, setSettlingLayout] = useState(false);
  const [visibleData, setVisibleData] = useState(data);

  useEffect(() => {
    if (dragRef.current === null) {
      setVisibleData(data);
    }
  }, [data]);

  const beginDrag = useCallback(
    (key: string, index: number) => {
      if (dragRef.current) {
        return;
      }

      const snapshot = visibleData.map((item) => layouts.current.get(keyExtractor(item)));

      if (snapshot.some((layout) => !layout)) {
        return;
      }

      const next: TDragState = {
        key,
        from: index,
        to: index,
        layouts: snapshot as TItemLayout[],
        settling: false,
        committed: true,
      };
      dragRef.current = next;
      setDrag(next);
    },
    [visibleData, keyExtractor],
  );

  const updateDrag = useCallback((key: string, translationY: number) => {
    const current = dragRef.current;

    if (!current || current.key !== key || current.settling) {
      return;
    }

    const source = current.layouts[current.from];
    const to = targetIndexForDrag(
      current.from,
      source.y + source.height / 2 + translationY,
      current.layouts,
    );

    if (to !== current.to) {
      const next = { ...current, to };
      dragRef.current = next;
      setDrag(next);
    }
  }, []);

  const releaseDrag = useCallback((key: string, committed: boolean) => {
    const current = dragRef.current;

    if (current?.key === key) {
      const next = {
        ...current,
        to: committed ? current.to : current.from,
        settling: true,
        committed,
      };
      dragRef.current = next;
      setDrag(next);
    }
  }, []);

  const finishDrag = useCallback(
    (key: string) => {
      const current = dragRef.current;

      if (!current || current.key !== key) {
        return;
      }

      dragRef.current = null;
      setSettlingLayout(true);
      setDrag(null);

      if (current.committed && current.from !== current.to) {
        // Commit the settled preview locally even if the parent saves asynchronously.
        // Its later acknowledgement then keeps the same native row coordinates.
        setVisibleData(moveItem(visibleData, current.from, current.to));
        onReorder(current.from, current.to);
      }

      // Re-enable normal layout transitions after the transformed preview becomes native order.
      requestAnimationFrame(() => setSettlingLayout(false));
    },
    [onReorder, visibleData],
  );

  return (
    <View style={{ gap }}>
      {visibleData.map((item, index) => {
        const key = keyExtractor(item);
        const offset = drag ? offsetForReorder(index, drag.from, drag.to, drag.layouts) : 0;

        return (
          <SortableRow
            accessibilityHint={accessibilityHint}
            disabled={disabled}
            dragging={drag !== null}
            active={drag?.key === key}
            settling={drag?.settling ?? false}
            animateLayout={drag === null && !settlingLayout}
            offset={offset}
            key={key}
            testID={`sortable-item-${key}`}
            onLayout={(layout) => layouts.current.set(key, layout)}
            onDragStart={() => beginDrag(key, index)}
            onDrag={(translationY) => updateDrag(key, translationY)}
            onRelease={(committed) => releaseDrag(key, committed)}
            onDrop={() => finishDrag(key)}
            renderItem={(dragGesture) => renderItem(item, index, dragGesture)}
          />
        );
      })}
    </View>
  );
}

function SortableRow({
  accessibilityHint,
  disabled,
  dragging,
  active,
  settling,
  animateLayout,
  offset,
  onDrag,
  onDragStart,
  onRelease,
  onDrop,
  onLayout,
  renderItem,
  testID,
}: {
  accessibilityHint: string;
  disabled: boolean;
  dragging: boolean;
  active: boolean;
  settling: boolean;
  animateLayout: boolean;
  offset: number;
  onDrag: (translationY: number) => void;
  onDragStart: () => void;
  onRelease: (committed: boolean) => void;
  onDrop: () => void;
  onLayout: (layout: TItemLayout) => void;
  renderItem: (dragGesture: TSortableDragGesture) => ReactNode;
  testID: string;
}) {
  const translateY = useSharedValue(0);
  const previewY = useSharedValue(0);
  const isActive = useSharedValue(false);
  const dropCallback = useRef(onDrop);

  useLayoutEffect(() => {
    dropCallback.current = onDrop;
  }, [onDrop]);
  const notifyDrop = useCallback(() => dropCallback.current(), []);

  useLayoutEffect(() => {
    if (!dragging) {
      // Native order and preview transforms settle in the same commit after drop.
      translateY.set(0);
      previewY.set(0);
      isActive.set(false);
    } else if (!active) {
      previewY.set(withSpring(offset, spring));
    } else {
      isActive.set(true);

      if (settling) {
        translateY.set(
          withSpring(offset, spring, (finished) => {
            if (finished) {
              runOnJS(notifyDrop)();
            }
          }),
        );
      }
    }
  }, [active, dragging, isActive, notifyDrop, offset, previewY, settling, translateY]);

  const gesture = Gesture.Pan()
    .withTestId(testID)
    .enabled(!disabled)
    .maxPointers(1)
    .activateAfterLongPress(350)
    .onStart(() => {
      runOnJS(onDragStart)();
    })
    .onUpdate((event) => {
      translateY.set(event.translationY);
      runOnJS(onDrag)(event.translationY);
    })
    .onEnd((_event, success) => {
      if (success) {
        runOnJS(onRelease)(true);
      }
    })
    .onFinalize((_event, success) => {
      if (!success) {
        runOnJS(onRelease)(false);
      }
    });

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: isActive.get() ? 0.96 : 1,
    transform: [{ translateY: isActive.get() ? translateY.get() : previewY.get() }],
    zIndex: isActive.get() ? 10 : 0,
    elevation: isActive.get() ? 6 : 0,
  }));

  const measure = (event: LayoutChangeEvent) => onLayout(event.nativeEvent.layout);

  return (
    <Animated.View
      accessibilityHint={accessibilityHint}
      layout={animateLayout ? LinearTransition.duration(180) : undefined}
      onLayout={measure}
      style={[styles.row, animatedStyle]}
      testID={testID}
    >
      {renderItem(gesture)}
    </Animated.View>
  );
}

const styles = StyleSheet.create({ row: { position: 'relative' } });
