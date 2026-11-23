// src/components/chat/ContactPanels.js
// ClientDetailsCard (owner side only) and ProfileSheet (both sides).
import React from 'react';
import {
  ActivityIndicator,
  Modal,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { C, R, SHADOW, SHADOW_SOFT, SPACE } from '../../theme';
import { Avatar } from './ChatUI';

const InfoRow = ({ icon, label, value, onPress, locked }) => (
  <TouchableOpacity
    style={styles.infoRow}
    onPress={onPress}
    disabled={!onPress}
    activeOpacity={0.7}
    accessibilityRole={onPress ? 'button' : undefined}
    accessibilityLabel={`${label}: ${value || 'not available'}`}
  >
    <View style={styles.infoIcon}>
      <Ionicons name={icon} size={18} color={C.primary} />
    </View>
    <View style={{ flex: 1 }}>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue} numberOfLines={1}>
        {value || 'Not available'}
      </Text>
    </View>
    {locked ? (
      <Ionicons name="lock-closed" size={16} color={C.muted} />
    ) : onPress ? (
      <Ionicons name="chevron-forward" size={18} color={C.muted} />
    ) : null}
  </TouchableOpacity>
);

const ContactAction = ({ icon, label, onPress, disabled }) => (
  <TouchableOpacity
    style={[styles.contactAction, disabled && styles.contactActionDisabled]}
    onPress={onPress}
    disabled={disabled}
    activeOpacity={0.8}
    accessibilityRole="button"
    accessibilityLabel={label}
    accessibilityState={{ disabled: !!disabled }}
  >
    <Ionicons name={icon} size={17} color={disabled ? C.muted : C.primary} />
    <Text style={[styles.contactActionText, disabled && { color: C.muted }]}>{label}</Text>
  </TouchableOpacity>
);

export const ClientDetailsCard = ({
  name,
  avatar,
  phone,
  email,
  loading,
  error,
  onRetry,
  expanded,
  onToggle,
  onAppCall,
  onCall,
  onWhatsApp,
  onEmail,
}) => (
  <View style={[styles.clientCard, SHADOW_SOFT]}>
    <TouchableOpacity
      style={styles.clientHeader}
      onPress={onToggle}
      activeOpacity={0.8}
      accessibilityRole="button"
      accessibilityLabel={expanded ? 'Hide client details' : 'Show client details'}
      accessibilityState={{ expanded }}
    >
      <Avatar name={name} uri={avatar} size={42} />
      <View style={{ flex: 1, marginLeft: SPACE.md }}>
        <Text style={styles.clientLabel}>CLIENT DETAILS</Text>
        <Text style={styles.clientName} numberOfLines={1}>
          {loading ? 'Loading…' : name}
        </Text>
      </View>
      <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={20} color={C.muted} />
    </TouchableOpacity>

    {expanded ? (
      <View style={styles.clientBody}>
        {loading ? (
          <View style={styles.clientLoading}>
            <ActivityIndicator size="small" color={C.primary} />
            <Text style={styles.clientLoadingText}>Loading client details…</Text>
          </View>
        ) : error && !phone && !email ? (
          <View style={styles.clientLoading}>
            <Ionicons name="alert-circle-outline" size={18} color={C.danger} />
            <Text style={[styles.clientLoadingText, { flex: 1, color: C.danger }]}>{error}</Text>
            <TouchableOpacity
              onPress={onRetry}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Retry loading client details"
            >
              <Text style={styles.retryLink}>Retry</Text>
            </TouchableOpacity>
          </View>
        ) : (
          <>
            <TouchableOpacity
              style={styles.clientRow}
              onPress={phone ? onCall : undefined}
              disabled={!phone}
              activeOpacity={0.7}
              accessibilityRole={phone ? 'button' : undefined}
              accessibilityLabel={`Phone: ${phone || 'not available'}`}
            >
              <Ionicons name="call-outline" size={17} color={C.primary} />
              <Text style={styles.clientRowText} numberOfLines={1}>
                {phone || 'Phone not available'}
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.clientRow}
              onPress={email ? onEmail : undefined}
              disabled={!email}
              activeOpacity={0.7}
              accessibilityRole={email ? 'button' : undefined}
              accessibilityLabel={`Email: ${email || 'not available'}`}
            >
              <Ionicons name="mail-outline" size={17} color={C.primary} />
              <Text style={styles.clientRowText} numberOfLines={1}>
                {email || 'Email not available'}
              </Text>
            </TouchableOpacity>

            <View style={styles.contactActions}>
              <ContactAction icon="call" label="App call" onPress={onAppCall} />
              <ContactAction icon="keypad" label="Phone" onPress={onCall} disabled={!phone} />
              <ContactAction
                icon="logo-whatsapp"
                label="WhatsApp"
                onPress={onWhatsApp}
                disabled={!phone}
              />
              <ContactAction icon="mail" label="Email" onPress={onEmail} disabled={!email} />
            </View>
          </>
        )}
      </View>
    ) : null}
  </View>
);

