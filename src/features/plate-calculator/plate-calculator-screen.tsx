import {
  calculatePlateCombinations,
  createDefaultPlateInventory,
  MAX_AVAILABLE_PLATES,
  MAX_PLATE_COMBINATIONS,
  PLATE_WEIGHTS_KG,
  type TPlateLoad,
} from '@/domain/plates/plate-calculator';
import { fromCanonicalKg, getWeightUnitTranslationKey, toCanonicalKg } from '@/domain/units/weight';
import { usePreferencesStore } from '@/features/settings/preferences-store';
import { useAppTheme } from '@/shared/theme/use-app-theme';
import { Button } from '@/shared/ui/button';
import { NumericField } from '@/shared/ui/numeric-field';
import { Screen } from '@/shared/ui/screen';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';

export function PlateCalculatorScreen() {
  const { t } = useTranslation();
  const { colors } = useAppTheme();
  const unit = usePreferencesStore((state) => state.weightUnit);
  const [targetWeightKg, setTargetWeightKg] = useState(60);
  const [baseWeightKg, setBaseWeightKg] = useState(20);
  const [balanced, setBalanced] = useState(true);
  const [inventory, setInventory] = useState(createDefaultPlateInventory);
  const result = useMemo(
    () => calculatePlateCombinations({ targetWeightKg, baseWeightKg, inventory, balanced }),
    [targetWeightKg, baseWeightKg, inventory, balanced],
  );
  const unitLabel = t(getWeightUnitTranslationKey(unit));
  const formatWeight = (weightKg: number) => `${fromCanonicalKg(weightKg, unit)} ${unitLabel}`;
  // Inputs display two decimal places in either unit; remove conversion noise on entry.
  const canonicalInput = (value: number) => Math.round(toCanonicalKg(value, unit) * 100) / 100;
  const describeLoad = (plates: TPlateLoad[]) =>
    plates.length === 0
      ? t('plateCalculator.noPlates')
      : plates.map((plate) => `${plate.count} × ${plate.weightKg} ${t('common.kg')}`).join(' + ');

  return (
    <Screen scroll keyboardAware contentStyle={styles.content}>
      <View style={styles.header}>
        <Text style={[styles.title, { color: colors.text }]}>{t('plateCalculator.title')}</Text>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.close')}
          hitSlop={8}
          onPress={() => router.back()}
          style={styles.close}
        >
          <Text style={[styles.closeLabel, { color: colors.textMuted }]}>×</Text>
        </Pressable>
      </View>
      <Text style={{ color: colors.textMuted }}>{t('plateCalculator.description')}</Text>

      <View style={styles.fields}>
        <NumericField
          label={`${t('plateCalculator.targetWeight')} (${unitLabel})`}
          value={fromCanonicalKg(targetWeightKg, unit)}
          onValueChange={(value) => setTargetWeightKg(canonicalInput(value))}
        />
        <NumericField
          label={`${t('plateCalculator.baseWeight')} (${unitLabel})`}
          value={fromCanonicalKg(baseWeightKg, unit)}
          onValueChange={(value) => setBaseWeightKg(canonicalInput(value))}
        />
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <View style={styles.balanceRow}>
          <Text style={[styles.heading, styles.balanceLabel, { color: colors.text }]}>
            {t('plateCalculator.balanced')}
          </Text>
          <Switch
            accessibilityLabel={t('plateCalculator.balanced')}
            value={balanced}
            onValueChange={setBalanced}
            trackColor={{ true: colors.primary }}
          />
        </View>
        <Text style={{ color: colors.textMuted }}>
          {t(balanced ? 'plateCalculator.balanceHint' : 'plateCalculator.unbalancedHint')}
        </Text>
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
        <Text style={[styles.heading, { color: colors.text }]}>
          {t('plateCalculator.available')}
        </Text>
        <Text style={{ color: colors.textMuted }}>
          {t('plateCalculator.inventoryHint', { maximum: MAX_AVAILABLE_PLATES })}
        </Text>
        <View style={styles.inventory}>
          {PLATE_WEIGHTS_KG.map((weightKg) => (
            <View style={styles.inventoryField} key={weightKg}>
              <NumericField
                integer
                label={t('plateCalculator.plateCount', { weight: weightKg })}
                value={inventory[weightKg]}
                onValueChange={(count) =>
                  setInventory((current) => ({ ...current, [weightKg]: count }))
                }
              />
            </View>
          ))}
        </View>
      </View>

      <View accessibilityLiveRegion="polite" style={styles.results}>
        <Text style={[styles.heading, { color: colors.text }]}>{t('plateCalculator.results')}</Text>
        {result.status === 'invalid' ? (
          <Text style={{ color: colors.danger }}>
            {t(`plateCalculator.errors.${result.reason}`)}
          </Text>
        ) : (
          <>
            <Text style={[styles.resultWeight, { color: colors.text }]}>
              {formatWeight(result.totalWeightKg)}
            </Text>
            <Text style={{ color: result.status === 'exact' ? colors.success : colors.textMuted }}>
              {result.status === 'exact'
                ? t('plateCalculator.exact')
                : t('plateCalculator.closest', { difference: formatWeight(result.differenceKg) })}
            </Text>
            <Text style={{ color: colors.textMuted }}>
              {t(result.hasMore ? 'plateCalculator.limitedVariants' : 'plateCalculator.variants', {
                count: result.hasMore ? MAX_PLATE_COMBINATIONS : result.combinations.length,
              })}
            </Text>
            {result.combinations.map((combination, index) => (
              <View
                key={index}
                style={[
                  styles.card,
                  { backgroundColor: colors.surface, borderColor: colors.border },
                ]}
              >
                <Text style={[styles.heading, { color: colors.text }]}>
                  {t('plateCalculator.variant', {
                    number: index + 1,
                    count: combination.plateCount,
                  })}
                </Text>
                {balanced ? (
                  <>
                    <Text style={{ color: colors.text }}>
                      {t('plateCalculator.left')}: {describeLoad(combination.left)}
                    </Text>
                    <Text style={{ color: colors.text }}>
                      {t('plateCalculator.right')}: {describeLoad(combination.right)}
                    </Text>
                  </>
                ) : (
                  <Text style={{ color: colors.text }}>{describeLoad(combination.plates)}</Text>
                )}
              </View>
            ))}
          </>
        )}
      </View>

      <Button label={t('common.goBack')} variant="secondary" onPress={() => router.back()} />
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: 20 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1, fontSize: 26, fontWeight: '900' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  closeLabel: { fontSize: 28, lineHeight: 30 },
  heading: { fontSize: 17, fontWeight: '700' },
  fields: { gap: 16 },
  card: { gap: 12, borderRadius: 18, borderWidth: 1, padding: 16 },
  balanceRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  balanceLabel: { flex: 1 },
  inventory: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  inventoryField: { minWidth: 112, flexGrow: 1, flexBasis: '44%' },
  results: { gap: 12 },
  resultWeight: { fontSize: 28, fontWeight: '800' },
});
