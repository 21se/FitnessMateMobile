import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { router } from 'expo-router';
import { workoutRepository } from '@/database/repositories/workout-repository';
import type { TWorkout } from '@/domain/workouts/types';
import { restTimerService } from '@/features/rest-timer/rest-timer-service';
import { restTimerStore } from '@/features/rest-timer/rest-timer-store';
import { setAppLanguage } from '@/shared/i18n';
import { ActiveWorkoutScreen } from './active-workout-screen';
import { useActiveWorkout } from './use-active-workout';

const mockPreferences = {
  weightUnit: 'kg' as const,
  restTimerEnabled: true,
  restTimerDurationSeconds: 180,
};

jest.mock('expo-router', () => ({ router: { replace: jest.fn(), push: jest.fn() } }));
jest.mock('expo-crypto', () => ({ randomUUID: jest.fn(() => 'new-id') }));
jest.mock('expo-symbols', () => ({ SymbolView: () => null }));
jest.mock('./use-active-workout', () => ({ useActiveWorkout: jest.fn() }));
jest.mock('@/database/repositories/workout-repository', () => ({
  workoutRepository: { save: jest.fn(), complete: jest.fn(), delete: jest.fn() },
}));
jest.mock('./exercise-weight-history', () => ({ ExerciseWeightHistory: () => null }));
jest.mock('@/features/settings/preferences-store', () => ({
  usePreferencesStore: (selector: (state: typeof mockPreferences) => unknown) =>
    selector(mockPreferences),
}));
jest.mock('@/features/rest-timer/rest-timer-service', () => ({
  restTimerService: {
    start: jest.fn().mockResolvedValue(undefined),
    stop: jest.fn().mockResolvedValue(undefined),
    restore: jest.fn().mockResolvedValue(undefined),
    presentationStatus: jest.fn().mockResolvedValue({ supported: false, enabled: false }),
  },
}));
jest.mock('../programs/editor/exercise-picker', () => ({
  ExercisePicker: () => null,
}));

const workout = (isCompleted: boolean): TWorkout => ({
  id: 'workout-1',
  sourceProgramId: null,
  name: 'Workout',
  status: 'draft',
  startedAt: '2026-10-01T10:00:00.000Z',
  completedAt: null,
  updatedAt: '2026-10-01T10:00:00.000Z',
  exercises: [
    {
      id: 'exercise-1',
      sourceExerciseId: null,
      exerciseName: 'Squat',
      muscleGroup: 'legs',
      sets: [
        {
          id: 'set-1',
          weightKg: 100,
          repetitions: 5,
          isCompleted,
        },
      ],
    },
  ],
});

describe('ActiveWorkoutScreen rest timer', () => {
  beforeAll(async () => setAppLanguage('en'));

  beforeEach(() => {
    mockPreferences.restTimerEnabled = true;
    mockPreferences.restTimerDurationSeconds = 180;
    jest.mocked(restTimerService.start).mockResolvedValue();
  });

  it('starts the configured timer when an incomplete set is completed', async () => {
    const setWorkout = jest.fn();
    jest.mocked(useActiveWorkout).mockReturnValue({
      workout: workout(false),
      setWorkout,
      exercises: [],
      loading: false,
      error: null,
      addExercise: jest.fn(),
      waitForPendingSaves: jest.fn().mockResolvedValue(undefined),
    });
    const view = await render(<ActiveWorkoutScreen />);

    await fireEvent.press(view.getByRole('checkbox'));

    expect(setWorkout).toHaveBeenCalledTimes(1);
    expect(restTimerService.start).toHaveBeenCalledWith(180);
  });

  it('does not start the timer when a completed set is unchecked', async () => {
    jest.mocked(useActiveWorkout).mockReturnValue({
      workout: workout(true),
      setWorkout: jest.fn(),
      exercises: [],
      loading: false,
      error: null,
      addExercise: jest.fn(),
      waitForPendingSaves: jest.fn().mockResolvedValue(undefined),
    });
    const view = await render(<ActiveWorkoutScreen />);

    await fireEvent.press(view.getByRole('checkbox'));

    expect(restTimerService.start).not.toHaveBeenCalled();
  });

  it('uses the latest rest duration for the next completed set after settings change', async () => {
    jest.mocked(useActiveWorkout).mockReturnValue({
      workout: workout(false),
      setWorkout: jest.fn(),
      exercises: [],
      loading: false,
      error: null,
      addExercise: jest.fn(),
      waitForPendingSaves: jest.fn().mockResolvedValue(undefined),
    });
    const view = await render(<ActiveWorkoutScreen />);
    await fireEvent.press(view.getByRole('checkbox'));
    expect(restTimerService.start).toHaveBeenLastCalledWith(180);

    mockPreferences.restTimerDurationSeconds = 240;
    await view.rerender(<ActiveWorkoutScreen />);
    await fireEvent.press(view.getByRole('checkbox'));
    expect(restTimerService.start).toHaveBeenLastCalledWith(240);
  });

  it('does not start the timer when the preference is disabled', async () => {
    mockPreferences.restTimerEnabled = false;
    jest.mocked(useActiveWorkout).mockReturnValue({
      workout: workout(false),
      setWorkout: jest.fn(),
      exercises: [],
      loading: false,
      error: null,
      addExercise: jest.fn(),
      waitForPendingSaves: jest.fn().mockResolvedValue(undefined),
    });
    const view = await render(<ActiveWorkoutScreen />);

    await fireEvent.press(view.getByRole('checkbox'));

    expect(restTimerService.start).not.toHaveBeenCalled();
  });

  it('shows the active countdown and hides it when the rest timer preference is disabled', async () => {
    restTimerStore.setState({ endsAt: Date.now() + 120000 });
    jest.mocked(useActiveWorkout).mockReturnValue({
      workout: workout(false),
      setWorkout: jest.fn(),
      exercises: [],
      loading: false,
      error: null,
      addExercise: jest.fn(),
      waitForPendingSaves: jest.fn().mockResolvedValue(undefined),
    });
    const view = await render(<ActiveWorkoutScreen />);

    expect(view.getByTestId('rest-timer-panel')).toBeTruthy();
    expect(view.getByTestId('rest-timer-countdown')).toHaveTextContent('02:00');
    mockPreferences.restTimerEnabled = false;
    await view.rerender(<ActiveWorkoutScreen />);
    expect(view.queryByTestId('rest-timer-panel')).toBeNull();
    restTimerStore.setState({ endsAt: null });
  });
});

