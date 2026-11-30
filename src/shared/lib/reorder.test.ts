import { moveItem, offsetForReorder, targetIndexForDrag } from './reorder';

describe('reorder helpers', () => {
  it('moves an item to an arbitrary destination', () => {
    expect(moveItem(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a']);
  });

  it('keeps the original reference for an invalid destination', () => {
    const values = ['a', 'b'];

    expect(moveItem(values, 0, 3)).toBe(values);
  });

  it('uses measured card centers to resolve a variable-height drag', () => {
    const layouts = [
      { y: 0, height: 80 },
      { y: 92, height: 140 },
      { y: 244, height: 90 },
    ];

    expect(targetIndexForDrag(0, 220, layouts)).toBe(1);
    expect(targetIndexForDrag(0, 300, layouts)).toBe(2);
  });

  it('clamps a drag before the first and after the last card', () => {
    const layouts = [
      { y: 0, height: 60 },
      { y: 72, height: 60 },
    ];

    expect(targetIndexForDrag(1, -100, layouts)).toBe(0);
    expect(targetIndexForDrag(0, 500, layouts)).toBe(1);
  });

  it('keeps the same slot for small upward motion and crosses the neighbor only at its midpoint', () => {
    const layouts = [
      { y: 0, height: 80 },
      { y: 92, height: 400 },
      { y: 504, height: 90 },
    ];

    expect(targetIndexForDrag(1, 291, layouts)).toBe(1);
    expect(targetIndexForDrag(1, 241, layouts)).toBe(1);
    expect(targetIndexForDrag(1, 239, layouts)).toBe(0);
    // Repeating an update over the same frozen geometry never toggles the target back.
    expect(targetIndexForDrag(1, 239, layouts)).toBe(0);
  });

  it('uses the moved card height and actual gap for stable neighbor previews and drop positions', () => {
    const layouts = [
      { y: 0, height: 80 },
      { y: 92, height: 140 },
      { y: 244, height: 90 },
    ];

    expect(layouts.map((_, index) => offsetForReorder(index, 0, 2, layouts))).toEqual([
      254, -92, -92,
    ]);
    expect(layouts.map((_, index) => offsetForReorder(index, 2, 0, layouts))).toEqual([
      102, 102, -244,
    ]);
    // Preview rows meet with the same 12px gap even for different card heights.
    expect(layouts[1].y - 92).toBe(0);
    expect(layouts[2].y - 92 - (layouts[1].y - 92 + layouts[1].height)).toBe(12);
    expect(layouts[0].y + 254 - (layouts[2].y - 92 + layouts[2].height)).toBe(12);
  });
});
