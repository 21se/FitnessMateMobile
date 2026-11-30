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

  it('shows matching loading once per combination and only as many options as stock allows', async () => {
    const view = await render(<PlateCalculatorScreen />);

    expect(view.getByText('Available')).toBeTruthy();
    expect(view.getByLabelText('Target weight is available.')).toBeTruthy();
    expect(view.getAllByText(/Option \d+ · plates:/)).toHaveLength(2);
    expect(view.getByText('2 options · heavier plates first')).toBeTruthy();
    expect(view.getByText('Each side: 1 × 20 kg')).toBeTruthy();
    expect(view.getByText('Each side: 1 × 15 kg + 1 × 5 kg')).toBeTruthy();
  });

  it('does not use unmatched stock for balance and explains the closest lower weight', async () => {
    const view = await render(<PlateCalculatorScreen />);
    await fireEvent.press(view.getByRole('button', { name: 'Available plates' }));

    for (const weight of PLATE_WEIGHTS_KG) {
      await fireEvent.changeText(view.getByLabelText(`${weight} kg — quantity`), '0');
    }

    await fireEvent.changeText(view.getByLabelText('5 kg — quantity'), '1');
    await fireEvent.changeText(view.getByLabelText('2.5 kg — quantity'), '2');
    await fireEvent.changeText(view.getByLabelText('Total weight (kg)'), '30');
    await fireEvent.press(view.getByRole('button', { name: 'Available plates' }));

    expect(view.getByText('Each side: 1 × 2.5 kg')).toBeTruthy();
    expect(view.getByText('Short by 5 kg')).toBeTruthy();
    expect(view.getByText('25 kg')).toBeTruthy();
    expect(view.getByLabelText(/Closest lower weight shown; short by 5 kg/)).toBeTruthy();

    await fireEvent(view.getByLabelText('Balance left and right'), 'valueChange', false);
    expect(view.getByText('30 kg')).toBeTruthy();
    expect(view.getByText('Available')).toBeTruthy();
    expect(view.getByText('1 × 5 kg + 2 × 2.5 kg')).toBeTruthy();
  });

  it('shows five matching options with heavier plates first when enough stock is available', async () => {
    const view = await render(<PlateCalculatorScreen />);
    await fireEvent.press(view.getByRole('button', { name: 'Available plates' }));

    for (const weight of PLATE_WEIGHTS_KG) {
      await fireEvent.changeText(view.getByLabelText(`${weight} kg — quantity`), '10');
    }

    await fireEvent.changeText(view.getByLabelText('Total weight (kg)'), '120');
    await fireEvent.press(view.getByRole('button', { name: 'Available plates' }));
    expect(view.getAllByText(/Option \d+ · plates:/)).toHaveLength(5);
    expect(view.getByText('5 distinct options · heavier plates first')).toBeTruthy();
    expect(view.getByText('Option 1 · plates: 4')).toBeTruthy();
    expect(view.getByText('Each side: 2 × 25 kg')).toBeTruthy();
    expect(view.queryByText(/plates: 5$/)).toBeNull();

    await fireEvent.changeText(view.getByLabelText('Total weight (kg)'), '100');
    const loading = view.getAllByText(/^Each side:/);
    expect(loading[0]).toHaveTextContent('Each side: 1 × 25 kg + 1 × 15 kg');
    expect(view.queryByText('Each side: 2 × 20 kg')).toBeNull();
  });

  it('converts requested and assembled weights to pounds while keeping plate denominations in kg', async () => {
    mockPreferences.weightUnit = 'lb';
    const view = await render(<PlateCalculatorScreen />);

    expect(view.getByLabelText('Total weight (lb)').props.value).toBe('132.28');
    expect(view.getByLabelText('Machine weight (lb)').props.value).toBe('44.09');
    expect(view.getByText('132.28 lb')).toBeTruthy();
    await fireEvent.changeText(view.getByLabelText('Total weight (lb)'), '132.28');
    expect(view.getByText('Available')).toBeTruthy();
    await fireEvent.press(view.getByRole('button', { name: 'Available plates' }));
    expect(view.getByLabelText('25 kg — quantity')).toBeTruthy();
  });

  it('supports single-sided loads when balance is disabled and validates stock quantities', async () => {
    const view = await render(<PlateCalculatorScreen />);

    await fireEvent(view.getByLabelText('Balance left and right'), 'valueChange', false);
    expect(view.queryByText(/^Each side:/)).toBeNull();
    expect(view.getByText('One plate set without dividing it between sides.')).toBeTruthy();
    await fireEvent.press(view.getByRole('button', { name: 'Available plates' }));
    await fireEvent.changeText(view.getByLabelText('25 kg — quantity'), '101');
    expect(view.getByText('Plate quantities must be whole numbers from 0 to 100.')).toBeTruthy();
  });

  it('starts with collapsed stock and keeps edited quantities when collapsed and reopened', async () => {
    const view = await render(<PlateCalculatorScreen />);
    const stock = () => view.getByRole('button', { name: 'Available plates' });

    expect(stock().props.accessibilityState).toEqual({ expanded: false });
    expect(view.queryByLabelText('25 kg — quantity')).toBeNull();
    expect(view.getByText('Total: 14')).toBeTruthy();
    await fireEvent.press(stock());
    expect(stock().props.accessibilityState).toEqual({ expanded: true });
    await fireEvent.changeText(view.getByLabelText('25 kg — quantity'), '4');
    await fireEvent.changeText(view.getByLabelText('Total weight (kg)'), '70');
    await fireEvent.press(stock());

    expect(view.queryByLabelText('25 kg — quantity')).toBeNull();
    expect(view.getByText('Total: 16')).toBeTruthy();
    expect(view.getByLabelText('Total weight (kg)').props.value).toBe('70');
    await fireEvent.press(stock());
    expect(view.getByLabelText('25 kg — quantity').props.value).toBe('4');
  });
});
