import { useEffect, useState } from 'react';
import { View } from 'react-native';
import * as Notifications from 'expo-notifications';
import NetInfo from '@react-native-community/netinfo';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AppNavigator from './src/navigation/AppNavigator';
import { AuthProvider } from './src/context/AuthContext';
import { ThemeProvider } from './src/context/ThemeContext';
import { ActiveSosProvider } from './src/context/ActiveSosContext';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryClient } from './src/services/queryClient';
import { getEcho, disconnectEcho } from './src/services/echo';
import { useResidentStore } from './src/context/useResidentStore';
import { ErrorBoundary } from './src/components/common/ErrorBoundary';
import NetworkStatusBar from './src/components/common/NetworkStatusBar';
import { flushOfflineSosQueue } from './src/services/offlineSosQueue';

// ─── Global notification handler — show alerts even when app is in foreground ───
try {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
} catch (e) {
  console.warn('[Notifications] Failed to set notification handler:', e);
}

function App() {
  const [isOffline, setIsOffline] = useState(false);

  useEffect(() => {
    // ── Network status listener ──
    const unsubscribeNetInfo = NetInfo.addEventListener(state => {
      setIsOffline(state.isConnected === false);
      if (state.isConnected === true) {
        flushOfflineSosQueue()
          .then(result => {
            if (result.sent > 0) {
              console.log(`[SOS] Transmitted ${result.sent} queued emergency request(s).`);
            }
          })
          .catch(error => console.warn('[SOS] Queue sync failed:', error.message));
      }
    });
    NetInfo.fetch().then(state => {
      if (state.isConnected === true) {
        flushOfflineSosQueue()
          .catch(error => console.warn('[SOS] Initial queue sync failed:', error.message));
      }
    });

    // ── Foreground notification tap listener ──
    const notificationListener = Notifications.addNotificationReceivedListener(notification => {
      console.log('[Push] Foreground notification received:', notification.request.content.title);
    });

    const responseListener = Notifications.addNotificationResponseReceivedListener(response => {
      // Future: deep-link to AlertHistoryScreen on tap
      console.log('[Push] Notification tapped:', response.notification.request.content.data);
    });

    // ─────────────────────────────────────────────────────────────────────
    // P1: Connect to Laravel Reverb WebSocket server and subscribe to the
    //     public 'map-updates' channel to receive real-time emergency events.
    // ─────────────────────────────────────────────────────────────────────
    const echo = getEcho();

    echo.channel('map-updates')

      // ── Emergency Alert Broadcast (from LGU Alerts panel) ──
      .listen('.emergency.alert', async (event) => {
        console.log('[Echo] Emergency alert received:', event.title);

        // 1. Add to Zustand alert history (AlertHistoryScreen reads from this)
        useResidentStore.getState().addAlert({
          type: event.severity === 'critical' ? 'evacuation' : 'info',
          title: event.title,
          message: event.message,
        });

        // 2. Schedule an immediate local Expo notification
        //    — appears in the phone status bar and wakes the screen
        await Notifications.scheduleNotificationAsync({
          content: {
            title: `🚨 ${event.title}`,
            body: event.message,
            sound: true,
            channelId: 'emergency',
            priority: Notifications.AndroidNotificationPriority.MAX,
            data: { type: 'emergency_alert', alertId: event.id },
          },
          trigger: null, // fire immediately
        });
      })

      // ── Hazard Created — invalidate the resident map cache immediately ──
      .listen('.hazard.created', () => {
        console.log('[Echo] New hazard created — refreshing map data.');
        queryClient.invalidateQueries({ queryKey: ['resident-map-data'] });
      })

      // ── Hazard Resolved — remove from map without waiting for poll ──
      .listen('.hazard.resolved', () => {
        console.log('[Echo] Hazard resolved — refreshing map data.');
        queryClient.invalidateQueries({ queryKey: ['resident-map-data'] });
      });

    // ─────────────────────────────────────────────────────────────────────
    // Staff-alerts channel: dispatch order notifications for lgu_staff/admin
    // This channel is public so it connects even before we know the role.
    // The mobile app filters relevant events in the UI.
    // ─────────────────────────────────────────────────────────────────────
    echo.channel('staff-alerts')
      .listen('.dispatch.order.created', async (event) => {
        console.log('[Echo] New dispatch order created:', event.shelter_name);

        // Refresh dispatch queue badge count immediately
        queryClient.invalidateQueries({ queryKey: ['dispatch-orders'] });

        // Push notification to staff device
        await Notifications.scheduleNotificationAsync({
          content: {
            title: '📦 New Dispatch Order',
            body: `Deliver ${event.item_count} item${event.item_count !== 1 ? 's' : ''} to ${event.shelter_name}`,
            sound: true,
            channelId: 'emergency',
            data: { type: 'dispatch_order', orderId: event.id },
          },
          trigger: null,
        });
      });

    // ── Delivery confirmed — refresh web inventory (for web) and queue (for mobile) ──
    echo.channel('map-updates')
      .listen('.dispatch.order.delivered', () => {
        queryClient.invalidateQueries({ queryKey: ['dispatch-orders'] });
        queryClient.invalidateQueries({ queryKey: ['staff-shelter-overview'] });
      });

    return () => {
      unsubscribeNetInfo();
      notificationListener.remove();
      responseListener.remove();
      // P1: Clean up WebSocket connection to avoid stale subscriptions on re-mount
      disconnectEcho();
    };
  }, []);

  return (
    <ErrorBoundary>
      <SafeAreaProvider style={{ flex: 1 }}>
        <QueryClientProvider client={queryClient}>
          <ThemeProvider>
            <AuthProvider>
              <ActiveSosProvider>
                <View style={{ flex: 1, backgroundColor: '#0f172a' }}>
                  <NetworkStatusBar isOffline={isOffline} />
                  <AppNavigator />
                </View>
              </ActiveSosProvider>
            </AuthProvider>
          </ThemeProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

export default App;
