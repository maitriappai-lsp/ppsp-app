import React, { useState } from 'react';
import { View, Text, TouchableOpacity, Alert, Image } from 'react-native';
import { useAuth } from '../context/AuthContext';
import { useData } from '../data/store';
import LoginScreen from '../screens/LoginScreen';
import FacilitatorTabs from './FacilitatorTabs';
import AdminTabs from './AdminTabs';
import { colors, spacing } from '../theme';
import { isAdminRole } from '../utils/roles';
import { todayLocalYMD, nowHHMM } from '../utils/date';

function TopBar() {
  const { currentUser, logout } = useAuth();
  const { db, updateRecord } = useData();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      // If there's an open (not timed-out) attendance session for today,
      // close it automatically rather than leaving it dangling -- a
      // facilitator forgetting to tap "Mark time out" shouldn't leave an
      // incomplete record behind.
      const today = todayLocalYMD();
      const open = db.attendance?.find(
        (a) => a.facilitatorId === currentUser?.id && a.date === today && !a.timeOut && !a.overridden
      );
      if (open) {
        await updateRecord('attendance', open.id, { timeOut: nowHHMM() });
      }
    } catch (e) {
      // Don't block sign-out over this -- surface it, but still sign out.
      Alert.alert('Note', "Couldn't auto-complete today's open attendance session, but you're signed out.");
    } finally {
      setSigningOut(false);
      logout();
    }
  }

  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: spacing.lg,
        paddingTop: spacing.xl,
        paddingBottom: spacing.sm,
        backgroundColor: colors.card,
        borderBottomWidth: 1,
        borderBottomColor: colors.border,
      }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Image
          source={require('../../assets/logo.png')}
          style={{ width: 56, height: 20, marginRight: spacing.sm }}
          resizeMode="contain"
        />
        <View>
          <Text style={{ fontWeight: '700', color: colors.text }}>{currentUser?.name}</Text>
          <Text style={{ fontSize: 12, color: colors.primary, fontWeight: '700' }}>
            {currentUser?.role === 'Admin' ? 'Admin' : currentUser?.role === 'Programme Admin' ? 'Programme Admin' : currentUser?.role === 'Audit Facilitator' ? 'Audit Facilitator' : 'PPSP Resource'}
          </Text>
        </View>
      </View>
      <TouchableOpacity onPress={handleSignOut} disabled={signingOut}>
        <Text style={{ color: colors.textMuted, fontWeight: '600' }}>
          {signingOut ? 'Signing out...' : 'Sign out'}
        </Text>
      </TouchableOpacity>
    </View>
  );
}

export default function RootNavigator() {
  const { currentUser, authReady } = useAuth();

  if (!authReady) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ color: colors.textMuted }}>Loading…</Text>
      </View>
    );
  }

  if (!currentUser) return <LoginScreen />;

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <TopBar />
      <View style={{ flex: 1 }}>
        {isAdminRole(currentUser.role) ? <AdminTabs /> : <FacilitatorTabs />}
      </View>
    </View>
  );
}
