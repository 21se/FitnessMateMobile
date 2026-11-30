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

  it('shows the most different equally compact loading before small variations', () => {
    const result = calculatePlateCombinations({
      targetWeightKg: 100,
      baseWeightKg: 0,
      inventory: inventory({ 25: 4, 20: 5, 15: 6, 10: 10, 5: 20 }),
      balanced: false,
    });

    if (result.status === 'invalid') {
      throw new Error('Expected a valid result');
    }

    // Keep the four-plate optimum first. Among five-plate alternatives, replacing
    // every 25 kg plate is more useful than showing another mostly identical set.
    expect(result.combinations[0].plates).toEqual([{ weightKg: 25, count: 4 }]);
    expect(result.combinations[1].plates).toEqual([{ weightKg: 20, count: 5 }]);
    expect(result.combinations.map(({ plateCount }) => plateCount)).toEqual([4, 5, 5, 5, 5]);
    expect(result.hasMore).toBe(true);
    expect(
      calculatePlateCombinations({
        targetWeightKg: 100,
        baseWeightKg: 0,
        inventory: inventory({ 25: 4, 20: 5, 15: 6, 10: 10, 5: 20 }),
        balanced: false,
      }),
    ).toEqual(result);
  });

  it('prefers matching denominations after minimizing the number of plates', () => {
    const result = calculatePlateCombinations({
      targetWeightKg: 60,
      baseWeightKg: 0,
      inventory: inventory({ 25: 2, 20: 3, 15: 4, 10: 6 }),
      balanced: false,
    });

    if (result.status === 'invalid') {
      throw new Error('Expected a valid result');
    }

    expect(result.combinations.slice(0, 4).map(({ plates }) => plates)).toEqual([
      [{ weightKg: 20, count: 3 }],
      [
        { weightKg: 25, count: 2 },
        { weightKg: 10, count: 1 },
      ],
      [
        { weightKg: 25, count: 1 },
        { weightKg: 20, count: 1 },
        { weightKg: 15, count: 1 },
      ],
      [{ weightKg: 15, count: 4 }],
    ]);
    // A mixed three-plate set still precedes a uniform four-plate set.
    expect(result.combinations.map(({ plateCount }) => plateCount)).toEqual([3, 3, 3, 4, 4]);
  });

  it('requires identical plates on each side even when asymmetric sets have equal mass', () => {
    const result = calculatePlateCombinations({
      targetWeightKg: 30,
      baseWeightKg: 0,
      inventory: inventory({ 15: 1, 10: 2, 5: 3 }),
      balanced: true,
    });

    if (result.status === 'invalid') {
      throw new Error('Expected a valid result');
    }

    expect(result.combinations.map(({ plates }) => plates)).toEqual([
      [
        { weightKg: 10, count: 2 },
        { weightKg: 5, count: 2 },
      ],
    ]);
    expect(result.combinations[0].left).toEqual(result.combinations[0].right);
    expect(result.combinations[0].plateCount).toBe(4);
  });

  it('loads 120 kg with a 20 kg bar using two 25 kg plates per side and no odd-count options', () => {
    const result = calculatePlateCombinations({
      targetWeightKg: 120,
      baseWeightKg: 20,
      inventory: inventory({ 25: 4, 20: 6, 15: 6, 10: 10, 5: 20 }),
      balanced: true,
    });

    if (result.status === 'invalid') {
      throw new Error('Expected a valid result');
    }

    expect(result.status).toBe('exact');
    expect(result.combinations).toHaveLength(5);
    expect(result.combinations[0]).toEqual({
      plates: [{ weightKg: 25, count: 4 }],
      left: [{ weightKg: 25, count: 2 }],
      right: [{ weightKg: 25, count: 2 }],
      plateCount: 4,
    });

    for (const combination of result.combinations) {
      expect(combination.left).toEqual(combination.right);
      expect(combination.plateCount % 2).toBe(0);
    }
  });

  it('returns one matching-side set without mirrored or alternative side partitions', () => {
    const result = calculatePlateCombinations({
      targetWeightKg: 40,
      baseWeightKg: 0,
      inventory: inventory({ 10: 2, 5: 4 }),
      balanced: true,
    });

    // Alternative equal-mass partitions are excluded; only identical sides remain.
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

  it('leaves unpaired plates unused and reports the nearest lower matching-side weight', () => {
    expect(
      calculatePlateCombinations({
        targetWeightKg: 30,
        baseWeightKg: 20,
        inventory: inventory({ 5: 1, 2.5: 2 }),
        balanced: true,
      }),
    ).toMatchObject({
      status: 'closest',
      totalWeightKg: 25,
      differenceKg: 5,
      combinations: [
        {
          plates: [{ weightKg: 2.5, count: 2 }],
          left: [{ weightKg: 2.5, count: 1 }],
          right: [{ weightKg: 2.5, count: 1 }],
          plateCount: 2,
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

  it('matches exhaustive paired sets, minimum plate counts, matching denominations and diversity', () => {
    const available = inventory({ 10: 3, 5: 5, 2.5: 5, 1.25: 3 });
    const reachable = new Map<number, Map<string, number>>();
    const enumerate = (index: number, weight: number, count: number, totalCounts: number[]) => {
      if (index === PLATE_WEIGHTS_KG.length) {
        const sets = reachable.get(weight) ?? new Map();
        sets.set(totalCounts.join(','), count);
        reachable.set(weight, sets);

        return;
      }

      const denomination = PLATE_WEIGHTS_KG[index];

      for (let pairs = 0; pairs * 2 <= available[denomination]; pairs += 1) {
        enumerate(index + 1, weight + pairs * 2 * denomination, count + pairs * 2, [
          ...totalCounts,
          pairs * 2,
        ]);
      }
    };
    enumerate(0, 0, 0, []);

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
        expect(distinctSets.has(keys[index])).toBe(true);
        expect(combination.left).toEqual(combination.right);
        expect(combination.plateCount % 2).toBe(0);
        const previousKeys = keys.slice(0, index);
        const denominationCount = (key: string) =>
          key.split(',').filter((count) => Number(count) > 0).length;
        const equallyCompactSets = Array.from(distinctSets).filter(
          ([key, count]) => count === combination.plateCount && !previousKeys.includes(key),
        );
        const fewestDenominations = Math.min(
          ...equallyCompactSets.map(([key]) => denominationCount(key)),
        );
        expect(combination.plates.length).toBe(fewestDenominations);
        const homogeneousSets = equallyCompactSets.filter(
          ([key]) => denominationCount(key) === fewestDenominations,
        );

        if (index > 0) {
          const replacementDistance = (left: string, right: string) => {
            const rightCounts = right.split(',').map(Number);

            return left
              .split(',')
              .map(Number)
              .reduce(
                (total, count, weightIndex) => total + Math.abs(count - rightCounts[weightIndex]),
                0,
              );
          };
          const nearestShownDistance = (key: string) =>
            Math.min(...previousKeys.map((previous) => replacementDistance(key, previous)));
          // Compare against the entire count/denomination tier, not only the first
          // few sets discovered by the best-first search.
          expect(nearestShownDistance(keys[index])).toBe(
            Math.max(...homogeneousSets.map(([key]) => nearestShownDistance(key))),
          );
        }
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
