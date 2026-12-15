import { createContext, useState, useContext, useEffect, useCallback } from 'react';
import * as SecureStore from 'expo-secure-store';
import api, { setAuthFailureHandler } from '../services/api';
import { queryClient } from '../services/queryClient';
import { registerForPushNotificationsAsync } from '../services/pushNotifications';
import { useResidentStore } from './useResidentStore';

const AuthContext = createContext();
const AUTH_TOKEN_KEY = 'auth_token';
const CACHED_USER_KEY = 'cached_auth_user';

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [sessionNotice, setSessionNotice] = useState('');
  const [promptEmailVerification, setPromptEmailVerification] = useState(false);

  const cacheUser = useCallback(async (nextUser) => {
    if (nextUser && !nextUser.offlineGuest) {
      await SecureStore.setItemAsync(CACHED_USER_KEY, JSON.stringify(nextUser));
    }
  }, []);

  const clearLocalSessionState = useCallback(async () => {
    await SecureStore.deleteItemAsync(AUTH_TOKEN_KEY);
    await SecureStore.deleteItemAsync(CACHED_USER_KEY);
    useResidentStore.getState().clearProfile();
    queryClient.clear();
    setPromptEmailVerification(false);
    setUser(null);
  }, []);

  const syncResidentProfile = useCallback((nextUser) => {
    if (nextUser?.role !== 'resident' || nextUser?.offlineGuest) return;
    const familyProfile = nextUser.family_profile || nextUser.familyProfile || nextUser.family || {};
    useResidentStore.getState().setProfileData(
      {
        id: familyProfile.id || nextUser.id,
        user_id: nextUser.id,
        family_profile_id: familyProfile.id || null,
        name: nextUser.name,
        barangay: familyProfile.barangay || 'Tetuan',
        headcount: familyProfile.headcount || 1,
        head_sex: familyProfile.head_sex ?? 'unspecified',
        male_count: Number(familyProfile.male_count ?? 0),
        female_count: Number(familyProfile.female_count ?? 0),
        pwd_count: Number(familyProfile.pwd_count ?? 0),
        senior_count: Number(familyProfile.senior_count ?? 0),
        infant_count: Number(familyProfile.infant_count ?? 0),
        pregnant_lactating_count: Number(familyProfile.pregnant_lactating_count ?? 0),
        contact_number: familyProfile.contact_number || '',
        transportation_mode: familyProfile.transportation_mode || 'pedestrian',
      },
      familyProfile.qr_code_hash || `hash_${nextUser.id}`
    );
  }, []);

  // Register global 401 / deactivated handler from Axios interceptor
  useEffect(() => {
    setAuthFailureHandler(async (reason) => {
      await clearLocalSessionState();
      if (reason) {
        setSessionNotice(reason);
      }
    });

    return () => {
      setAuthFailureHandler(null);
    };
  }, [clearLocalSessionState]);

  const checkToken = useCallback(async () => {
    const token = await SecureStore.getItemAsync(AUTH_TOKEN_KEY);
    if (!token) {
      setLoading(false);
      return;
    }

    try {
      const response = await api.get('/user');
      setUser(response.data);
      syncResidentProfile(response.data);
      await cacheUser(response.data);
    } catch (error) {
      const status = error.response?.status;
      const isDeactivated = status === 403 && error.response?.data?.code === 'account_deactivated';

      if (status === 401 || isDeactivated) {
        await clearLocalSessionState();
      } else {
        const cachedUser = await SecureStore.getItemAsync(CACHED_USER_KEY);
        if (cachedUser) {
          try {
            const cached = JSON.parse(cachedUser);
            setUser(cached);
            syncResidentProfile(cached);
            console.warn('Using cached user profile while offline.');
          } catch (_parseErr) {
            await SecureStore.deleteItemAsync(CACHED_USER_KEY);
            console.warn('Corrupted cached user profile cleared.');
          }
        } else {
          console.warn('User check unavailable and no cached profile exists:', error.message);
        }
      }
    } finally {
      setLoading(false);
    }
  }, [cacheUser, clearLocalSessionState, syncResidentProfile]);

  useEffect(() => {
    // Auth bootstrap restores external session state once on mount.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    checkToken();
  }, [checkToken]);

  // Register Expo Push Token only after real user authentication
  useEffect(() => {
    if (user?.id && !user?.offlineGuest) {
      registerForPushNotificationsAsync();
    }
  }, [user?.id, user?.offlineGuest]);

  const login = async (userData = null, options = {}) => {
    try {
      let nextUser = userData;
      if (!nextUser) {
        const response = await api.get('/user');
        nextUser = response.data;
      }
      setSessionNotice('');
      queryClient.clear();
      setPromptEmailVerification(Boolean(options.requireEmailVerification));
      setUser(nextUser);
      syncResidentProfile(nextUser);
      await cacheUser(nextUser);
      return true;
    } catch (error) {
      console.error('Login state sync failed:', error.message);
      return false;
    }
  };

  const loginWithCredentials = async (email, password) => {
    try {
      // Clear stale store/cache before switching accounts
      useResidentStore.getState().clearProfile();
      queryClient.clear();
      setSessionNotice('');

      const response = await api.post('/login', { email, password });
      const { access_token } = response.data;
      let nextUser = response.data.user;
      await SecureStore.setItemAsync(AUTH_TOKEN_KEY, access_token);

      if (nextUser?.role === 'resident' && !nextUser?.family_profile && !nextUser?.familyProfile) {
        try {
          const userRes = await api.get('/user');
          if (userRes?.data) {
            nextUser = userRes.data;
          }
        } catch (_err) {
          // Fallback to login user payload if /user fetch fails
        }
      }

      setPromptEmailVerification(false);
      setUser(nextUser);
      syncResidentProfile(nextUser);
      await cacheUser(nextUser);
      return { success: true, user: nextUser };
    } catch (error) {
      console.error('Credential login failed:', error.message);
      const status = error.response?.status;
      let message = error.response?.data?.message;
      if (!message) {
        if (!error.response) {
          message = 'Unable to reach server. Please check your internet connection and try again.';
        } else if (status === 429) {
          message = 'Too many login attempts. Please wait a minute and try again.';
        } else {
          message = 'Login failed. Please check your email and password.';
        }
      }
      return {
        success: false,
        message,
      };
    }
  };

  const refreshUser = useCallback(async () => {
    try {
      const response = await api.get('/user');
      setUser(response.data);
      syncResidentProfile(response.data);
      await cacheUser(response.data);
      return response.data;
    } catch (error) {
      console.warn('User refresh failed:', error.message);
      return null;
    }
  }, [cacheUser, syncResidentProfile]);

  const updateUser = useCallback(async (nextUser) => {
    if (!nextUser) return;
    setUser(nextUser);
    syncResidentProfile(nextUser);
    await cacheUser(nextUser);
  }, [cacheUser, syncResidentProfile]);

  const dismissEmailVerification = useCallback(() => {
    setPromptEmailVerification(false);
  }, []);

  const clearSessionNotice = useCallback(() => {
    setSessionNotice('');
  }, []);

  const enterOfflineGuestMode = () => {
    setSessionNotice('');
    setPromptEmailVerification(false);
    setUser({
      id: 'offline-guest',
      name: 'Offline Emergency Guest',
      role: 'resident',
      offlineGuest: true,
    });
  };

  const logout = async () => {
    try {
      if (user && !user.offlineGuest) {
        await api.post('/logout');
      }
    } catch (error) {
      console.warn('Backend logout failed:', error.message);
    } finally {
      setSessionNotice('');
      await clearLocalSessionState();
    }
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        login,
        loginWithCredentials,
        refreshUser,
        updateUser,
        enterOfflineGuestMode,
        logout,
        loading,
        sessionNotice,
        clearSessionNotice,
        promptEmailVerification,
        dismissEmailVerification,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};