export const ProfileSheet = ({
  visible,
  onClose,
  name,
  avatar,
  phone,
  email,
  idLabel,
  idValue,
  roleLabel,
  phoneLocked,
  bottomInset,
  onAppCall,
  onCall,
  onWhatsApp,
  onEmail,
}) => (
  <Modal
    visible={visible}
    transparent
    animationType="slide"
    onRequestClose={onClose}
    statusBarTranslucent
    navigationBarTranslucent
  >
    <View style={styles.sheetOverlay}>
      <TouchableOpacity
        style={{ flex: 1 }}
        activeOpacity={1}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close profile"
      />
      <View
        style={[styles.sheet, SHADOW, { paddingBottom: Math.max(bottomInset, SPACE.lg) + SPACE.sm }]}
      >
        <View style={styles.sheetGrabber} />

        <View style={styles.sheetProfile}>
          <Avatar name={name} uri={avatar} size={72} />
          <Text style={styles.sheetName}>{name}</Text>
          <Text style={styles.sheetRole}>{roleLabel}</Text>
        </View>

        <View style={styles.sheetActions}>
          <TouchableOpacity
            style={styles.sheetPrimary}
            onPress={onAppCall}
            activeOpacity={0.85}
            accessibilityRole="button"
            accessibilityLabel={`Call ${name} in the app`}
          >
            <Ionicons name="call" size={18} color="#fff" />
            <Text style={styles.sheetPrimaryText}>Call in app</Text>
          </TouchableOpacity>
          {phone ? (
            <>
              <TouchableOpacity
                style={styles.sheetSecondary}
                onPress={onCall}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`Phone ${name}`}
              >
                <Ionicons name="keypad" size={17} color={C.primary} />
                <Text style={styles.sheetSecondaryText}>Phone</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.sheetSecondary}
                onPress={onWhatsApp}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityLabel={`WhatsApp ${name}`}
              >
                <Ionicons name="logo-whatsapp" size={17} color={C.primary} />
                <Text style={styles.sheetSecondaryText}>WhatsApp</Text>
              </TouchableOpacity>
            </>
          ) : null}
        </View>

        <ScrollView style={{ maxHeight: 280 }} showsVerticalScrollIndicator={false}>
          <View style={styles.infoList}>
            <InfoRow
              icon="call-outline"
              label="Phone"
              value={phoneLocked ? 'Subscribe to view' : phone}
              locked={phoneLocked}
              onPress={phone ? onCall : undefined}
            />
            <InfoRow
              icon="mail-outline"
              label="Email"
              value={email}
              onPress={email ? onEmail : undefined}
            />
            <InfoRow icon="id-card-outline" label={idLabel} value={idValue} />
          </View>
        </ScrollView>

        <TouchableOpacity
          style={styles.sheetClose}
          onPress={onClose}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel="Close"
        >
          <Text style={styles.sheetCloseText}>Close</Text>
        </TouchableOpacity>
      </View>
    </View>
  </Modal>
);

