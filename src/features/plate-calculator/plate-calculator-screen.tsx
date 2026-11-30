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
import { NumericField } from '@/shared/ui/numeric-field';
import { Screen } from '@/shared/ui/screen';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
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
  const [inventoryExpanded, setInventoryExpanded] = useState(false);
  const [inventory, setInventory] = useState(createDefaultPlateInventory);
  const availableCount = PLATE_WEIGHTS_KG.reduce((total, weight) => total + inventory[weight], 0);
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
          <SymbolView
            name={{ ios: 'xmark', android: 'close', web: 'close' }}
            size={24}
            tintColor={colors.textMuted}
          />
        </Pressable>
      </View>
      <View style={styles.fields}>
        <View style={styles.weightField}>
          <NumericField
            label={`${t('plateCalculator.targetWeight')} (${unitLabel})`}
            value={fromCanonicalKg(targetWeightKg, unit)}
            onValueChange={(value) => setTargetWeightKg(canonicalInput(value))}
          />
        </View>
        <View style={styles.weightField}>
          <NumericField
            label={`${t('plateCalculator.baseWeight')} (${unitLabel})`}
            value={fromCanonicalKg(baseWeightKg, unit)}
            onValueChange={(value) => setBaseWeightKg(canonicalInput(value))}
          />
        </View>
        <View style={styles.balanceField}>
          <Text style={[styles.fieldLabel, { color: colors.text }]}>
            {t('plateCalculator.balanceLabel')}
          </Text>
          <View style={styles.balanceControl}>
            <Switch
              accessibilityLabel={t('plateCalculator.balanced')}
              value={balanced}
              onValueChange={setBalanced}
              trackColor={{ true: colors.primary }}
            />
          </View>
        </View>
      </View>
      <Text style={[styles.hint, { color: colors.textMuted }]}>
        {t(balanced ? 'plateCalculator.balanceHint' : 'plateCalculator.unbalancedHint')}
      </Text>

      <View
        style={[
          styles.inventoryCard,
          { backgroundColor: colors.surface, borderColor: colors.border },
        ]}
      >
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('plateCalculator.available')}
          accessibilityState={{ expanded: inventoryExpanded }}
          onPress={() => setInventoryExpanded((current) => !current)}
          style={styles.inventoryToggle}
        >
          <Text style={[styles.heading, styles.inventoryTitle, { color: colors.text }]}>
            {t('plateCalculator.available')}
          </Text>
          <Text style={[styles.hint, { color: colors.textMuted }]}>
            {t('plateCalculator.availableCount', { count: availableCount })}
          </Text>
          <SymbolView
            name={
              inventoryExpanded
                ? { ios: 'chevron.up', android: 'expand_less', web: 'expand_less' }
                : { ios: 'chevron.down', android: 'expand_more', web: 'expand_more' }
            }
            size={20}
            tintColor={colors.textMuted}
          />
        </Pressable>
        {inventoryExpanded ? (
          <View style={styles.inventoryBody}>
            <Text style={[styles.hint, { color: colors.textMuted }]}>
              {t('plateCalculator.inventoryHint', { maximum: MAX_AVAILABLE_PLATES })}
            </Text>
            <View style={styles.inventory}>
              {PLATE_WEIGHTS_KG.map((weightKg) => (
                <View style={styles.inventoryField} key={weightKg}>
                  <NumericField
                    integer
                    label={`${weightKg} ${t('common.kg')}`}
                    accessibilityLabel={t('plateCalculator.plateCount', { weight: weightKg })}
                    value={inventory[weightKg]}
                    onValueChange={(count) =>
                      setInventory((current) => ({ ...current, [weightKg]: count }))
                    }
                  />
                </View>
              ))}
            </View>
          </View>
        ) : null}
      </View>

      <View accessibilityLiveRegion="polite" style={styles.results}>
        {result.status === 'invalid' ? (
          <Text style={{ color: colors.danger }}>
            {t(`plateCalculator.errors.${result.reason}`)}
          </Text>
        ) : (
          <>
            <View style={styles.resultSummary}>
              <Text style={[styles.resultWeight, { color: colors.text }]}>
                {formatWeight(result.totalWeightKg)}
              </Text>
              <View style={styles.resultStatus}>
                <SymbolView
                  name={
                    result.status === 'exact'
                      ? {
                          ios: 'checkmark.circle.fill',
                          android: 'check_circle',
                          web: 'check_circle',
                        }
                      : { ios: 'info.circle', android: 'info', web: 'info' }
                  }
                  size={16}
                  tintColor={result.status === 'exact' ? colors.success : colors.textMuted}
                />
                <Text
                  accessibilityLabel={
                    result.status === 'exact'
                      ? t('plateCalculator.exact')
                      : t('plateCalculator.closest', {
                          difference: formatWeight(result.differenceKg),
                        })
                  }
                  style={[
                    styles.hint,
                    styles.statusLabel,
                    { color: result.status === 'exact' ? colors.success : colors.textMuted },
                  ]}
                >
                  {result.status === 'exact'
                    ? t('plateCalculator.exactCompact')
                    : t('plateCalculator.closestCompact', {
                        difference: formatWeight(result.differenceKg),
                      })}
                </Text>
              </View>
            </View>
            <Text style={[styles.hint, { color: colors.textMuted }]}>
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
                <Text style={[styles.optionHeading, { color: colors.text }]}>
                  {t('plateCalculator.variant', {
                    number: index + 1,
                    count: combination.plateCount,
                  })}
                </Text>
                {balanced ? (
                  <Text style={{ color: colors.text }}>
                    {t('plateCalculator.eachSide')}: {describeLoad(combination.left)}
                  </Text>
                ) : (
                  <Text style={{ color: colors.text }}>{describeLoad(combination.plates)}</Text>
                )}
              </View>
            ))}
          </>
        )}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  content: { gap: 12 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  title: { flex: 1, fontSize: 26, fontWeight: '900' },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  heading: { fontSize: 15, fontWeight: '700' },
  fieldLabel: { fontSize: 14, fontWeight: '600' },
  fields: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
  weightField: { flex: 1, minWidth: 0 },
  balanceField: { width: 66, alignItems: 'center', gap: 7 },
  balanceControl: { minHeight: 48, justifyContent: 'center' },
  hint: { fontSize: 12, lineHeight: 17 },
  card: { gap: 4, borderRadius: 14, borderWidth: 1, padding: 12 },
  optionHeading: { fontSize: 14, fontWeight: '700', marginBottom: 2 },
  inventoryCard: { borderRadius: 14, borderWidth: 1 },
  inventoryToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 48,
    paddingHorizontal: 12,
  },
  inventoryTitle: { flex: 1 },
  inventoryBody: { gap: 12, padding: 12, paddingTop: 0 },
  inventory: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  inventoryField: { minWidth: 76, flexGrow: 1, flexBasis: '28%' },
  results: { gap: 8 },
  resultSummary: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 12 },
  resultStatus: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1 },
  statusLabel: { flexShrink: 1 },
  resultWeight: { fontSize: 24, fontWeight: '800' },
});
