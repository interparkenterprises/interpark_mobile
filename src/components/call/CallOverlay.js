// src/components/call/CallOverlay.js
import React from 'react';
import { Modal, StatusBar, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { C, SPACE } from '../../theme';
import { Avatar } from '../chat/ChatUI';

const pad = (n) => String(n).padStart(2, '0');
const formatDuration = (s = 0) => `${pad(Math.floor(s / 60))}:${pad(s % 60)}`;

const statusText = (c) => {
  switch (c.phase) {
    case 'incoming':
      return 'Incoming call';
    case 'outgoing':
      return c.accepted ? 'Connecting…' : 'Calling…';
    case 'connecting':
      return 'Connecting…';
    case 'active':
      return formatDuration(c.seconds);
    case 'ended':
      return c.message || 'Call ended';
    default:
      return '';
  }
};

const RoundButton = ({ icon, label, onPress, bg, active, size = 64 }) => (
  <View style={styles.btnWrap}>
    <TouchableOpacity
      style={[
        styles.btn,
        { width: size, height: size, borderRadius: size / 2 },
        bg ? { backgroundColor: bg } : null,
        active && styles.btnActive,
      ]}
      onPress={onPress}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: !!active }}
    >
      <Ionicons name={icon} size={size * 0.42} color={active ? C.primaryDark : '#fff'} />
    </TouchableOpacity>
    <Text style={styles.btnLabel}>{label}</Text>
  </View>
);

export default function CallOverlay({ call, onAccept, onDecline, onHangUp, onMute, onSpeaker }) {
  const insets = useSafeAreaInsets();
  const visible = call.phase !== 'idle';
  const inCall = call.phase === 'active' || call.phase === 'connecting' || call.phase === 'outgoing';

  return (
    <Modal
      visible={visible}
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={() => {}} // the back button must not drop a live call by accident
    >
      <StatusBar barStyle="light-content" />
      <View
        style={[
          styles.screen,
          { paddingTop: insets.top + SPACE.xxl, paddingBottom: insets.bottom + SPACE.xxl },
        ]}
      >
        <View style={styles.top}>
          <Text style={styles.brand}>Interpark voice call</Text>
          <View style={styles.avatarRing}>
            <Avatar name={call.peerName} uri={call.peerAvatar} size={112} />
          </View>
          <Text style={styles.name} numberOfLines={1}>
            {call.peerName || call.peerRole || 'Contact'}
          </Text>
          {call.subtitle ? (
            <Text style={styles.subtitle} numberOfLines={1}>
              {call.subtitle}
            </Text>
          ) : null}
          <Text
            style={[styles.status, call.phase === 'ended' && styles.statusEnded]}
            accessibilityLiveRegion="polite"
          >
            {statusText(call)}
          </Text>
        </View>

        {call.phase === 'incoming' ? (
          <View style={styles.row}>
            <RoundButton icon="call" label="Decline" bg={C.danger} onPress={onDecline} size={72} />
            <RoundButton icon="call" label="Accept" bg={C.success} onPress={onAccept} size={72} />
          </View>
        ) : null}

        {inCall ? (
          <View style={styles.controls}>
            <View style={styles.row}>
              <RoundButton
                icon={call.muted ? 'mic-off' : 'mic'}
                label={call.muted ? 'Unmute' : 'Mute'}
                onPress={onMute}
                active={call.muted}
              />
              <RoundButton
                icon="volume-high"
                label="Speaker"
                onPress={onSpeaker}
                active={call.speaker}
              />
            </View>
            <RoundButton icon="call" label="End" bg={C.danger} onPress={onHangUp} size={72} />
          </View>
        ) : null}
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: C.primaryDark,
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACE.xl,
  },
  top: { alignItems: 'center', width: '100%' },
  brand: { fontSize: 13, fontWeight: '700', letterSpacing: 0.6, color: 'rgba(255,255,255,0.65)' },
  avatarRing: {
    marginTop: SPACE.xxl + 8,
    padding: 6,
    borderRadius: 70,
    borderWidth: 2,
    borderColor: 'rgba(255,255,255,0.25)',
  },
  name: { marginTop: SPACE.xl, fontSize: 26, fontWeight: '800', color: '#fff' },
  subtitle: { marginTop: 4, fontSize: 14, color: 'rgba(255,255,255,0.7)' },
  status: { marginTop: SPACE.md, fontSize: 17, fontWeight: '600', color: C.accent },
  statusEnded: { color: 'rgba(255,255,255,0.85)' },
  controls: { alignItems: 'center', gap: SPACE.xxl + 8, width: '100%' },
  row: { flexDirection: 'row', justifyContent: 'center', gap: 56 },
  btnWrap: { alignItems: 'center' },
  btn: { alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.16)' },
  btnActive: { backgroundColor: '#fff' },
  btnLabel: { marginTop: SPACE.sm, fontSize: 13, fontWeight: '600', color: 'rgba(255,255,255,0.85)' },
});