describe('ActiveWorkoutScreen exercise order', () => {
  beforeAll(async () => setAppLanguage('en'));

  const orderedWorkout = (): TWorkout => {
    const value = workout(true);

    return {
      ...value,
      exercises: [
        value.exercises[0]!,
        {
          ...value.exercises[0]!,
          id: 'exercise-2',
          exerciseName: 'Bench press',
          sets: [{ id: 'set-2', weightKg: 80, repetitions: 8, isCompleted: false }],
        },
        {
          ...value.exercises[0]!,
          id: 'exercise-3',
          exerciseName: 'Row',
          sets: [{ id: 'set-3', weightKg: 60, repetitions: 12, isCompleted: true }],
        },
      ],
    };
  };

  const mockState = (active: TWorkout) => {
    const value = {
      workout: active,
      setWorkout: jest.fn(),
      exercises: [],
      loading: false,
      error: null,
      addExercise: jest.fn(),
      waitForPendingSaves: jest.fn().mockResolvedValue(undefined),
    };
    jest.mocked(useActiveWorkout).mockReturnValue(value);

    return value;
  };

  it('moves an exercise down and up without changing its sets or starting a timer', async () => {
    const initial = orderedWorkout();
    const state = mockState(initial);
    const view = await render(<ActiveWorkoutScreen />);

    expect(view.getByRole('button', { name: 'Move up: Squat' })).toBeDisabled();
    expect(view.getByRole('button', { name: 'Move down: Row' })).toBeDisabled();
    await fireEvent.press(view.getByRole('button', { name: 'Move down: Squat' }));

    const moved = state.setWorkout.mock.calls[0]![0] as TWorkout;
    expect(moved.exercises).toEqual([
      initial.exercises[1],
      initial.exercises[0],
      initial.exercises[2],
    ]);
    expect(moved.exercises[1]).toBe(initial.exercises[0]);
    expect(restTimerService.start).not.toHaveBeenCalled();

    jest.mocked(useActiveWorkout).mockReturnValue({ ...state, workout: moved });
    await view.rerender(<ActiveWorkoutScreen />);
    await fireEvent.press(view.getByRole('button', { name: 'Move up: Squat' }));

    expect(state.setWorkout.mock.calls[1]![0]).toEqual(initial);
  });

  it('keeps set edits attached to the moved exercise', async () => {
    const initial = orderedWorkout();
    const state = mockState(initial);
    const view = await render(<ActiveWorkoutScreen />);
    await fireEvent.press(view.getByRole('button', { name: 'Move up: Row' }));
    const moved = state.setWorkout.mock.calls[0]![0] as TWorkout;
    jest.mocked(useActiveWorkout).mockReturnValue({ ...state, workout: moved });
    await view.rerender(<ActiveWorkoutScreen />);

    await fireEvent.changeText(view.getAllByDisplayValue('60')[0]!, '62.5');

    const edited = state.setWorkout.mock.calls[1]![0] as TWorkout;
    expect(edited.exercises.map((exercise) => exercise.id)).toEqual([
      'exercise-1',
      'exercise-3',
      'exercise-2',
    ]);
    expect(edited.exercises[1]!.sets[0]).toEqual({
      id: 'set-3',
      weightKg: 62.5,
      repetitions: 12,
      isCompleted: true,
    });
    expect(edited.exercises[2]).toEqual(initial.exercises[1]);
  });

  it('confirms the red remove icon before deleting an exercise with its sets', async () => {
    const initial = orderedWorkout();
    const state = mockState(initial);
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await render(<ActiveWorkoutScreen />);

    expect(view.queryByText('Delete')).toBeNull();
    const remove = view.getByRole('button', { name: 'Remove exercise: Bench press' });
    expect(remove).toHaveStyle({ width: 44, height: 44 });
    await fireEvent.press(remove);
    expect(state.setWorkout).not.toHaveBeenCalled();
    expect(alert).toHaveBeenCalledWith('Remove exercise?', expect.any(String), expect.any(Array));
    expect(alert.mock.calls[0]![2]![0]!.style).toBe('cancel');
    await act(() => alert.mock.calls[0]![2]![1]!.onPress!());

    expect(state.setWorkout).toHaveBeenCalledWith({
      ...initial,
      exercises: [initial.exercises[0], initial.exercises[2]],
    });
    alert.mockRestore();
  });

  it('waits for draft saves before saving the final order and completing the workout', async () => {
    const active = orderedWorkout();
    active.exercises.reverse();
    const state = mockState(active);
    let resolvePending!: () => void;
    state.waitForPendingSaves.mockReturnValue(
      new Promise<void>((resolve) => {
        resolvePending = resolve;
      }),
    );
    jest.mocked(workoutRepository.save).mockResolvedValue();
    jest.mocked(workoutRepository.complete).mockResolvedValue();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await render(<ActiveWorkoutScreen />);

    await fireEvent.press(view.getByRole('button', { name: 'Finish workout' }));
    await act(() => alert.mock.calls[0]![2]![1]!.onPress!());

    expect(workoutRepository.save).not.toHaveBeenCalled();
    expect(restTimerService.stop).not.toHaveBeenCalled();
    expect(workoutRepository.complete).not.toHaveBeenCalled();
    await act(() => resolvePending());

    await waitFor(() => expect(workoutRepository.complete).toHaveBeenCalledWith(active.id));
    expect(workoutRepository.save).toHaveBeenCalledWith(active);
    expect(restTimerService.stop).toHaveBeenCalledTimes(1);
    expect(jest.mocked(workoutRepository.save).mock.invocationCallOrder[0]).toBeLessThan(
      jest.mocked(restTimerService.stop).mock.invocationCallOrder[0]!,
    );
    expect(jest.mocked(restTimerService.stop).mock.invocationCallOrder[0]).toBeLessThan(
      jest.mocked(workoutRepository.complete).mock.invocationCallOrder[0]!,
    );
    expect(router.replace).toHaveBeenCalledWith('/(tabs)/history');
    alert.mockRestore();
  });

  it('waits for the timer to stop before deleting a discarded draft', async () => {
    const active = orderedWorkout();
    mockState(active);
    let resolveStop!: () => void;
    jest.mocked(restTimerService.stop).mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resolveStop = resolve;
      }),
    );
    jest.mocked(workoutRepository.delete).mockResolvedValue();
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    const view = await render(<ActiveWorkoutScreen />);

    await fireEvent.press(view.getByText('Discard'));
    await act(() => alert.mock.calls[0]![2]![1]!.onPress!());

    expect(restTimerService.stop).toHaveBeenCalledTimes(1);
    expect(workoutRepository.delete).not.toHaveBeenCalled();
    expect(router.replace).not.toHaveBeenCalled();
    await act(() => resolveStop());

    await waitFor(() => expect(workoutRepository.delete).toHaveBeenCalledWith(active.id));
    expect(router.replace).toHaveBeenCalledWith('/(tabs)/start');
    expect(jest.mocked(restTimerService.stop).mock.invocationCallOrder[0]).toBeLessThan(
      jest.mocked(workoutRepository.delete).mock.invocationCallOrder[0]!,
    );
    alert.mockRestore();
  });

  it.each(['Finish workout', 'Discard'])(
    'keeps the draft available when stopping fails during %s',
    async (action) => {
      mockState(orderedWorkout());
      jest.mocked(workoutRepository.save).mockResolvedValue();
      jest.mocked(restTimerService.stop).mockRejectedValueOnce(new Error('Cannot stop timer'));
      const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
      const view = await render(<ActiveWorkoutScreen />);

      await fireEvent.press(view.getByText(action));
      await act(() => alert.mock.calls[0]![2]![1]!.onPress!());

      await waitFor(() => expect(view.getByText('Error: Cannot stop timer')).toBeTruthy());
      expect(workoutRepository.complete).not.toHaveBeenCalled();
      expect(workoutRepository.delete).not.toHaveBeenCalled();
      expect(router.replace).not.toHaveBeenCalled();
      expect(view.getByRole('button', { name: 'Finish workout' })).not.toBeDisabled();
      alert.mockRestore();
    },
  );

  it('opens the plate calculator from the workout', async () => {
    mockState(orderedWorkout());
    const view = await render(<ActiveWorkoutScreen />);

    await fireEvent.press(view.getByRole('button', { name: 'Plate calculator' }));

    expect(router.push).toHaveBeenCalledWith('/plate-calculator');
  });
});
