import { exerciseRepository } from '@/database/repositories/exercise-repository';
import { workoutRepository } from '@/database/repositories/workout-repository';
import { exerciseDisplayName } from '@/domain/exercises/display-name';
import { fromCanonicalKg, getWeightUnitTranslationKey, toCanonicalKg } from '@/domain/units/weight';
import { usePreferencesStore } from '@/features/settings/preferences-store';
import { restTimerService } from '@/features/rest-timer/rest-timer-service';
import { RestTimerPanel } from '@/features/rest-timer/rest-timer-panel';
import { moveItem } from '@/shared/lib/reorder';
import { useAppTheme } from '@/shared/theme/use-app-theme';
import { Button } from '@/shared/ui/button';
import { EmptyState } from '@/shared/ui/empty-state';
import { LoadingScreen } from '@/shared/ui/loading-screen';
import { NumericField } from '@/shared/ui/numeric-field';
import { Screen } from '@/shared/ui/screen';
import { SortableList } from '@/shared/ui/sortable-list';
import { randomUUID } from 'expo-crypto';
import { SymbolView, type SymbolViewProps } from 'expo-symbols';
import { router } from 'expo-router';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Alert, Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import { ExercisePicker } from '../programs/editor/exercise-picker';
import { sanitizeWorkout } from './sanitize-workout';
import { useActiveWorkout } from './use-active-workout';
import { ExerciseWeightHistory } from './exercise-weight-history';

