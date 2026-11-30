import { act, fireEvent, render } from '@testing-library/react-native';
import { Text } from 'react-native';
import { SortableList } from './sortable-list';

type TPanCallbacks = {
  onStart: () => void;
  onUpdate: (event: { translationY: number }) => void;
  onEnd: (event: object, success: boolean) => void;
  onFinalize: (event: object, success: boolean) => void;
};

describe('SortableList', () => {
  afterEach(() => jest.restoreAllMocks());
  it('renders stable sortable rows with long-press accessibility hints', async () => {
    const view = await render(
      <SortableList
        data={[
          { id: 'a', label: 'First' },
          { id: 'b', label: 'Second' },
        ]}
        keyExtractor={(item) => item.id}
        onReorder={jest.fn()}
        renderItem={(item) => <Text>{item.label}</Text>}
      />,
    );

    expect(view.getByTestId('sortable-item-a')).toHaveProp(
      'accessibilityHint',
      'Long press and drag to change position',
    );
    expect(view.getByTestId('sortable-item-b')).toBeTruthy();
  });

  it('keeps native rows stable during the preview and uses frozen geometry despite layout events', async () => {
    const callbacks = new Map<string, TPanCallbacks>();
    const onReorder = jest.fn();
    const view = await render(
      <SortableList
        data={[
          { id: 'a', label: 'First' },
          { id: 'b', label: 'Second' },
          { id: 'c', label: 'Third' },
        ]}
        keyExtractor={(item) => item.id}
        onReorder={onReorder}
        renderItem={(item, _index, gesture) => {
          callbacks.set(item.id, gesture.handlers as unknown as TPanCallbacks);

          return <Text>{item.label}</Text>;
        }}
      />,
    );

    for (const [key, y, height] of [
      ['a', 0, 80],
      ['b', 92, 140],
      ['c', 244, 90],
    ] as const) {
      await fireEvent(view.getByTestId(`sortable-item-${key}`), 'layout', {
        nativeEvent: { layout: { x: 0, y, width: 300, height } },
      });
    }

    await act(() => callbacks.get('a')!.onStart());
    await act(() => callbacks.get('a')!.onUpdate({ translationY: 240 }));
    expect(onReorder).not.toHaveBeenCalled();
    expect(view.getAllByText(/First|Second|Third/).map((node) => node.props.children)).toEqual([
      'First',
      'Second',
      'Third',
    ]);
    // A late onLayout from an animation must not move the hit-test thresholds.
    await fireEvent(view.getByTestId('sortable-item-c'), 'layout', {
      nativeEvent: { layout: { x: 0, y: 900, width: 300, height: 90 } },
    });
    await act(() => callbacks.get('a')!.onUpdate({ translationY: 240 }));
    await act(() => callbacks.get('a')!.onEnd({}, true));

    expect(onReorder).toHaveBeenCalledTimes(1);
    expect(onReorder).toHaveBeenCalledWith(0, 2);
  });

  it('returns a cancelled drag without committing the preview order', async () => {
    const callbacks = new Map<string, TPanCallbacks>();
    const onReorder = jest.fn();
    const view = await render(
      <SortableList
        data={['a', 'b']}
        keyExtractor={(item) => item}
        onReorder={onReorder}
        renderItem={(item, _index, gesture) => {
          callbacks.set(item, gesture.handlers as unknown as TPanCallbacks);

          return <Text>{item}</Text>;
        }}
      />,
    );

    for (const [key, y] of [
      ['a', 0],
      ['b', 92],
    ] as const) {
      await fireEvent(view.getByTestId(`sortable-item-${key}`), 'layout', {
        nativeEvent: { layout: { x: 0, y, width: 300, height: 80 } },
      });
    }

    await act(() => callbacks.get('a')!.onStart());
    await act(() => callbacks.get('a')!.onUpdate({ translationY: 120 }));
    await act(() => callbacks.get('a')!.onFinalize({}, false));

    expect(onReorder).not.toHaveBeenCalled();
  });

  it('suppresses layout animation for the settled drop and keeps that order until async acknowledgement', async () => {
    const callbacks = new Map<string, TPanCallbacks>();
    const frames: FrameRequestCallback[] = [];
    jest.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);

      return frames.length;
    });
    const onReorder = jest.fn();
    const content = (data: string[]) => (
      <SortableList
        data={data}
        keyExtractor={(item) => item}
        onReorder={onReorder}
        renderItem={(item, _index, gesture) => {
          callbacks.set(item, gesture.handlers as unknown as TPanCallbacks);

          return <Text>{item}</Text>;
        }}
      />
    );
    const view = await render(content(['first', 'second']));
    expect(view.getByTestId('sortable-item-first').props.layout).toBeDefined();

    for (const [key, y] of [
      ['first', 0],
      ['second', 92],
    ] as const) {
      await fireEvent(view.getByTestId(`sortable-item-${key}`), 'layout', {
        nativeEvent: { layout: { x: 0, y, width: 300, height: 80 } },
      });
    }

    await act(() => callbacks.get('first')!.onStart());
    await act(() => callbacks.get('first')!.onUpdate({ translationY: 120 }));
    await act(() => callbacks.get('first')!.onEnd({}, true));

    expect(onReorder).toHaveBeenCalledWith(0, 1);
    expect(view.getByTestId('sortable-item-first').props.layout).toBeUndefined();
    expect(view.getByTestId('sortable-item-second').props.layout).toBeUndefined();
    expect(view.getAllByText(/first|second/).map((node) => node.props.children)).toEqual([
      'second',
      'first',
    ]);

    await act(() => frames.forEach((callback) => callback(16)));
    expect(view.getByTestId('sortable-item-first').props.layout).toBeDefined();
    // Parent finishes saving after layout transitions have been re-enabled.
    await view.rerender(content(['second', 'first']));
    expect(view.getAllByText(/first|second/).map((node) => node.props.children)).toEqual([
      'second',
      'first',
    ]);
  });
});
