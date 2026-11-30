import { act, renderHook, waitFor } from '@testing-library/react-native';
import { exerciseRepository } from '@/database/repositories/exercise-repository';
import { workoutRepository } from '@/database/repositories/workout-repository';
import type { TWorkout } from '@/domain/workouts/types';
import { useActiveWorkout } from './use-active-workout';

jest.mock('@/database/repositories/exercise-repository', () => ({
  exerciseRepository: { listAll: jest.fn() },
}));
jest.mock('@/database/repositories/workout-repository', () => ({
  workoutRepository: { getActive: jest.fn(), save: jest.fn() },
}));

const draft: TWorkout = {
  id: 'workout-1',
  sourceProgramId: null,
  name: 'Training',
  status: 'draft',
  startedAt: '2026-11-30T10:00:00.000Z',
  updatedAt: '2026-11-30T10:00:00.000Z',
  completedAt: null,
  exercises: ['Squat', 'Row'].map((exerciseName, index) => ({
    id: `exercise-${index}`,
    sourceExerciseId: null,
    exerciseName,
    muscleGroup: 'back',
    sets: [{ id: `set-${index}`, weightKg: 80, repetitions: 8, isCompleted: index === 0 }],
  })),
};

describe('useActiveWorkout persistence', () => {
  it('serializes set edits and reordered drafts and restores the saved order', async () => {
    let stored = draft;
    let resolveFirstSave!: () => void;
    jest.mocked(exerciseRepository.listAll).mockResolvedValue([]);
    jest.mocked(workoutRepository.getActive).mockImplementation(async () => stored);
    jest
      .mocked(workoutRepository.save)
      .mockImplementationOnce(
        (value) =>
          new Promise<void>((resolve) => {
            resolveFirstSave = () => {
              stored = value;
              resolve();
            };
          }),
      )
      .mockImplementation(async (value) => {
        stored = value;
      });
    const hook = await renderHook(() => useActiveWorkout());
    await waitFor(() => expect(hook.result.current.loading).toBe(false));
    const edited: TWorkout = {
      ...draft,
      exercises: draft.exercises.map((exercise, index) =>
        index === 0 ? { ...exercise, sets: [{ ...exercise.sets[0]!, weightKg: 82.5 }] } : exercise,
      ),
    };
    const reordered = { ...edited, exercises: [...edited.exercises].reverse() };

    await act(() => hook.result.current.setWorkout(edited));
    await act(() => hook.result.current.setWorkout(reordered));

    expect(workoutRepository.save).toHaveBeenCalledTimes(1);
    expect(hook.result.current.workout).toEqual(reordered);
    await act(async () => {
      resolveFirstSave();
      await hook.result.current.waitForPendingSaves();
    });
    expect(workoutRepository.save).toHaveBeenLastCalledWith(reordered);
    await hook.unmount();

    const restored = await renderHook(() => useActiveWorkout());
    await waitFor(() => expect(restored.result.current.loading).toBe(false));
    expect(restored.result.current.workout).toEqual(reordered);
    expect(restored.result.current.workout!.exercises[1]!.sets[0]!.weightKg).toBe(82.5);
  });
});
