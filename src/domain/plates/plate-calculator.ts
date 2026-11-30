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

type TSearchNode = {
  index: number;
  remaining: number;
  counts: number[];
  count: number;
  minimumCount: number;
};

export function createDefaultPlateInventory(): TPlateInventory {
  return { 25: 2, 20: 2, 15: 2, 10: 2, 5: 2, 2.5: 2, 1.25: 2 };
}

/** Balanced loading requires equal weight, and may use different plates on each side. */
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
  const available = PLATE_WEIGHTS_KG.map((weight) => inventory[weight]);
  const maximumUnits = weights.reduce(
    (total, weight, index) => total + weight * available[index],
    0,
  );
  // The inventory bounds memory even when the requested weight is extremely large.
  const targetUnits = Math.min(
    Math.floor(maximumUnits / sides),
    Math.floor((targetWeightKg - baseWeightKg) / unitKg + 1e-8),
  );
  const tableUnits = targetUnits * sides;
  const minimumCounts: number[][] = Array.from({ length: weights.length + 1 }, () =>
    Array<number>(tableUnits + 1).fill(Infinity),
  );
  minimumCounts[weights.length][0] = 0;

  for (let index = weights.length - 1; index >= 0; index -= 1) {
    for (let remaining = 0; remaining <= tableUnits; remaining += 1) {
      const maximumCount = Math.min(available[index], Math.floor(remaining / weights[index]));

      for (let count = 0; count <= maximumCount; count += 1) {
        minimumCounts[index][remaining] = Math.min(
          minimumCounts[index][remaining],
          count + minimumCounts[index + 1][remaining - count * weights[index]],
        );
      }
    }
  }

  let reachableUnits = targetUnits;
  let combinations = findCombinations(reachableUnits, balanced, weights, available, minimumCounts);

  while (combinations.length === 0) {
    reachableUnits -= 1;
    combinations = findCombinations(reachableUnits, balanced, weights, available, minimumCounts);
  }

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
  minimumCounts: number[][],
): TPlateCombination[] {
  const frontier: TSearchNode[] = [];
  const combinations: TPlateCombination[] = [];
  const totalUnits = units * (balanced ? 2 : 1);
  const initialMinimum = minimumCounts[0][totalUnits];

  if (!Number.isFinite(initialMinimum)) {
    return [];
  }

  pushNode(frontier, {
    index: 0,
    remaining: totalUnits,
    counts: [],
    count: 0,
    minimumCount: initialMinimum,
  });

  // Search total plate sets first. A different left/right partition of the same set is
  // never a new combination. The exact suffix minimum keeps sets ordered by plate count.
  // One extra distinct set lets the UI report whether its five results are truncated.
  while (frontier.length > 0 && combinations.length <= MAX_PLATE_COMBINATIONS) {
    const node = popNode(frontier);

    if (node.index === weights.length) {
      const leftCounts = balanced
        ? findBalancedPartition(node.counts, units, weights)
        : node.counts;

      if (!leftCounts) {
        continue;
      }

      combinations.push({
        plates: toLoads(node.counts),
        left: toLoads(leftCounts),
        right: toLoads(node.counts.map((count, index) => count - leftCounts[index])),
        plateCount: node.count,
      });

      continue;
    }

    const maximumCount = Math.min(
      available[node.index],
      Math.floor(node.remaining / weights[node.index]),
    );

    for (let count = 0; count <= maximumCount; count += 1) {
      const remaining = node.remaining - count * weights[node.index];
      const completionCount = minimumCounts[node.index + 1][remaining];

      if (Number.isFinite(completionCount)) {
        pushNode(frontier, {
          index: node.index + 1,
          remaining,
          counts: [...node.counts, count],
          count: node.count + count,
          minimumCount: node.count + count + completionCount,
        });
      }
    }
  }

  return combinations;
}

function toLoads(counts: number[]): TPlateLoad[] {
  return PLATE_WEIGHTS_KG.flatMap((weightKg, index) =>
    counts[index] > 0 ? [{ weightKg, count: counts[index] }] : [],
  );
}

function findBalancedPartition(
  counts: number[],
  units: number,
  weights: number[],
): number[] | null {
  if (counts.every((count) => count % 2 === 0)) {
    return counts.map((count) => count / 2);
  }

  // Minimize unmatched plates by denomination, preferring the most symmetric loading
  // among all equal-weight partitions of this fixed total set.
  const minimumDifference: number[][] = Array.from({ length: counts.length + 1 }, () =>
    Array<number>(units + 1).fill(Infinity),
  );
  minimumDifference[counts.length][0] = 0;

  for (let index = counts.length - 1; index >= 0; index -= 1) {
    for (let remaining = 0; remaining <= units; remaining += 1) {
      const maximumCount = Math.min(counts[index], Math.floor(remaining / weights[index]));

      for (let leftCount = 0; leftCount <= maximumCount; leftCount += 1) {
        const difference = Math.abs(counts[index] - leftCount * 2);
        minimumDifference[index][remaining] = Math.min(
          minimumDifference[index][remaining],
          difference + minimumDifference[index + 1][remaining - leftCount * weights[index]],
        );
      }
    }
  }

  if (!Number.isFinite(minimumDifference[0][units])) {
    return null;
  }

  const left: number[] = [];
  let remaining = units;

  for (let index = 0; index < counts.length; index += 1) {
    const maximumCount = Math.min(counts[index], Math.floor(remaining / weights[index]));

    for (let leftCount = maximumCount; leftCount >= 0; leftCount -= 1) {
      const difference = Math.abs(counts[index] - leftCount * 2);

      if (
        minimumDifference[index][remaining] ===
        difference + minimumDifference[index + 1][remaining - leftCount * weights[index]]
      ) {
        left.push(leftCount);
        remaining -= leftCount * weights[index];

        break;
      }
    }
  }

  return left;
}

function compareNodes(left: TSearchNode, right: TSearchNode) {
  return left.minimumCount - right.minimumCount || right.index - left.index;
}

function pushNode(heap: TSearchNode[], node: TSearchNode) {
  heap.push(node);
  let index = heap.length - 1;

  while (index > 0) {
    const parent = Math.floor((index - 1) / 2);

    if (compareNodes(heap[parent], node) <= 0) {
      break;
    }

    heap[index] = heap[parent];
    index = parent;
  }

  heap[index] = node;
}

function popNode(heap: TSearchNode[]): TSearchNode {
  const first = heap[0];
  const last = heap.pop()!;

  if (heap.length === 0) {
    return first;
  }

  let index = 0;

  while (index * 2 + 1 < heap.length) {
    const left = index * 2 + 1;
    const right = left + 1;
    const child = right < heap.length && compareNodes(heap[right], heap[left]) < 0 ? right : left;

    if (compareNodes(last, heap[child]) <= 0) {
      break;
    }

    heap[index] = heap[child];
    index = child;
  }

  heap[index] = last;

  return first;
}
