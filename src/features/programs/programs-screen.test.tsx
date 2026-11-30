import { fireEvent, render } from '@testing-library/react-native';
import { router } from 'expo-router';
import { setAppLanguage } from '@/shared/i18n';
import { ProgramsScreen } from './programs-screen';

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

jest.mock('@/features/settings/preferences-store', () => ({
  usePreferencesStore: (selector: (state: { themeMode: string }) => unknown) =>
    selector({ themeMode: 'light' }),
}));

jest.mock('./use-programs', () => ({
  usePrograms: () => ({
    items: [],
    isLoading: false,
    isReordering: false,
    error: null,
    refresh: jest.fn(),
    remove: jest.fn(),
    reorder: jest.fn(),
  }),
}));

describe('ProgramsScreen', () => {
  it('opens the plate calculator even before any programs are created', async () => {
    await setAppLanguage('en');
    const view = await render(<ProgramsScreen />);

    expect(view.getByText('No programs yet')).toBeTruthy();
    await fireEvent.press(view.getByText('Plate calculator'));
    expect(router.push).toHaveBeenCalledWith('/plate-calculator');
  });
});
