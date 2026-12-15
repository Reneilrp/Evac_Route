import AsyncStorage from '@react-native-async-storage/async-storage';
import api from './api';
import {
  OFFLINE_SOS_QUEUE_KEY,
  enqueueOfflineSosItem,
  getOfflineSosQueueLength,
  flushOfflineSosItems,
} from '../utils/offlineSosQueueCore';

export { OFFLINE_SOS_QUEUE_KEY };

let flushPromise = null;
const enqueueListeners = new Set();

export function subscribeOfflineSosEnqueued(listener) {
  enqueueListeners.add(listener);
  return () => enqueueListeners.delete(listener);
}

export async function enqueueOfflineSos(payload) {
  const result = await enqueueOfflineSosItem(payload, AsyncStorage);
  enqueueListeners.forEach((fn) => {
    try {
      fn(result.count);
    } catch {
      // Ignore subscriber errors
    }
  });
  return result;
}

export async function getOfflineSosCount() {
  return getOfflineSosQueueLength(AsyncStorage);
}

export function flushOfflineSosQueue() {
  if (!flushPromise) {
    flushPromise = flushOfflineSosItems(AsyncStorage, (payload) =>
      api.post('/rescue/sos', payload)
    ).finally(() => {
      flushPromise = null;
    });
  }
  return flushPromise;
}
