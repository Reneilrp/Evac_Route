import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import Constants from 'expo-constants';
import api from './api';

/**
 * Requests push notification permission, retrieves the Expo Push Token,
 * and registers it with the backend for the currently authenticated user.
 * Failure is non-fatal — real-time WebSocket delivery still works independently.
 */
export async function registerForPushNotificationsAsync() {
  try {
    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('emergency', {
        name: 'Emergency Alerts',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 300, 100, 300, 100, 300],
        lightColor: '#EF4444',
        sound: true,
      });
    }

    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      console.warn('[Push] Permission denied — push notifications unavailable.');
      return null;
    }

    const projectId =
      Constants.expoConfig?.extra?.eas?.projectId ??
      Constants.easConfig?.projectId;

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });
    await api.post('/user/push-token', { push_token: token });
    console.log('[Push] Token registered with backend successfully.');
    return token;
  } catch (error) {
    console.warn('[Push] Token registration or permission request failed:', error?.message || error);
    return null;
  }
}
