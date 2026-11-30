export const PLATE_WEIGHTS_KG = [25, 20, 15, 10, 5, 2.5, 1.25] as const;
export const MAX_AVAILABLE_PLATES = 100;
export const MAX_PLATE_COMBINATIONS = 5;

export type TPlateWeightKg = (typeof PLATE_WEIGHTS_KG)[number];

export type TPlateInventory = Record<TPlateWeightKg, number>;

export type TPlateLoad = {
  weightKg: TPlateWeightKg;
  count: number;
};

export type TPlateCombination = {
  plates: TPlateLoad[];
  left: TPlateLoad[];
  right: TPlateLoad[];
  plateCount: number;
};

export type TPlateCalculation =
  | { status: 'invalid'; reason: 'weight' | 'inventory' | 'baseExceedsTarget' }
  | {
      status: 'exact' | 'closest';
      totalWeightKg: number;
      differenceKg: number;
      combinations: TPlateCombination[];
      hasMore: boolean;
    };

export function createDefaultPlateInventory(): TPlateInventory {
  return { 25: 2, 20: 2, 15: 2, 10: 2, 5: 2, 2.5: 2, 1.25: 2 };
}

/** Balanced loading uses identical plate denominations and counts on both sides. */
export function calculatePlateCombinations({
  targetWeightKg,
  baseWeightKg,
  inventory,
  balanced,
}: {
  targetWeightKg: number;
  baseWeightKg: number;
  inventory: TPlateInventory;
  balanced: boolean;
}): TPlateCalculation {
  if (
    !Number.isFinite(targetWeightKg) ||
    !Number.isFinite(baseWeightKg) ||
    targetWeightKg < 0 ||
    baseWeightKg < 0
  ) {
    return { status: 'invalid', reason: 'weight' };
  }

  if (
    PLATE_WEIGHTS_KG.some(
      (weight) =>
        !Number.isInteger(inventory[weight]) ||
        inventory[weight] < 0 ||
        inventory[weight] > MAX_AVAILABLE_PLATES,
    )
  ) {
    return { status: 'invalid', reason: 'inventory' };
  }

  if (baseWeightKg > targetWeightKg) {
    return { status: 'invalid', reason: 'baseExceedsTarget' };
  }

  const sides = balanced ? 2 : 1;
  const unitKg = 1.25 * sides;
  const weights = PLATE_WEIGHTS_KG.map((weight) => weight / 1.25);
  // Only complete pairs can be loaded in balanced mode; odd leftovers stay unused.
  const available = PLATE_WEIGHTS_KG.map((weight) => Math.floor(inventory[weight] / sides));
  const maximumUnits = weights.reduce(
    (total, weight, index) => total + weight * available[index],
    0,
  );
  // The inventory bounds memory even when the requested weight is extremely large.
  const targetUnits = Math.min(
    maximumUnits,
    Math.floor((targetWeightKg - baseWeightKg) / unitKg + 1e-8),
  );
  const reachable: boolean[][] = Array.from({ length: weights.length + 1 }, () =>
    Array<boolean>(targetUnits + 1).fill(false),
  );
  reachable[weights.length][0] = true;

  for (let index = weights.length - 1; index >= 0; index -= 1) {
    const remainingStock = Array<number>(targetUnits + 1).fill(-1);

    for (let remaining = 0; remaining <= targetUnits; remaining += 1) {
      if (reachable[index + 1][remaining]) {
        remainingStock[remaining] = available[index];
      } else if (remaining >= weights[index] && remainingStock[remaining - weights[index]] > 0) {
        remainingStock[remaining] = remainingStock[remaining - weights[index]] - 1;
      }

      // Reusing a reachable smaller sum consumes one plate of this denomination.
      // This bounded suffix table takes O(denominations * target units), not O(stock).
      reachable[index][remaining] = remainingStock[remaining] >= 0;
    }
  }

  let reachableUnits = targetUnits;

  while (!reachable[0][reachableUnits]) {
    reachableUnits -= 1;
  }

  const combinations = findCombinations(reachableUnits, balanced, weights, available, reachable);
  const totalWeightKg = baseWeightKg + reachableUnits * unitKg;
  const differenceKg = Math.max(0, targetWeightKg - totalWeightKg);

  return {
    status: differenceKg < 1e-6 ? 'exact' : 'closest',
    totalWeightKg,
    differenceKg,
    combinations: combinations.slice(0, MAX_PLATE_COMBINATIONS),
    hasMore: combinations.length > MAX_PLATE_COMBINATIONS,
  };
}

function findCombinations(
  units: number,
  balanced: boolean,
  weights: number[],
  available: number[],
  reachable: boolean[][],
): TPlateCombination[] {
  const combinations: TPlateCombination[] = [];
  const sides = balanced ? 2 : 1;
  const counts: number[] = [];
  const visit = (index: number, remaining: number, plateCount: number) => {
    if (index === weights.length) {
      combinations.push({
        plates: toLoads(counts.map((count) => count * sides)),
        left: toLoads(counts),
        right: balanced ? toLoads(counts) : [],
        plateCount: plateCount * sides,
      });

      return;
    }

    const maximumCount = Math.min(available[index], Math.floor(remaining / weights[index]));

    // Descending counts at descending weights enumerate the exact lexicographic
    // maximum (n25, n20, n15, n10, n5, n2.5, n1.25). A large plate is used only
    // when the suffix can still complete the selected target weight exactly.
    for (let count = maximumCount; count >= 0; count -= 1) {
      const suffixUnits = remaining - count * weights[index];

      if (!reachable[index + 1][suffixUnits]) {
        continue;
      }

      counts.push(count);
      visit(index + 1, suffixUnits, plateCount + count);
      counts.pop();

      // A sixth distinct set is enough to report truncation accurately.
      if (combinations.length > MAX_PLATE_COMBINATIONS) {
        return;
      }
    }
  };
  visit(0, units, 0);

  return combinations;
}

function toLoads(counts: number[]): TPlateLoad[] {
  return PLATE_WEIGHTS_KG.flatMap((weightKg, index) =>
    counts[index] > 0 ? [{ weightKg, count: counts[index] }] : [],
  );
}
