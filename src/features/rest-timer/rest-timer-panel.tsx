import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { AppState, StyleSheet, Text, View } from 'react-native';
import { useAppTheme } from '@/shared/theme/use-app-theme';
import { Button } from '@/shared/ui/button';
import { restTimerService } from './rest-timer-service';
import { useRestTimerStore } from './rest-timer-store';

export function RestTimerPanel() {
  const endsAt = useRestTimerStore((state) => state.endsAt);

  useEffect(() => {
    void restTimerService.restore().catch(() => undefined);
  }, []);

  return endsAt === null ? null : <ActiveRestTimerPanel endsAt={endsAt} />;
}

function ActiveRestTimerPanel({ endsAt }: { endsAt: number }) {
  const { t } = useTranslation();
  const { colors } = useAppTheme();
  const [now, setNow] = useState(Date.now);
  const [stopping, setStopping] = useState(false);
  const [stopFailed, setStopFailed] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [adjustFailed, setAdjustFailed] = useState(false);
  const [presentation, setPresentation] = useState({ supported: false, enabled: false });
  const [presentationFailed, setPresentationFailed] = useState(false);

  useEffect(() => {
    let mounted = true;
    const refreshPresentation = () => {
      void restTimerService
        .presentationStatus()
        .then((state) => {
          if (mounted) {
            setPresentation(state);
          }
        })
        .catch(() => undefined);
    };
    refreshPresentation();
    const interval = setInterval(() => {
      const currentTime = Date.now();
      setNow(currentTime);

      if (currentTime >= endsAt) {
        clearInterval(interval);
      }
    }, 1000);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        setNow(Date.now());
        void restTimerService.restore().catch(() => undefined);
        refreshPresentation();
      }
    });

    return () => {
      mounted = false;
      clearInterval(interval);
      subscription.remove();
    };
  }, [endsAt]);

  const remaining = Math.max(0, Math.ceil((endsAt - now) / 1000));
  const time = `${String(Math.floor(remaining / 60)).padStart(2, '0')}:${String(remaining % 60).padStart(2, '0')}`;
  const completed = remaining === 0;
  const adjust = async (delta: number) => {
    setAdjusting(true);
    setAdjustFailed(false);

    try {
      await restTimerService.adjust(delta);
    } catch {
      setAdjustFailed(true);
    } finally {
      setAdjusting(false);
    }
  };

  const stop = async () => {
    setStopping(true);
    setStopFailed(false);

    try {
      await restTimerService.stop();
    } catch {
      setStopFailed(true);
    } finally {
      setStopping(false);
    }
  };

  return (
    <View
      style={[styles.panel, { backgroundColor: colors.surface, borderColor: colors.border }]}
      testID="rest-timer-panel"
    >
      <View style={styles.heading}>
        <Text style={[styles.title, { color: colors.text }]}>{t('settings.restTimer')}</Text>
        <Text
          accessibilityLabel={t('restTimer.remaining', { time })}
          style={[styles.time, { color: completed ? colors.success : colors.primary }]}
          testID="rest-timer-countdown"
        >
          {time}
        </Text>
      </View>
      <Text accessibilityLiveRegion="polite" style={{ color: colors.textMuted }}>
        {t(completed ? 'restTimer.complete' : 'restTimer.caption')}
      </Text>
      {presentation.supported && !presentation.enabled ? (
        <View style={styles.liveUpdates}>
          <Text style={{ color: colors.textMuted }}>{t('restTimer.liveUpdatesHint')}</Text>
          <Button
            label={t('restTimer.enableLiveUpdates')}
            variant="ghost"
            onPress={() => {
              setPresentationFailed(false);
              void restTimerService
                .openLiveUpdatesSettings()
                .catch(() => setPresentationFailed(true));
            }}
          />
          {presentationFailed ? (
            <Text style={{ color: colors.danger }}>{t('restTimer.liveUpdatesSettingsFailed')}</Text>
          ) : null}
        </View>
      ) : null}
      {stopFailed ? (
        <Text style={{ color: colors.danger }}>{t('restTimer.stopFailed')}</Text>
      ) : null}
      {adjustFailed ? (
        <Text style={{ color: colors.danger }}>{t('restTimer.adjustFailed')}</Text>
      ) : null}
      <View style={styles.adjustments}>
        <Button
          label={`−30 ${t('common.sec')}`}
          accessibilityLabel={t('settings.decreaseRestTimer')}
          variant="secondary"
          style={styles.adjustmentButton}
          disabled={completed || stopping || adjusting}
          onPress={() => void adjust(-30)}
        />
        <Button
          label={`+30 ${t('common.sec')}`}
          accessibilityLabel={t('settings.increaseRestTimer')}
          variant="secondary"
          style={styles.adjustmentButton}
          disabled={remaining >= 600 || stopping || adjusting}
          onPress={() => void adjust(30)}
        />
      </View>
      <Button
        label={t('restTimer.stop')}
        variant="secondary"
        loading={stopping}
        onPress={() => void stop()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  panel: { borderWidth: 1, borderRadius: 18, padding: 14, gap: 10, marginBottom: 14 },
  heading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
  title: { flex: 1, fontSize: 18, fontWeight: '800' },
  time: { fontSize: 30, fontWeight: '900', fontVariant: ['tabular-nums'] },
  adjustments: { flexDirection: 'row', gap: 10 },
  adjustmentButton: { flex: 1 },
  liveUpdates: { gap: 4 },
});
