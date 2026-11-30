import { requireOptionalNativeModule } from 'expo-modules-core';

export type TNativeRestTimer = {
  start: (
    endsAt: number,
    copy: { title: string; until: string; complete: string; stop: string },
  ) => Promise<number>;
  stop: () => Promise<void>;
  getEndsAt: () => Promise<number | null>;
  getPresentationState?: () => Promise<{ supported: boolean; enabled: boolean }>;
  openLiveUpdatesSettings?: () => Promise<void>;
  addListener: (
    eventName: 'onDeadlineChanged',
    listener: (event: { endsAt: number | null }) => void,
  ) => { remove: () => void };
};

export function getNativeRestTimer(): TNativeRestTimer | null {
  return requireOptionalNativeModule<TNativeRestTimer>('FitnessMateRestTimer');
}