/** Экран действующей тренировки */
export function ActiveWorkoutScreen() {
  const { t } = useTranslation();
  const { colors } = useAppTheme();
  const unit = usePreferencesStore((s) => s.weightUnit);
  const restTimerEnabled = usePreferencesStore((s) => s.restTimerEnabled);
  const restTimerDurationSeconds = usePreferencesStore((s) => s.restTimerDurationSeconds);
  const state = useActiveWorkout();
  const [picker, setPicker] = useState(false);
  const [saving, setSaving] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  if (state.loading) {
    return <LoadingScreen />;
  }

  if (!state.workout) {
    return (
      <Screen>
        <EmptyState
          title={t('workout.noActive')}
          body={t('start.choose')}
          actionLabel={t('start.title')}
          onAction={() => router.replace('/(tabs)/start')}
        />
      </Screen>
    );
  }

  const workout = state.workout;

  const runAction = async (action: () => Promise<void>) => {
    Keyboard.dismiss();
    setSaving(true);
    setActionError(null);

    try {
      await state.waitForPendingSaves();
      await action();
    } catch (cause) {
      setActionError(String(cause));
    } finally {
      setSaving(false);
    }
  };

  const reorderExercises = (from: number, to: number) => {
    const exercises = moveItem(workout.exercises, from, to);

    if (exercises !== workout.exercises) {
      state.setWorkout({ ...workout, exercises: [...exercises] });
    }
  };

  const setExercise = (
    id: string,
    transform: (value: (typeof workout.exercises)[number]) => (typeof workout.exercises)[number],
  ) =>
    state.setWorkout({
      ...workout,
      exercises: workout.exercises.map((item) => (item.id === id ? transform(item) : item)),
    });

  const toggleSet = (exerciseId: string, setIndex: number) => {
    const currentSet = workout.exercises.find((exercise) => exercise.id === exerciseId)!.sets[
      setIndex
    ]!;
    const isCompleted = !currentSet.isCompleted;

    setExercise(exerciseId, (value) => ({
      ...value,
      sets: value.sets.map((item, i) => (i === setIndex ? { ...item, isCompleted } : item)),
    }));

    if (isCompleted && restTimerEnabled) {
      void restTimerService.start(restTimerDurationSeconds).catch(() => undefined);
    }
  };

  const confirmRemoveExercise = (exerciseId: string) =>
    Alert.alert(t('workout.removeExerciseTitle'), t('workout.removeExerciseBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('common.delete'),
        style: 'destructive',
        onPress: () =>
          state.setWorkout({
            ...workout,
            exercises: workout.exercises.filter((exercise) => exercise.id !== exerciseId),
          }),
      },
    ]);

  const finish = () =>
    Alert.alert(t('workout.finishTitle'), t('workout.finishBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('workout.finish'),
        onPress: () => {
          const validWorkout = sanitizeWorkout(workout);

          if (!validWorkout) {
            return;
          }

          void runAction(async () => {
            await workoutRepository.save(validWorkout);
            await restTimerService.stop();
            await workoutRepository.complete(validWorkout.id);
            router.replace('/(tabs)/history');
          });
        },
      },
    ]);

  const discard = () =>
    Alert.alert(t('workout.discardTitle'), t('workout.discardBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      {
        text: t('workout.discard'),
        style: 'destructive',
        onPress: () =>
          void runAction(async () => {
            await restTimerService.stop();
            await workoutRepository.delete(workout.id);
            router.replace('/(tabs)/start');
          }),
      },
    ]);

  return (
    <Screen scroll keyboardAware>
      <View pointerEvents={saving ? 'none' : 'auto'}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.text }]}>{workout.name}</Text>

          <Pressable onPress={discard}>
            <Text style={{ color: colors.danger }}>{t('workout.discard')}</Text>
          </Pressable>
        </View>

        <Text style={{ color: colors.textMuted, marginBottom: 10 }}>
          {new Date(workout.startedAt).toLocaleString()}
        </Text>

        {restTimerEnabled ? <RestTimerPanel /> : null}

        <Button
          label={t('plateCalculator.title')}
          variant="secondary"
          style={styles.calculator}
          onPress={() => router.push('/plate-calculator')}
        />

        {workout.exercises.length > 1 ? (
          <Text style={[styles.reorderHint, { color: colors.textMuted }]}>
            {t('editor.reorderHint')}
          </Text>
        ) : null}

        {/* Список упражнений */}
        <SortableList
          accessibilityHint={t('editor.reorderHint')}
          data={workout.exercises}
          disabled={saving || workout.exercises.length < 2}
          gap={10}
          keyExtractor={(exercise) => exercise.id}
          onReorder={reorderExercises}
          renderItem={(exercise, exerciseIndex, dragGesture) => (
            <View
              key={exercise.id}
              style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
            >
              <View style={styles.header}>
                {/* Название упражнения */}
                <GestureDetector gesture={dragGesture}>
                  <View style={styles.exerciseDragArea}>
                    <Text style={[styles.exercise, { color: colors.text }]}>
                      {t(`exercises.${exercise.exerciseName}`, {
                        defaultValue: exercise.exerciseName,
                      })}
                    </Text>
                  </View>
                </GestureDetector>

                <View style={styles.exerciseActions}>
                  {workout.exercises.length > 1 ? (
                    <>
                      <ExerciseAction
                        label={`${t('common.moveUp')}: ${t(`exercises.${exercise.exerciseName}`, { defaultValue: exercise.exerciseName })}`}
                        name={{ ios: 'arrow.up', android: 'arrow_upward', web: 'arrow_upward' }}
                        color={colors.primary}
                        disabled={exerciseIndex === 0}
                        onPress={() => reorderExercises(exerciseIndex, exerciseIndex - 1)}
                      />
                      <ExerciseAction
                        label={`${t('common.moveDown')}: ${t(`exercises.${exercise.exerciseName}`, { defaultValue: exercise.exerciseName })}`}
                        name={{
                          ios: 'arrow.down',
                          android: 'arrow_downward',
                          web: 'arrow_downward',
                        }}
                        color={colors.primary}
                        disabled={exerciseIndex === workout.exercises.length - 1}
                        onPress={() => reorderExercises(exerciseIndex, exerciseIndex + 1)}
                      />
                    </>
                  ) : null}
                  <ExerciseAction
                    label={`${t('editor.removeExercise')}: ${t(`exercises.${exercise.exerciseName}`, { defaultValue: exercise.exerciseName })}`}
                    name={{ ios: 'xmark', android: 'close', web: 'close' }}
                    color={colors.danger}
                    onPress={() => confirmRemoveExercise(exercise.id)}
                  />
                </View>
              </View>

              <ExerciseWeightHistory
                key={JSON.stringify([
                  exercise.sourceExerciseId,
                  exercise.exerciseName,
                  exercise.muscleGroup,
                ])}
                exercise={exercise}
              />

              {/* Подходы упражнения */}
              {exercise.sets.map((set, setIndex) => (
                <View key={set.id} style={styles.setRow}>
                  <Pressable
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: set.isCompleted }}
                    onPress={() => toggleSet(exercise.id, setIndex)}
                    style={[
                      styles.check,
                      {
                        borderColor: set.isCompleted ? colors.success : colors.border,
                        backgroundColor: set.isCompleted ? colors.success : 'transparent',
                      },
                    ]}
                  >
                    <Text style={{ color: '#fff' }}>{set.isCompleted ? '✓' : ''}</Text>
                  </Pressable>

                  {/* Вес упражнения */}
                  <NumericField
                    label={`${t('editor.weight')} (${t(getWeightUnitTranslationKey(unit))})`}
                    value={fromCanonicalKg(set.weightKg, unit)}
                    onValueChange={(weight) =>
                      setExercise(exercise.id, (value) => ({
                        ...value,
                        sets: value.sets.map((item, i) =>
                          i === setIndex
                            ? {
                                ...item,
                                weightKg: toCanonicalKg(weight, unit),
                              }
                            : item,
                        ),
                      }))
                    }
                  />

                  {/* Повторения упражнения */}
                  <NumericField
                    integer
                    label={t('editor.reps')}
                    value={set.repetitions}
                    onValueChange={(repetitions) =>
                      setExercise(exercise.id, (value) => ({
                        ...value,
                        sets: value.sets.map((item, i) =>
                          i === setIndex ? { ...item, repetitions } : item,
                        ),
                      }))
                    }
                  />

                  {/* Удалить подход */}
                  <Button
                    label="−"
                    variant="ghost"
                    disabled={exercise.sets.length === 1}
                    onPress={() =>
                      setExercise(exercise.id, (value) => ({
                        ...value,
                        sets: value.sets.filter((_, i) => i !== setIndex),
                      }))
                    }
                  />
                </View>
              ))}

              {/* Добавить подход */}
              <Button
                label={t('editor.addSet')}
                variant="secondary"
                onPress={() =>
                  setExercise(exercise.id, (value) => ({
                    ...value,
                    sets: [
                      ...value.sets,
                      {
                        ...(value.sets.at(-1) ?? {
                          weightKg: 0,
                          repetitions: 10,
                          isCompleted: false,
                        }),
                        id: randomUUID(),
                        isCompleted: false,
                      },
                    ],
                  }))
                }
              />
            </View>
          )}
        />

        {/* Добавить упражнение */}
        <Button
          style={{ marginBottom: 10, marginTop: 10 }}
          label={t('editor.addExercise')}
          variant="secondary"
          onPress={() => setPicker(true)}
        />

        {state.error || actionError ? (
          <Text style={{ color: colors.danger }}>{actionError ?? state.error}</Text>
        ) : null}

        {/* Закончить тренировку */}
        <Button
          label={t('workout.finish')}
          loading={saving}
          disabled={
            !workout.exercises.some((exercise) => exercise.sets.some((set) => set.isCompleted))
          }
          onPress={finish}
        />

        {/* Выбор упражнения */}
        <ExercisePicker
          visible={picker}
          exercises={state.exercises}
          onClose={() => setPicker(false)}
          onCreate={(name, muscleGroup) => exerciseRepository.createCustom({ name, muscleGroup })}
          onChoose={(exercise) => {
            state.addExercise(exercise, exerciseDisplayName(exercise, t));
            setPicker(false);
          }}
        />
      </View>
    </Screen>
  );
}

function ExerciseAction({
  label,
  name,
  color,
  disabled = false,
  onPress,
}: {
  label: string;
  name: SymbolViewProps['name'];
  color: string;
  disabled?: boolean;
  onPress: () => void;
}) {
  const { colors } = useAppTheme();

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.exerciseAction,
        {
          backgroundColor: pressed ? colors.background : 'transparent',
          opacity: disabled ? 0.3 : 1,
        },
      ]}
    >
      <SymbolView name={name} size={22} tintColor={color} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 10 },
  title: { fontSize: 26, fontWeight: '900', flex: 1 },
  card: { borderWidth: 1, borderRadius: 18, padding: 14, gap: 12 },
  exerciseDragArea: { flex: 1, minHeight: 48, justifyContent: 'center' },
  exercise: { fontSize: 18, fontWeight: '800' },
  calculator: { marginBottom: 14 },
  reorderHint: { marginBottom: 10 },
  exerciseActions: { flexDirection: 'row', gap: 2 },
  exerciseAction: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  setRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 7 },
  check: {
    width: 32,
    height: 32,
    borderRadius: 8,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
});
