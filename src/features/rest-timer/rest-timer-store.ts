import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';

export type TRestTimerState = {
  endsAt: number | null;
};

// Android's scheduled completion is the persisted source of truth after a cold start.
export const restTimerStore = createStore<TRestTimerState>(() => ({ endsAt: null }));

export function useRestTimerStore<T>(selector: (state: TRestTimerState) => T): T {
  return useStore(restTimerStore, selector);
}