const styles = StyleSheet.create({
  /* Client details card */
  clientCard: {
    marginHorizontal: SPACE.md,
    marginTop: SPACE.md,
    backgroundColor: C.surface,
    borderRadius: R.md,
    borderWidth: 1,
    borderColor: C.line,
    overflow: 'hidden',
  },
  clientHeader: { flexDirection: 'row', alignItems: 'center', padding: SPACE.md },
  clientLabel: { fontSize: 10.5, fontWeight: '800', letterSpacing: 0.6, color: C.muted },
  clientName: { marginTop: 2, fontSize: 15.5, fontWeight: '700', lineHeight: 21, color: C.ink },
  clientBody: {
    paddingHorizontal: SPACE.md,
    paddingBottom: SPACE.md,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  clientLoading: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm, paddingTop: SPACE.md },
  clientLoadingText: { fontSize: 13, color: C.muted },
  retryLink: { fontSize: 13, fontWeight: '800', color: C.primary },
  clientRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm + 2, paddingTop: SPACE.md },
  clientRowText: { flex: 1, fontSize: 14, fontWeight: '600', color: C.ink },
  contactActions: { flexDirection: 'row', gap: SPACE.sm, marginTop: SPACE.md + 2 },
  contactAction: {
    flex: 1,
    height: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: R.md,
    backgroundColor: C.primarySoft,
  },
  contactActionDisabled: { backgroundColor: C.bg },
  contactActionText: { fontSize: 12.5, fontWeight: '700', color: C.primary },

  /* Profile sheet (bottom padding is set at render time from the safe-area inset) */
  sheetOverlay: { flex: 1, backgroundColor: C.overlay, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: C.surface,
    borderTopLeftRadius: R.xl,
    borderTopRightRadius: R.xl,
    paddingHorizontal: SPACE.xl,
    paddingTop: SPACE.md,
  },
  sheetGrabber: {
    alignSelf: 'center',
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: C.line,
    marginBottom: SPACE.lg,
  },
  sheetProfile: { alignItems: 'center' },
  sheetName: { marginTop: SPACE.md, fontSize: 20, fontWeight: '800', lineHeight: 28, color: C.ink },
  sheetRole: { marginTop: 2, fontSize: 13, color: C.muted },
  sheetActions: { flexDirection: 'row', gap: SPACE.sm + 2, marginTop: SPACE.lg + 2 },
  sheetPrimary: {
    flex: 1,
    height: 46,
    borderRadius: R.md,
    backgroundColor: C.primary,
    flexDirection: 'row',
    gap: SPACE.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetPrimaryText: { color: '#fff', fontSize: 14, fontWeight: '700' },
  sheetSecondary: {
    flex: 1,
    height: 46,
    borderRadius: R.md,
    backgroundColor: C.primarySoft,
    flexDirection: 'row',
    gap: SPACE.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetSecondaryText: { color: C.primary, fontSize: 14, fontWeight: '700' },
  infoList: {
    marginTop: SPACE.lg + 2,
    borderRadius: R.md,
    borderWidth: 1,
    borderColor: C.line,
    overflow: 'hidden',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.md + 2,
    paddingVertical: SPACE.md - 2,
    backgroundColor: C.surface,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: C.line,
  },
  infoIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  infoLabel: { fontSize: 12, color: C.muted, fontWeight: '600' },
  infoValue: { marginTop: 2, fontSize: 14.5, color: C.ink, fontWeight: '600' },
  sheetClose: {
    marginTop: SPACE.lg,
    height: 50,
    borderRadius: R.md,
    backgroundColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sheetCloseText: { fontSize: 14.5, fontWeight: '700', color: C.body },
});