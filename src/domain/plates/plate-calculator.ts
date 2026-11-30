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
  const minimumCounts: number[][] = Array.from({ length: weights.length + 1 }, () =>
    Array<number>(targetUnits + 1).fill(Infinity),
  );
  minimumCounts[weights.length][0] = 0;

  for (let index = weights.length - 1; index >= 0; index -= 1) {
    for (let remaining = 0; remaining <= targetUnits; remaining += 1) {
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
    combinations: selectDiverseCombinations(combinations),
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
  const sides = balanced ? 2 : 1;
  const initialMinimum = minimumCounts[0][units];

  if (!Number.isFinite(initialMinimum)) {
    return [];
  }

  pushNode(frontier, {
    index: 0,
    remaining: units,
    counts: [],
    count: 0,
    minimumCount: initialMinimum,
  });

  // Each node describes one side in balanced mode, or the whole load otherwise.
  // The exact suffix minimum keeps sets ordered by their total plate count.
  // Examine the entire fifth-result count tier so heap traversal cannot decide which
  // equally compact sets are shown. One extra feasible set establishes truncation.
  while (
    frontier.length > 0 &&
    (combinations.length <= MAX_PLATE_COMBINATIONS ||
      frontier[0].minimumCount * sides <= combinations[MAX_PLATE_COMBINATIONS - 1].plateCount)
  ) {
    const node = popNode(frontier);

    if (node.index === weights.length) {
      combinations.push({
        plates: toLoads(node.counts.map((count) => count * sides)),
        left: toLoads(node.counts),
        right: balanced ? toLoads(node.counts) : [],
        plateCount: node.count * sides,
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

function selectDiverseCombinations(combinations: TPlateCombination[]): TPlateCombination[] {
  const candidates = combinations.map((combination) => ({
    combination,
    denominationCount: combination.plates.length,
    counts: PLATE_WEIGHTS_KG.map(
      (weight) => combination.plates.find((plate) => plate.weightKg === weight)?.count ?? 0,
    ),
  }));
  candidates.sort((left, right) => {
    const priorityDifference =
      left.combination.plateCount - right.combination.plateCount ||
      left.denominationCount - right.denominationCount;

    if (priorityDifference !== 0) {
      return priorityDifference;
    }

    for (let index = 0; index < PLATE_WEIGHTS_KG.length; index += 1) {
      if (left.counts[index] !== right.counts[index]) {
        return right.counts[index] - left.counts[index];
      }
    }

    return 0;
  });
  const selected: typeof candidates = [];

  while (selected.length < MAX_PLATE_COMBINATIONS && candidates.length > 0) {
    const priority = candidates[0];
    let bestIndex = 0;
    let bestNearestDistance = -1;
    let bestTotalDistance = -1;

    for (let index = 0; index < candidates.length; index += 1) {
      const candidate = candidates[index];

      // Fewer plates come first, then fewer denominations.
      // Variety only decides between sets that are equally practical to load.
      if (
        candidate.combination.plateCount !== priority.combination.plateCount ||
        candidate.denominationCount !== priority.denominationCount
      ) {
        break;
      }

      // Replacing more individual plates makes a materially different loading. The
      // closest shown option is decisive; overall distance breaks remaining ties.
      const distances = selected.map(({ counts }) =>
        counts.reduce(
          (total, count, weightIndex) => total + Math.abs(count - candidate.counts[weightIndex]),
          0,
        ),
      );
      const nearestDistance = distances.length > 0 ? Math.min(...distances) : 0;
      const totalDistance = distances.reduce((total, distance) => total + distance, 0);

      if (
        nearestDistance > bestNearestDistance ||
        (nearestDistance === bestNearestDistance && totalDistance > bestTotalDistance)
      ) {
        bestIndex = index;
        bestNearestDistance = nearestDistance;
        bestTotalDistance = totalDistance;
      }
    }

    selected.push(candidates.splice(bestIndex, 1)[0]);
  }

  return selected.map(({ combination }) => combination);
}

function toLoads(counts: number[]): TPlateLoad[] {
  return PLATE_WEIGHTS_KG.flatMap((weightKg, index) =>
    counts[index] > 0 ? [{ weightKg, count: counts[index] }] : [],
  );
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
