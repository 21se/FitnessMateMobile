import {
  calculatePlateCombinations,
  createDefaultPlateInventory,
  MAX_PLATE_COMBINATIONS,
  PLATE_WEIGHTS_KG,
  type TPlateInventory,
} from './plate-calculator';

function inventory(overrides: Partial<TPlateInventory> = {}): TPlateInventory {
  return { 25: 0, 20: 0, 15: 0, 10: 0, 5: 0, 2.5: 0, 1.25: 0, ...overrides };
}

describe('calculatePlateCombinations', () => {
  it('returns several distinct combinations, ordered by the fewest plates', () => {
    const result = calculatePlateCombinations({
      targetWeightKg: 40,
      baseWeightKg: 20,
      inventory: inventory({ 10: 2, 5: 4, 2.5: 8 }),
      balanced: true,
    });

    expect(result.status).toBe('exact');

    if (result.status === 'invalid') {
      throw new Error('Expected a valid result');
    }

    expect(result.combinations.length).toBeGreaterThan(2);
    expect(result.combinations[0].plates).toEqual([{ weightKg: 10, count: 2 }]);
    const counts = result.combinations.map((combination) => combination.plateCount);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(
      new Set(result.combinations.map((combination) => JSON.stringify(combination.plates))).size,
    ).toBe(result.combinations.length);
  });

  it('returns one symmetric representative when the same total set has different side partitions', () => {
    const result = calculatePlateCombinations({
      targetWeightKg: 40,
      baseWeightKg: 0,
      inventory: inventory({ 10: 2, 5: 4 }),
      balanced: true,
    });

    // Both 2×10 vs 4×5 and (10 + 2×5) on each side use this exact same total set.
    expect(result).toEqual({
      status: 'exact',
      totalWeightKg: 40,
      differenceKg: 0,
      hasMore: false,
      combinations: [
        {
          plates: [
            { weightKg: 10, count: 2 },
            { weightKg: 5, count: 4 },
          ],
          left: [
            { weightKg: 10, count: 1 },
            { weightKg: 5, count: 2 },
          ],
          right: [
            { weightKg: 10, count: 1 },
            { weightKg: 5, count: 2 },
          ],
          plateCount: 6,
        },
      ],
    });
  });

  it('reports the closest lower balanced weight when the available plates cannot reach the target', () => {
    const result = calculatePlateCombinations({
      targetWeightKg: 50,
      baseWeightKg: 20,
      inventory: inventory({ 15: 1, 10: 3 }),
      balanced: true,
    });

    expect(result).toMatchObject({
      status: 'closest',
      totalWeightKg: 40,
      differenceKg: 10,
      combinations: [{ plates: [{ weightKg: 10, count: 2 }], plateCount: 2 }],
    });
  });

  it('balances equal weights assembled from different denominations on each side', () => {
    expect(
      calculatePlateCombinations({
        targetWeightKg: 30,
        baseWeightKg: 20,
        inventory: inventory({ 5: 1, 2.5: 2 }),
        balanced: true,
      }),
    ).toMatchObject({
      status: 'exact',
      combinations: [
        {
          left: [{ weightKg: 5, count: 1 }],
          right: [{ weightKg: 2.5, count: 2 }],
          plateCount: 3,
        },
      ],
    });
  });

  it('uses individual plates when balance is disabled', () => {
    expect(
      calculatePlateCombinations({
        targetWeightKg: 36.25,
        baseWeightKg: 20,
        inventory: inventory({ 15: 1, 1.25: 1 }),
        balanced: false,
      }),
    ).toMatchObject({
      status: 'exact',
      combinations: [
        {
          plates: [
            { weightKg: 15, count: 1 },
            { weightKg: 1.25, count: 1 },
          ],
          plateCount: 2,
        },
      ],
    });
  });

  it('handles fractional targets, an empty bar, and insufficient inventory', () => {
    expect(
      calculatePlateCombinations({
        targetWeightKg: 21,
        baseWeightKg: 20,
        inventory: inventory(),
        balanced: true,
      }),
    ).toMatchObject({ status: 'closest', totalWeightKg: 20, differenceKg: 1 });
    expect(
      calculatePlateCombinations({
        targetWeightKg: 20,
        baseWeightKg: 20,
        inventory: inventory(),
        balanced: true,
      }),
    ).toMatchObject({ status: 'exact', combinations: [{ plates: [], plateCount: 0 }] });
  });

  it('finds exact solutions that a greedy largest-plate choice would miss', () => {
    expect(
      calculatePlateCombinations({
        targetWeightKg: 30,
        baseWeightKg: 0,
        inventory: inventory({ 25: 1, 15: 2 }),
        balanced: false,
      }),
    ).toMatchObject({
      status: 'exact',
      combinations: [{ plates: [{ weightKg: 15, count: 2 }] }],
    });
  });

  it('limits large result sets and respects inventory and total weight in every variant', () => {
    const available = Object.fromEntries(
      PLATE_WEIGHTS_KG.map((weight) => [weight, 20]),
    ) as TPlateInventory;
    const result = calculatePlateCombinations({
      targetWeightKg: 100,
      baseWeightKg: 20,
      inventory: available,
      balanced: true,
    });

    expect(result.status).toBe('exact');

    if (result.status === 'invalid') {
      throw new Error('Expected a valid result');
    }

    expect(MAX_PLATE_COMBINATIONS).toBe(5);
    expect(result.combinations).toHaveLength(5);
    expect(result.hasMore).toBe(true);

    for (const combination of result.combinations) {
      expect(
        combination.plates.reduce((sum, plate) => sum + plate.weightKg * plate.count, 20),
      ).toBe(100);

      for (const plate of combination.plates) {
        expect(plate.count).toBeLessThanOrEqual(available[plate.weightKg]);
      }

      const sideWeight = (side: typeof combination.left) =>
        side.reduce((sum, plate) => sum + plate.weightKg * plate.count, 0);
      expect(sideWeight(combination.left)).toBe(sideWeight(combination.right));
    }
  });

  it('matches exhaustive distinct total sets and their most symmetric balanced partitions', () => {
    const available = inventory({ 10: 2, 5: 4, 2.5: 4, 1.25: 4 });
    const reachable = new Map<number, Map<string, { count: number; difference: number }>>();
    const enumerate = (
      index: number,
      left: number,
      right: number,
      count: number,
      totalCounts: number[],
      difference: number,
    ) => {
      if (index === PLATE_WEIGHTS_KG.length) {
        if (left === right) {
          const sets = reachable.get(left * 2) ?? new Map();
          const key = totalCounts.join(',');
          const previousDifference = sets.get(key)?.difference ?? Infinity;
          sets.set(key, { count, difference: Math.min(difference, previousDifference) });
          reachable.set(left * 2, sets);
        }

        return;
      }

      const weight = PLATE_WEIGHTS_KG[index];

      for (let leftCount = 0; leftCount <= available[weight]; leftCount += 1) {
        for (let rightCount = 0; rightCount <= available[weight] - leftCount; rightCount += 1) {
          enumerate(
            index + 1,
            left + leftCount * weight,
            right + rightCount * weight,
            count + leftCount + rightCount,
            [...totalCounts, leftCount + rightCount],
            difference + Math.abs(leftCount - rightCount),
          );
        }
      }
    };
    enumerate(0, 0, 0, 0, [], 0);

    for (let target = 0; target <= 60; target += 1.25) {
      const result = calculatePlateCombinations({
        targetWeightKg: target,
        baseWeightKg: 0,
        inventory: available,
        balanced: true,
      });

      if (result.status === 'invalid') {
        throw new Error('Expected a valid result');
      }

      const bestWeight = Math.max(
        ...Array.from(reachable.keys()).filter((weight) => weight <= target),
      );
      expect(result.totalWeightKg).toBe(bestWeight);
      const distinctSets = reachable.get(bestWeight)!;
      expect(result.hasMore).toBe(distinctSets.size > 5);
      expect(result.combinations).toHaveLength(Math.min(5, distinctSets.size));
      const counts = result.combinations.map((combination) => combination.plateCount);
      const bestCounts = Array.from(distinctSets.values())
        .map((set) => set.count)
        .sort((a, b) => a - b)
        .slice(0, 5);
      expect(counts).toEqual(bestCounts);
      const keys = result.combinations.map((combination) =>
        PLATE_WEIGHTS_KG.map(
          (weight) => combination.plates.find((plate) => plate.weightKg === weight)?.count ?? 0,
        ).join(','),
      );
      expect(new Set(keys).size).toBe(keys.length);

      for (const [index, combination] of result.combinations.entries()) {
        const difference = PLATE_WEIGHTS_KG.reduce(
          (total, weight) =>
            total +
            Math.abs(
              (combination.left.find((plate) => plate.weightKg === weight)?.count ?? 0) -
                (combination.right.find((plate) => plate.weightKg === weight)?.count ?? 0),
            ),
          0,
        );
        expect(difference).toBe(distinctSets.get(keys[index])?.difference);
      }
    }
  });

  it.each([
    { targetWeightKg: NaN, baseWeightKg: 0, inventory: inventory(), reason: 'weight' },
    { targetWeightKg: -1, baseWeightKg: 0, inventory: inventory(), reason: 'weight' },
    { targetWeightKg: 10, baseWeightKg: 20, inventory: inventory(), reason: 'baseExceedsTarget' },
    { targetWeightKg: 10, baseWeightKg: 0, inventory: inventory({ 5: 1.5 }), reason: 'inventory' },
    { targetWeightKg: 10, baseWeightKg: 0, inventory: inventory({ 5: 101 }), reason: 'inventory' },
  ])('rejects invalid input ($reason)', ({ reason, ...input }) => {
    expect(calculatePlateCombinations({ ...input, balanced: true })).toEqual({
      status: 'invalid',
      reason,
    });
  });

  it('provides a pair of every supported denomination by default', () => {
    expect(PLATE_WEIGHTS_KG.every((weight) => createDefaultPlateInventory()[weight] === 2)).toBe(
      true,
    );
  });
});
