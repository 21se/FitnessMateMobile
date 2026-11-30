import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { AppProviders } from '@/shared/providers/app-providers';
import { registerRestTimer } from '@/features/rest-timer/register-rest-timer';

void registerRestTimer();

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <AppProviders>
        <StatusBar style="auto" />
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="programs/new" options={{ presentation: 'modal' }} />
          <Stack.Screen name="programs/[programId]" options={{ presentation: 'modal' }} />
          <Stack.Screen name="settings" options={{ presentation: 'modal' }} />
          <Stack.Screen name="plate-calculator" options={{ presentation: 'modal' }} />
          <Stack.Screen name="workout" options={{ gestureEnabled: false }} />
          <Stack.Screen name="history/[workoutId]" options={{ presentation: 'modal' }} />
          <Stack.Screen name="reports/new" options={{ presentation: 'modal' }} />
        </Stack>
      </AppProviders>
    </GestureHandlerRootView>
  );
}
