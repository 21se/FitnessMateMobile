export type TItemLayout = {
  y: number;
  height: number;
};

export function moveItem<T>(items: readonly T[], from: number, to: number): readonly T[] {
  if (from < 0 || to < 0 || from >= items.length || to >= items.length || from === to) {
    return items;
  }

  const next = [...items];
  const [item] = next.splice(from, 1);

  if (item === undefined) {
    return items;
  }

  next.splice(to, 0, item);

  return next;
}

export function targetIndexForDrag(
  from: number,
  translatedCenterY: number,
  layouts: readonly TItemLayout[],
): number {
  if (!layouts[from] || layouts.length === 0) {
    return from;
  }

  const source = layouts[from];
  const sourceCenter = source.y + source.height / 2;
  let target = from;

  if (translatedCenterY > sourceCenter) {
    const draggedBottom = translatedCenterY + source.height / 2;

    for (let index = from + 1; index < layouts.length; index += 1) {
      if (draggedBottom >= layouts[index].y + layouts[index].height / 2) {
        target = index;
      }
    }
  } else {
    const draggedTop = translatedCenterY - source.height / 2;

    for (let index = from - 1; index >= 0; index -= 1) {
      if (draggedTop <= layouts[index].y + layouts[index].height / 2) {
        target = index;
      }
    }
  }

  return Math.max(0, Math.min(layouts.length - 1, target));
}

/** Positions are resolved from the frozen layout, never from animated preview coordinates. */
export function offsetForReorder(
  index: number,
  from: number,
  to: number,
  layouts: readonly TItemLayout[],
): number {
  const source = layouts[from];
  const destination = layouts[to];

  if (!source || !destination || from === to) {
    return 0;
  }

  if (index === from) {
    return to < from
      ? destination.y - source.y
      : destination.y + destination.height - source.y - source.height;
  }

  if (from < to && index > from && index <= to) {
    return source.y - layouts[from + 1].y;
  }

  if (from > to && index >= to && index < from) {
    const gap = source.y - layouts[from - 1].y - layouts[from - 1].height;

    return source.height + gap;
  }

  return 0;
}
