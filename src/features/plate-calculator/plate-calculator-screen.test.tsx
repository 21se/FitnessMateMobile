import { fireEvent, render } from '@testing-library/react-native';
import { router } from 'expo-router';
import { PLATE_WEIGHTS_KG } from '@/domain/plates/plate-calculator';
import { setAppLanguage } from '@/shared/i18n';
import { PlateCalculatorScreen } from './plate-calculator-screen';

const mockPreferences = { weightUnit: 'kg' as 'kg' | 'lb' };
jest.mock('@/features/settings/preferences-store', () => ({
  usePreferencesStore: (selector: (state: typeof mockPreferences) => unknown) =>
    selector(mockPreferences),
}));

jest.mock('expo-router', () => ({ router: { back: jest.fn() } }));

describe('PlateCalculatorScreen', () => {
  beforeEach(async () => {
    await setAppLanguage('en');
    mockPreferences.weightUnit = 'kg';
  });

  it('closes from the header without scrolling through the results', async () => {
    const view = await render(<PlateCalculatorScreen />);

    await fireEvent.press(view.getByRole('button', { name: 'Close' }));
    expect(router.back).toHaveBeenCalledTimes(1);
  });

  it('shows multiple balanced combinations, with separate left and right loading', async () => {
    const view = await render(<PlateCalculatorScreen />);

    expect(view.getByText('Target weight is available.')).toBeTruthy();
    expect(view.getAllByText(/Option \d+ · plates:/).length).toBeGreaterThan(1);
    expect(view.getAllByText(/Option \d+ · plates:/)).toHaveLength(5);
    expect(view.getByText('First 5 combinations, fewest plates first.')).toBeTruthy();
    expect(view.getAllByText(/^Left:/).length).toBeGreaterThan(1);
    expect(view.getAllByText(/^Right:/).length).toBeGreaterThan(1);
  });

  it('uses entered stock to balance different denominations and explains unreachable targets', async () => {
    const view = await render(<PlateCalculatorScreen />);

    for (const weight of PLATE_WEIGHTS_KG) {
      await fireEvent.changeText(view.getByLabelText(`${weight} kg — quantity`), '0');
    }

    await fireEvent.changeText(view.getByLabelText('5 kg — quantity'), '1');
    await fireEvent.changeText(view.getByLabelText('2.5 kg — quantity'), '2');
    await fireEvent.changeText(view.getByLabelText('Target total weight (kg)'), '30');

    expect(view.getByText('Left: 1 × 5 kg')).toBeTruthy();
    expect(view.getByText('Right: 2 × 2.5 kg')).toBeTruthy();
    await fireEvent.changeText(view.getByLabelText('Target total weight (kg)'), '35');
    expect(view.getByText(/Closest lower weight shown; short by 5 kg/)).toBeTruthy();
  });

  it('converts requested and assembled weights to pounds while keeping plate denominations in kg', async () => {
    mockPreferences.weightUnit = 'lb';
    const view = await render(<PlateCalculatorScreen />);

    expect(view.getByLabelText('Target total weight (lb)').props.value).toBe('132.28');
    expect(view.getByText('132.28 lb')).toBeTruthy();
    await fireEvent.changeText(view.getByLabelText('Target total weight (lb)'), '132.28');
    expect(view.getByText('Target weight is available.')).toBeTruthy();
    expect(view.getByLabelText('25 kg — quantity')).toBeTruthy();
  });

  it('supports single-sided loads when balance is disabled and validates stock quantities', async () => {
    const view = await render(<PlateCalculatorScreen />);

    await fireEvent(view.getByLabelText('Balance left and right'), 'valueChange', false);
    expect(view.queryByText(/^Left:/)).toBeNull();
    expect(
      view.getByText('All available plates can be combined without dividing them between sides.'),
    ).toBeTruthy();
    await fireEvent.changeText(view.getByLabelText('25 kg — quantity'), '101');
    expect(view.getByText('Plate quantities must be whole numbers from 0 to 100.')).toBeTruthy();
  });
});
