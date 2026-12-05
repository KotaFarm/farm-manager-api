import AsyncStorage from '@react-native-async-storage/async-storage';
import { renderHook, waitFor } from '@testing-library/react-native';
import { ApiError, api } from '../../src/lib/api';
import { useCropInsights } from '../../src/lib/useCropInsights';
import { ownerFarm, ownerState } from '../mocks/owner';

jest.mock('../../src/lib/owner', () => require('../mocks/owner'));
jest.mock('../../src/lib/api', () => ({ ...jest.requireActual('../../src/lib/api'), api: { farmReview: jest.fn() } }));
const mockApi = api as unknown as { farmReview: jest.Mock };

const crop = (cropId: string, line: string) => ({ cropId, name: cropId, verdict: 'keep', line, detail: '' });

beforeEach(async () => {
  await AsyncStorage.clear();
  mockApi.farmReview.mockReset();
  ownerState.token.mockReset().mockResolvedValue('gtok');
  ownerState.farm = ownerFarm;
});

test('one line per crop from the latest review, skipping empty ones', async () => {
  mockApi.farmReview.mockResolvedValue({ on: true, review: { createdAt: '', headline: '', crops: [crop('5', 'Best month Nov'), crop('6', '')] } });
  const { result } = await renderHook(() => useCropInsights());
  await waitFor(() => expect(result.current).toEqual({ 5: 'Best month Nov' }));
  expect(mockApi.farmReview).toHaveBeenCalledWith('gtok', 'f1');
});

test('nothing before the first review, and the saved copy stays when the read fails', async () => {
  mockApi.farmReview.mockResolvedValueOnce({ on: true, review: null });
  const first = await renderHook(() => useCropInsights());
  await waitFor(() => expect(mockApi.farmReview).toHaveBeenCalledTimes(1));
  expect(first.result.current).toEqual({});
  first.unmount();

  await AsyncStorage.setItem('farmwork.read.review.f1', JSON.stringify({ 5: 'Saved line' }));
  mockApi.farmReview.mockRejectedValueOnce(new ApiError('No internet connection', 0));
  const { result } = await renderHook(() => useCropInsights());
  await waitFor(() => expect(mockApi.farmReview).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(result.current).toEqual({ 5: 'Saved line' }));
});

test('only Owners and Managers: no read for a Viewer or while signed out', async () => {
  ownerState.farm = { ...ownerFarm, role: 'viewer', permissions: ['field:read', 'sales:read'] };
  const viewer = await renderHook(() => useCropInsights());
  expect(viewer.result.current).toEqual({});
  ownerState.farm = null;
  await renderHook(() => useCropInsights());
  expect(mockApi.farmReview).not.toHaveBeenCalled();
});
