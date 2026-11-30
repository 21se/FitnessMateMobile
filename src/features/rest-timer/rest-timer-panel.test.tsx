import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { setAppLanguage } from '@/shared/i18n';
import { RestTimerPanel } from './rest-timer-panel';
import { restTimerService } from './rest-timer-service';
import { restTimerStore } from './rest-timer-store';

jest.mock('./rest-timer-service', () => ({
  restTimerService: {
    stop: jest.fn(),
    restore: jest.fn(),
    adjust: jest.fn(),
    presentationStatus: jest.fn(),
    openLiveUpdatesSettings: jest.fn(),
  },
}));

const now = new Date('2026-11-30T10:00:00.000Z').getTime();

describe('RestTimerPanel', () => {
  beforeAll(async () => setAppLanguage('en'));

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(now);
    restTimerStore.setState({ endsAt: null });
    jest.mocked(restTimerService.restore).mockResolvedValue();
    jest
      .mocked(restTimerService.presentationStatus)
      .mockResolvedValue({ supported: false, enabled: false });
    jest.mocked(restTimerService.openLiveUpdatesSettings).mockResolvedValue();
    jest.mocked(restTimerService.adjust).mockImplementation(async (delta) => {
      restTimerStore.setState({ endsAt: (restTimerStore.getState().endsAt ?? now) + delta * 1000 });
    });
    jest.mocked(restTimerService.stop).mockImplementation(async () => {
      restTimerStore.setState({ endsAt: null });
    });
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('hides an idle timer and restores an existing native timer on mount', async () => {
    const view = await render(<RestTimerPanel />);

    expect(view.queryByTestId('rest-timer-panel')).toBeNull();
    expect(restTimerService.restore).toHaveBeenCalledTimes(1);
    await act(() => restTimerStore.setState({ endsAt: now + 125000 }));
    expect(view.getByTestId('rest-timer-countdown')).toHaveTextContent('02:05');
  });

  it('counts down from the deadline and shows completion at zero without going negative', async () => {
    restTimerStore.setState({ endsAt: now + 125000 });
    const view = await render(<RestTimerPanel />);

    expect(view.getByTestId('rest-timer-countdown')).toHaveTextContent('02:05');
    await act(() => jest.advanceTimersByTime(2000));
    expect(view.getByTestId('rest-timer-countdown')).toHaveTextContent('02:03');
    await act(() => jest.advanceTimersByTime(123000));
    expect(view.getByTestId('rest-timer-countdown')).toHaveTextContent('00:00');
    expect(view.getByText('Rest time is over')).toBeTruthy();
    await act(() => jest.advanceTimersByTime(60000));
    expect(view.getByTestId('rest-timer-countdown')).toHaveTextContent('00:00');
  });

  it('recalculates elapsed background time immediately on resume and checks native state', async () => {
    let onChange!: (state: AppStateStatus) => void;
    const remove = jest.fn();
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, callback) => {
      onChange = callback;

      return { remove };
    });
    restTimerStore.setState({ endsAt: now + 125000 });
    const view = await render(<RestTimerPanel />);

    await act(() => onChange('background'));
    jest.setSystemTime(now + 90000);
    await act(() => onChange('active'));

    expect(view.getByTestId('rest-timer-countdown')).toHaveTextContent('00:35');
    expect(restTimerService.restore).toHaveBeenCalledTimes(2);
    await view.unmount();
    expect(remove).toHaveBeenCalledTimes(1);
  });

  it('stops through the notification service and hides after the timer clears', async () => {
    restTimerStore.setState({ endsAt: now + 125000 });
    const view = await render(<RestTimerPanel />);

    await fireEvent.press(view.getByRole('button', { name: 'Stop' }));

    expect(restTimerService.stop).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(view.queryByTestId('rest-timer-panel')).toBeNull());
  });

  it('adds and removes thirty seconds through the notification service', async () => {
    restTimerStore.setState({ endsAt: now + 125000 });
    const view = await render(<RestTimerPanel />);

    await fireEvent.press(view.getByRole('button', { name: 'Increase by 30 seconds' }));
    expect(restTimerService.adjust).toHaveBeenLastCalledWith(30);
    expect(view.getByTestId('rest-timer-countdown')).toHaveTextContent('02:35');
    await fireEvent.press(view.getByRole('button', { name: 'Decrease by 30 seconds' }));
    expect(restTimerService.adjust).toHaveBeenLastCalledWith(-30);
    expect(view.getByTestId('rest-timer-countdown')).toHaveTextContent('02:05');
  });

  it('keeps the deadline when the screen remounts, without restarting rest', async () => {
    restTimerStore.setState({ endsAt: now + 125000 });
    const first = await render(<RestTimerPanel />);
    await first.unmount();
    jest.setSystemTime(now + 10000);
    const second = await render(<RestTimerPanel />);

    expect(second.getByTestId('rest-timer-countdown')).toHaveTextContent('01:55');
  });

  it('keeps the countdown visible and allows retry when stopping fails', async () => {
    restTimerStore.setState({ endsAt: now + 125000 });
    jest.mocked(restTimerService.stop).mockRejectedValueOnce(new Error('Unavailable'));
    const view = await render(<RestTimerPanel />);

    await fireEvent.press(view.getByRole('button', { name: 'Stop' }));

    expect(view.getByText('Could not stop the rest timer. Please try again.')).toBeTruthy();
    expect(view.getByTestId('rest-timer-countdown')).toHaveTextContent('02:05');
  });

  it('hides Live Updates settings on unsupported Android versions', async () => {
    restTimerStore.setState({ endsAt: now + 125000 });
    const view = await render(<RestTimerPanel />);

    expect(view.queryByRole('button', { name: 'Enable Live Updates' })).toBeNull();
  });

  it('opens the Android opt-in and hides the button after enabling Live Updates on resume', async () => {
    let onChange!: (state: AppStateStatus) => void;
    jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, callback) => {
      onChange = callback;

      return { remove: jest.fn() };
    });
    restTimerStore.setState({ endsAt: now + 125000 });
    jest
      .mocked(restTimerService.presentationStatus)
      .mockResolvedValue({ supported: true, enabled: false });
    const view = await render(<RestTimerPanel />);
    const button = await view.findByRole('button', { name: 'Enable Live Updates' });

    await fireEvent.press(button);
    expect(restTimerService.openLiveUpdatesSettings).toHaveBeenCalledTimes(1);
    jest
      .mocked(restTimerService.presentationStatus)
      .mockResolvedValue({ supported: true, enabled: true });
    await act(() => onChange('active'));

    await waitFor(() =>
      expect(view.queryByRole('button', { name: 'Enable Live Updates' })).toBeNull(),
    );
  });
});
