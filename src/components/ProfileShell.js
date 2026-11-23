// src/components/ProfileShell.js
//
// Shared chrome AND building blocks for Profile (clients) and AgentProfile
// (agents / landlords). Everything here uses the same design language as
// PropertiesList.js:
//   - light page (C.bg) behind a translucent status bar, dark icons
//   - round white icon buttons (back, messages, settings) with soft shadow
//   - rounded cards: radius R.lg, hairline border, SHADOW_SOFT, 20px side gutter
//   - white bottom tab bar with rounded top, active tab = brand teal,
//     optional round "+" centre button, hides on scroll down
//   - same settings dropdown (tinted icon bubbles, SETTINGS label, footer)
//
// Exports kept from the previous version: C, R, SPACE, SERIF, TYPE,
// SUPPORT_EMAIL, prettyPhone, afterModalClose, useSingleChrome, CountBadge,
// Tag, SkeletonProfile, Block, Button, DetailRow, Field, ActionRow,
// TitlePill, ProfileShell, styles.
// New exports: IdentityCard, ModeCard, MenuList, PromoBanner.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Image,
  Keyboard,
  Modal,
  Platform,
  RefreshControl,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { safeText, useGoHome } from './ProfileKit';

/* ---------------------------------------------------------------------------
 * DESIGN TOKENS (identical to PropertiesList.js)
 * ------------------------------------------------------------------------- */

export const C = {
  primary: '#1B7089',
  primaryDark: '#0F5567',
  primarySoft: '#E3F1F4',
  accent: '#25D1E3',
  gold: '#C8972E',
  goldDark: '#9A6B0F',
  goldSoft: '#FBF3DF',
  info: '#2563EB',
  infoSoft: '#E8F0FE',
  bg: '#F4F8F9',
  surface: '#FFFFFF',
  ink: '#102A32',
  body: '#456069',
  muted: '#6B8590',
  line: '#E4EDEF',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
  success: '#12805C',
  successSoft: '#E4F6EF',
  whatsapp: '#128C7E',
  whatsappSoft: '#E4F6F3',
  overlay: 'rgba(10,45,54,0.55)',
};

export const R = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 };
export const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 };
export const SERIF = Platform.select({ ios: 'Georgia', android: 'serif', default: undefined });

export const TYPE = {
  display: { fontSize: 26, fontWeight: '800', lineHeight: 32, letterSpacing: 0.2 },
  h1: { fontSize: 22, fontWeight: '800', lineHeight: 28, letterSpacing: 0.1 },
  h2: { fontSize: 18, fontWeight: '800', lineHeight: 24 },
  h3: { fontSize: 15.5, fontWeight: '700', lineHeight: 21 },
  body: { fontSize: 14.5, fontWeight: '400', lineHeight: 21 },
  caption: { fontSize: 12.5, fontWeight: '600', lineHeight: 17 },
  label: { fontSize: 11.5, fontWeight: '700', lineHeight: 15, letterSpacing: 0.3 },
};

const SHADOW = Platform.select({
  ios: { shadowColor: '#0B2530', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.1, shadowRadius: 18 },
  android: { elevation: 4, shadowColor: '#0B2530' },
});

const SHADOW_SOFT = Platform.select({
  ios: { shadowColor: '#0B2530', shadowOffset: { width: 0, height: 3 }, shadowOpacity: 0.08, shadowRadius: 8 },
  android: { elevation: 2, shadowColor: '#0B2530' },
});

export const SUPPORT_EMAIL = 'support@interparkenterprises.co.ke';

/* Same metrics as PropertiesList. */
const LIST_PADDING = 20;
const CARD_GAP = 12;
const TAB_ITEM_HEIGHT = 56;
const TAB_TOP_PAD = 8;
const TAB_PLUS_SIZE = 46;
const SCROLL_DELTA = 4;
const SCROLL_TOP_ZONE = 24;
const TAB_ANIM_MS = 220;

/* ---------------------------------------------------------------------------
 * HELPERS
 * ------------------------------------------------------------------------- */

/** +254712345678 -> +254 712 345 678 (anything else is returned as typed). */
export const prettyPhone = (value) => {
  const raw = safeText(value).replace(/[^\d+]/g, '');
  const m = raw.match(/^\+?254(\d{3})(\d{3})(\d{3})$/);
  return m ? `+254 ${m[1]} ${m[2]} ${m[3]}` : safeText(value);
};

/** Runs fn after the settings modal has finished closing (iOS drops alerts otherwise). */
export const afterModalClose = (fn) => {
  if (Platform.OS === 'ios') setTimeout(fn, 260);
  else fn();
};

/**
 * Keeps a single set of navigation on screen: hides any header / bottom tab
 * bar supplied by this screen's navigators while focused, restores the tab
 * bar on blur. Also set `headerShown: false` on the route in your navigator.
 */
export function useSingleChrome() {
  const navigation = useNavigation();

  useFocusEffect(
    useCallback(() => {
      const navs = [];
      let cur = navigation;
      while (cur) {
        navs.push(cur);
        cur = cur.getParent?.();
      }

      navs.forEach((nav) => {
        try {
          nav.setOptions?.({ headerShown: false, tabBarStyle: { display: 'none' }, tabBarVisible: false });
        } catch {
          /* navigator does not support these options */
        }
      });

      return () => {
        navs.slice(1).forEach((nav) => {
          try {
            nav.setOptions?.({ tabBarStyle: undefined, tabBarVisible: undefined });
          } catch {
            /* ignore */
          }
        });
      };
    }, [navigation])
  );
}

/* ---------------------------------------------------------------------------
 * SMALL UI PIECES
 * ------------------------------------------------------------------------- */

export const CountBadge = ({ count, style }) =>
  count > 0 ? (
    <View style={[styles.countBadge, style]} pointerEvents="none">
      <Text style={styles.countBadgeText}>{count > 99 ? '99+' : count}</Text>
    </View>
  ) : null;

export const Tag = ({ icon, label, tone = 'neutral' }) => {
  const tones = {
    neutral: { bg: C.primarySoft, fg: C.primary },
    success: { bg: C.successSoft, fg: C.success },
    warning: { bg: C.goldSoft, fg: C.goldDark },
  };
  const t = tones[tone] || tones.neutral;
  return (
    <View style={[styles.tag, { backgroundColor: t.bg }]}>
      {icon ? <Ionicons name={icon} size={12} color={t.fg} /> : null}
      <Text style={[styles.tagText, { color: t.fg }]}>{label}</Text>
    </View>
  );
};

const Shimmer = ({ style }) => {
  const pulse = useRef(new Animated.Value(0.35)).current;

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.85, duration: 650, useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0.35, duration: 650, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);

  return <Animated.View style={[styles.shimmerBlock, style, { opacity: pulse }]} />;
};

export const SkeletonProfile = () => (
  <>
    <View style={{ alignItems: 'center', paddingVertical: SPACE.xl }}>
      <Shimmer style={{ width: 108, height: 108, borderRadius: 54 }} />
      <Shimmer style={{ width: 160, height: 20, marginTop: SPACE.lg }} />
      <Shimmer style={{ width: 110, height: 14, marginTop: SPACE.sm }} />
    </View>
    <Shimmer style={{ height: 150, borderRadius: R.lg, marginBottom: CARD_GAP }} />
    <Shimmer style={{ height: 224, borderRadius: R.lg }} />
  </>
);

/** Rounded white card section (same recipe as the property cards). */
export const Block = ({ icon, title, hint, right, children, style }) => (
  <View style={[styles.block, SHADOW_SOFT, style]}>
    <View style={styles.blockHeader}>
      {icon ? (
        <View style={styles.blockIcon}>
          <Ionicons name={icon} size={19} color={C.primary} />
        </View>
      ) : null}
      <View style={{ flex: 1, marginLeft: icon ? SPACE.md : 0 }}>
        <Text style={styles.blockTitle} numberOfLines={1}>
          {title}
        </Text>
        {hint ? <Text style={styles.blockHint}>{hint}</Text> : null}
      </View>
      {right}
    </View>
    {children ? <View style={styles.blockBody}>{children}</View> : null}
  </View>
);

export const Button = ({ icon, label, busyLabel, busy, onPress, disabled, variant = 'primary' }) => {
  const primary = variant === 'primary';
  return (
    <TouchableOpacity
      style={[primary ? styles.btnPrimary : styles.btnSecondary, (disabled || busy) && { opacity: 0.6 }]}
      onPress={onPress}
      disabled={disabled || busy}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!(disabled || busy), busy: !!busy }}
    >
      {busy ? (
        <ActivityIndicator size="small" color={primary ? '#fff' : C.primary} />
      ) : icon ? (
        <Ionicons name={icon} size={18} color={primary ? '#fff' : C.primary} />
      ) : null}
      <Text style={primary ? styles.btnPrimaryText : styles.btnSecondaryText}>
        {busy && busyLabel ? busyLabel : label}
      </Text>
    </TouchableOpacity>
  );
};

export const DetailRow = ({ icon, label, value, badge, locked, last }) => (
  <View
    style={[styles.detailRow, !last && styles.rowDivider]}
    accessible
    accessibilityLabel={`${label}: ${safeText(value) || 'Not added yet'}`}
  >
    <View style={styles.detailIcon}>
      <Ionicons name={icon} size={16} color={C.primary} />
    </View>
    <View style={{ flex: 1 }}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={[styles.detailValue, !safeText(value) && styles.detailValueEmpty]} numberOfLines={1}>
        {safeText(value) || 'Not added yet'}
      </Text>
    </View>
    {locked ? <Ionicons name="lock-closed" size={14} color={C.muted} /> : null}
    {badge}
  </View>
);

export const Field = ({ label, icon, error, note, locked, ...input }) => (
  <View style={{ marginBottom: SPACE.lg }}>
    <Text style={styles.fieldLabel}>{label}</Text>
    <View style={[styles.fieldBox, !!error && styles.fieldBoxError, locked && styles.fieldBoxLocked]}>
      <Ionicons name={icon} size={17} color={error ? C.danger : C.muted} />
      <TextInput
        style={[styles.fieldInput, locked && { color: C.muted }]}
        placeholderTextColor={C.muted}
        autoCorrect={false}
        editable={!locked}
        accessibilityLabel={label}
        {...input}
      />
      {locked ? <Ionicons name="lock-closed" size={15} color={C.muted} /> : null}
    </View>
    {error ? (
      <Text style={styles.fieldError} accessibilityLiveRegion="polite">
        {error}
      </Text>
    ) : note ? (
      <Text style={styles.fieldNote}>{note}</Text>
    ) : null}
  </View>
);

export const ActionRow = ({ icon, label, onPress, disabled, loading, danger, last }) => (
  <TouchableOpacity
    style={[styles.actionRow, !last && styles.rowDivider, disabled && { opacity: 0.6 }]}
    onPress={onPress}
    disabled={disabled}
    activeOpacity={0.75}
    accessibilityRole="button"
    accessibilityLabel={label}
  >
    <View style={[styles.detailIcon, danger && { backgroundColor: C.dangerSoft }]}>
      {loading ? (
        <ActivityIndicator size="small" color={C.danger} />
      ) : (
        <Ionicons name={icon} size={16} color={danger ? C.danger : C.primary} />
      )}
    </View>
    <Text style={[styles.actionRowText, danger && { color: C.danger }]}>{label}</Text>
    <Ionicons name="chevron-forward" size={17} color={C.muted} />
  </TouchableOpacity>
);

/** Pill button (e.g. "Edit"). */
export const TitlePill = ({ icon, label, onPress, a11y }) => (
  <TouchableOpacity
    style={[styles.pill, SHADOW_SOFT]}
    onPress={onPress}
    activeOpacity={0.8}
    accessibilityRole="button"
    accessibilityLabel={a11y || label}
  >
    <Ionicons name={icon} size={15} color={C.primary} />
    <Text style={styles.pillText}>{label}</Text>
  </TouchableOpacity>
);

/* ---------------------------------------------------------------------------
 * PROFILE BUILDING BLOCKS (shared so both profiles look identical)
 * ------------------------------------------------------------------------- */

/**
 * Centered avatar + name + role pill + one sub line (location or email).
 *   onPickAvatar -> opens the photo picker (camera badge)
 */
export const IdentityCard = ({
  avatar,
  initial,
  uploading,
  onPickAvatar,
  name,
  verified,
  roleLabel,
  roleIcon,
  subIcon,
  subText,
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [avatar]);

  return (
    <View style={styles.identity}>
      <TouchableOpacity
        style={styles.avatarWrap}
        onPress={onPickAvatar}
        disabled={uploading}
        activeOpacity={0.85}
        accessibilityRole="button"
        accessibilityLabel="Change profile photo"
      >
        <View style={[styles.avatarRing, SHADOW_SOFT]}>
          {avatar && !failed ? (
            <Image
              source={{ uri: avatar }}
              style={styles.avatarImage}
              onError={() => setFailed(true)}
              accessibilityIgnoresInvertColors
            />
          ) : (
            <View style={[styles.avatarImage, styles.avatarFallback]}>
              <Text style={styles.avatarInitial}>{initial}</Text>
            </View>
          )}
          {uploading ? (
            <View style={styles.avatarBusy}>
              <ActivityIndicator color="#fff" />
            </View>
          ) : null}
        </View>
        <View style={styles.avatarCamera}>
          <Ionicons name="camera" size={14} color="#fff" />
        </View>
      </TouchableOpacity>

      <View style={styles.nameRow}>
        <Text style={styles.name} numberOfLines={1}>
          {name || 'Your name'}
        </Text>
        {verified ? <Ionicons name="checkmark-circle" size={18} color={C.info} style={{ marginLeft: 6 }} /> : null}
      </View>

      {roleLabel ? (
        <View style={styles.rolePill}>
          {roleIcon ? <Ionicons name={roleIcon} size={13} color={C.primary} /> : null}
          <Text style={styles.rolePillText}>{roleLabel}</Text>
        </View>
      ) : null}

      {subText ? (
        <View style={styles.subRow}>
          {subIcon ? <Ionicons name={subIcon} size={14} color={C.muted} /> : null}
          <Text style={styles.subText} numberOfLines={1}>
            {subText}
          </Text>
        </View>
      ) : null}
    </View>
  );
};

/**
 * "Your mode" segmented card. options: [{ key, label, icon, active, onPress, a11y }]
 * `loading` keeps the card height stable while the role is unknown.
 */
export const ModeCard = ({ options, hint, hintIcon, loading }) => (
  <View style={[styles.modeCard, SHADOW_SOFT]}>
    <Text style={styles.modeTitle}>YOUR MODE</Text>

    {loading ? (
      <View style={[styles.segment, { height: 64 }]} />
    ) : (
      <View style={styles.segment}>
        {options.map((o) =>
          o.active ? (
            <View
              key={o.key}
              style={[styles.segBtn, styles.segActive]}
              accessible
              accessibilityRole="button"
              accessibilityState={{ selected: true }}
              accessibilityLabel={o.a11y || `${o.label}, selected`}
            >
              <Ionicons name={o.icon} size={20} color="#fff" />
              <Text style={[styles.segText, styles.segTextActive]}>{o.label}</Text>
            </View>
          ) : (
            <TouchableOpacity
              key={o.key}
              style={styles.segBtn}
              onPress={o.onPress}
              activeOpacity={0.85}
              accessibilityRole="button"
              accessibilityLabel={o.a11y || o.label}
            >
              <Ionicons name={o.icon} size={20} color={C.ink} />
              <Text style={styles.segText}>{o.label}</Text>
            </TouchableOpacity>
          )
        )}
      </View>
    )}

    {hint ? (
      <View style={styles.modeHint}>
        <View style={styles.modeHintIcon}>
          <Ionicons name={hintIcon || 'home-outline'} size={20} color={C.primary} />
        </View>
        <Text style={styles.modeHintText}>{hint}</Text>
      </View>
    ) : null}
  </View>
);

/**
 * Menu card. rows: [{ key, icon, label, onPress, badge?, chevron?, color?, soft? }]
 * Icon bubbles use the same role colours as the settings dropdown.
 */
export const MenuList = ({ rows }) => (
  <View style={[styles.menuShadow, SHADOW_SOFT]}>
    <View style={styles.menu}>
      {rows.map((r, i) => (
        <TouchableOpacity
          key={r.key}
          style={[styles.menuRow, i > 0 && styles.menuDivider]}
          onPress={r.onPress}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel={r.badge > 0 ? `${r.label}, ${r.badge} unread` : r.label}
        >
          <View style={[styles.menuIcon, { backgroundColor: r.soft || C.primarySoft }]}>
            <Ionicons name={r.icon} size={19} color={r.color || C.primary} />
          </View>
          <Text style={styles.menuLabel}>{r.label}</Text>
          {r.badge > 0 ? (
            <View style={styles.countBadgeInline}>
              <Text style={styles.countBadgeText}>{r.badge > 99 ? '99+' : r.badge}</Text>
            </View>
          ) : null}
          <Ionicons name={r.chevron || 'chevron-forward'} size={18} color={C.muted} />
        </TouchableOpacity>
      ))}
    </View>
  </View>
);

/** Dark brand banner with arrow button (same look as PropertiesList's HeroBanner). */
export const PromoBanner = ({ title, text, onPress, a11y }) => (
  <TouchableOpacity
    style={[styles.promo, SHADOW_SOFT]}
    onPress={onPress}
    activeOpacity={0.92}
    accessibilityRole="button"
    accessibilityLabel={a11y || title}
  >
    <View style={styles.promoClip}>
      <View style={styles.promoText}>
        <Text style={styles.promoTitle}>{title}</Text>
        <Text style={styles.promoSub}>{text}</Text>
      </View>
      <View style={styles.promoArrow}>
        <Ionicons name="arrow-forward" size={18} color={C.primary} />
      </View>
    </View>
  </TouchableOpacity>
);

/* ---------------------------------------------------------------------------
 * SETTINGS DROPDOWN
 * ------------------------------------------------------------------------- */

const SettingsDropdown = ({ visible, onClose, items, footerLabel }) => {
  const insets = useSafeAreaInsets();

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <TouchableOpacity
        style={styles.settingsOverlay}
        activeOpacity={1}
        onPress={onClose}
        accessibilityRole="button"
        accessibilityLabel="Close settings"
      >
        <View
          style={[styles.settingsAnchor, { paddingTop: insets.top + SPACE.xxxl + SPACE.md }]}
          pointerEvents="box-none"
        >
          <TouchableOpacity activeOpacity={1} style={[styles.settingsPanel, SHADOW]}>
            <Text style={styles.settingsPanelTitle}>SETTINGS</Text>

            {items.map((it) => (
              <TouchableOpacity
                key={it.key}
                style={[styles.settingsItem, it.disabled && styles.settingsItemDisabled]}
                onPress={() => {
                  onClose();
                  afterModalClose(() => it.onPress?.());
                }}
                activeOpacity={0.75}
                disabled={it.disabled}
                accessibilityRole="button"
                accessibilityState={{ disabled: !!it.disabled }}
                accessibilityLabel={it.a11y || it.label}
              >
                <View style={[styles.settingsIconWrap, { backgroundColor: it.disabled ? C.bg : it.soft }]}>
                  <Ionicons name={it.icon} size={17} color={it.disabled ? C.muted : it.color} />
                </View>
                <Text style={[styles.settingsItemText, it.disabled && { color: C.muted }]}>{it.label}</Text>
                {it.badge > 0 ? (
                  <View style={styles.countBadgeInline}>
                    <Text style={styles.countBadgeText}>{it.badge > 99 ? '99+' : it.badge}</Text>
                  </View>
                ) : null}
              </TouchableOpacity>
            ))}

            <View style={styles.settingsDivider} />
            <Text style={styles.settingsFooterText}>{footerLabel}</Text>
          </TouchableOpacity>
        </View>
      </TouchableOpacity>
    </Modal>
  );
};

/* ---------------------------------------------------------------------------
 * SHELL: header + scroll area + bottom tabs + settings
 *
 * tabs: [{ key, label, icon, iconOff, onPress, center?, badge? }]
 *       center: true renders the round "+" button.
 * ------------------------------------------------------------------------- */

export function ProfileShell({
  title,
  subtitle,
  headerAction,
  tabs,
  activeKey,
  settingsItems,
  settingsFooter,
  unread = 0,
  onOpenMessages,
  onBack,
  refreshing,
  onRefresh,
  overlay,
  children,
}) {
  useSingleChrome();

  const insets = useSafeAreaInsets();
  const goHome = useGoHome();
  const scrollRef = useRef(null);
  const [settingsOpen, setSettingsOpen] = useState(false);

  /* Tab bar sizing + Android keyboard */
  const tabBarHeight = TAB_TOP_PAD + TAB_ITEM_HEIGHT + Math.max(insets.bottom, SPACE.sm);
  const listBottomPad = SPACE.xxxl + tabBarHeight;
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'android') return undefined;
    const showSub = Keyboard.addListener('keyboardDidShow', () => setKeyboardVisible(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  /* Auto-hide tab bar on scroll */
  const tabHidden = useRef(new Animated.Value(0)).current;
  const tabsHiddenRef = useRef(false);
  const lastScrollY = useRef(0);

  const tabBarTranslateY = tabHidden.interpolate({ inputRange: [0, 1], outputRange: [0, tabBarHeight] });

  const setTabsHidden = useCallback(
    (hidden) => {
      if (tabsHiddenRef.current === hidden) return;
      tabsHiddenRef.current = hidden;
      Animated.timing(tabHidden, {
        toValue: hidden ? 1 : 0,
        duration: TAB_ANIM_MS,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }).start();
    },
    [tabHidden]
  );

  const handleScroll = useCallback(
    (e) => {
      const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
      const y = contentOffset.y;
      const maxY = contentSize.height - layoutMeasurement.height;
      const delta = y - lastScrollY.current;
      lastScrollY.current = y;

      if (maxY <= 0 || y <= SCROLL_TOP_ZONE) {
        setTabsHidden(false);
        return;
      }
      if (y > maxY) return; // bottom overscroll bounce
      if (Math.abs(delta) < SCROLL_DELTA) return;
      setTabsHidden(delta > 0);
    },
    [setTabsHidden]
  );

  const scrollToTop = useCallback(() => {
    scrollRef.current?.scrollTo?.({ y: 0, animated: true });
    setTabsHidden(false);
  }, [setTabsHidden]);

  return (
    <View style={styles.container}>
      {/* Light screen, dark status-bar icons, page colour behind the clock. */}
      <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />

      {/* Header: back, title, messages, settings */}
      <View style={[styles.header, { paddingTop: insets.top + SPACE.md }]}>
        <TouchableOpacity
          style={[styles.roundBtn, SHADOW_SOFT]}
          onPress={onBack || goHome}
          activeOpacity={0.8}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="Back to Explore"
        >
          <Ionicons name="arrow-back" size={20} color={C.ink} />
        </TouchableOpacity>

        <View style={styles.headerText}>
          <Text style={styles.headerTitle} numberOfLines={1} accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? (
            <Text style={styles.headerSub} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>

        <View style={styles.headerActions}>
          {headerAction || null}
          <TouchableOpacity
            style={[styles.roundBtn, SHADOW_SOFT]}
            onPress={onOpenMessages}
            activeOpacity={0.8}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={unread > 0 ? `Messages, ${unread} unread` : 'Messages'}
          >
            <Ionicons name="chatbubbles-outline" size={20} color={C.ink} />
            <CountBadge count={unread} />
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.roundBtn, SHADOW_SOFT]}
            onPress={() => setSettingsOpen(true)}
            activeOpacity={0.8}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Settings"
          >
            <Ionicons name="settings-outline" size={20} color={C.ink} />
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.content}>
        <ScrollView
          ref={scrollRef}
          showsVerticalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          automaticallyAdjustKeyboardInsets
          onScroll={handleScroll}
          scrollEventThrottle={16}
          contentContainerStyle={{
            paddingHorizontal: LIST_PADDING,
            paddingTop: SPACE.sm,
            paddingBottom: listBottomPad,
          }}
          refreshControl={
            onRefresh ? (
              <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={C.primary} colors={[C.primary]} />
            ) : undefined
          }
        >
          {children}
        </ScrollView>
      </View>

      {/* Bottom tabs: white bar, rounded top, active tab turns brand teal */}
      {!keyboardVisible ? (
        <Animated.View
          style={[
            styles.bottomTabBar,
            {
              height: tabBarHeight,
              paddingBottom: Math.max(insets.bottom, SPACE.sm),
              transform: [{ translateY: tabBarTranslateY }],
            },
          ]}
          accessibilityRole="tablist"
        >
          {tabs.map((tab) => {
            if (tab.center) {
              return (
                <TouchableOpacity
                  key={tab.key}
                  style={styles.bottomTabItem}
                  onPress={tab.onPress}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel={tab.label}
                >
                  <View style={[styles.bottomTabPlus, SHADOW_SOFT]}>
                    <Ionicons name="add" size={28} color="#fff" />
                  </View>
                </TouchableOpacity>
              );
            }

            const active = tab.key === activeKey;
            const badge = tab.badge || 0;
            return (
              <TouchableOpacity
                key={tab.key}
                style={styles.bottomTabItem}
                onPress={active ? scrollToTop : tab.onPress}
                activeOpacity={0.75}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={badge > 0 ? `${tab.label}, ${badge} unread` : tab.label}
              >
                <View>
                  <Ionicons
                    name={active ? tab.icon : tab.iconOff}
                    size={24}
                    color={active ? C.primary : C.body}
                  />
                  <CountBadge count={badge} />
                </View>
                <Text style={[styles.bottomTabLabel, active && styles.bottomTabLabelActive]} numberOfLines={1}>
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </Animated.View>
      ) : null}

      <SettingsDropdown
        visible={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        items={settingsItems}
        footerLabel={settingsFooter}
      />

      {overlay}
    </View>
  );
}

/* ---------------------------------------------------------------------------
 * STYLES (exported so the screens can reuse form / verify styles)
 * ------------------------------------------------------------------------- */

export const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  content: { flex: 1, backgroundColor: C.bg },

  /* Header */
  header: {
    paddingHorizontal: LIST_PADDING,
    paddingBottom: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    backgroundColor: C.bg,
    zIndex: 2,
  },
  headerText: { flex: 1, minWidth: 0 },
  headerTitle: { ...TYPE.h2, color: C.ink },
  headerSub: { marginTop: 1, ...TYPE.caption, fontWeight: '500', color: C.muted },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: SPACE.sm + 2 },
  roundBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Badges */
  countBadge: {
    position: 'absolute',
    top: -5,
    right: -5,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    backgroundColor: C.danger,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#fff',
  },
  countBadgeInline: {
    minWidth: 20,
    height: 20,
    borderRadius: 10,
    paddingHorizontal: 6,
    marginRight: SPACE.xs,
    backgroundColor: C.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: { color: '#fff', fontSize: 10.5, fontWeight: '800' },

  /* Settings dropdown */
  settingsOverlay: { flex: 1, backgroundColor: 'rgba(10,45,54,0.35)' },
  settingsAnchor: { alignItems: 'flex-end', paddingHorizontal: SPACE.lg },
  settingsPanel: {
    marginTop: SPACE.sm,
    width: 268,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    paddingVertical: SPACE.sm + 2,
    paddingHorizontal: SPACE.sm,
  },
  settingsPanelTitle: {
    ...TYPE.label,
    letterSpacing: 0.8,
    color: C.muted,
    paddingHorizontal: SPACE.md,
    paddingTop: SPACE.xs,
    paddingBottom: SPACE.sm,
  },
  settingsItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    minHeight: 46,
    paddingHorizontal: SPACE.sm,
    borderRadius: R.sm,
  },
  settingsIconWrap: { width: 30, height: 30, borderRadius: 15, alignItems: 'center', justifyContent: 'center' },
  settingsItemDisabled: { opacity: 0.5 },
  settingsItemText: { flex: 1, fontSize: 14, fontWeight: '600', color: C.ink },
  settingsDivider: { height: 1, backgroundColor: C.line, marginVertical: SPACE.sm, marginHorizontal: SPACE.md },
  settingsFooterText: {
    ...TYPE.label,
    fontWeight: '500',
    color: C.muted,
    paddingHorizontal: SPACE.md,
    paddingBottom: SPACE.xs,
  },

  /* Bottom tabs (same as PropertiesList) */
  bottomTabBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    backgroundColor: C.surface,
    paddingHorizontal: SPACE.sm,
    paddingTop: TAB_TOP_PAD,
    borderTopLeftRadius: R.xl,
    borderTopRightRadius: R.xl,
    borderTopWidth: 1,
    borderColor: C.line,
    zIndex: 1,
    ...Platform.select({
      ios: { shadowColor: '#0B2530', shadowOffset: { width: 0, height: -4 }, shadowOpacity: 0.08, shadowRadius: 12 },
      android: { elevation: 12 },
    }),
  },
  bottomTabItem: { flex: 1, height: TAB_ITEM_HEIGHT, alignItems: 'center', justifyContent: 'center', gap: 4 },
  bottomTabLabel: { fontSize: 11.5, fontWeight: '600', color: C.body },
  bottomTabLabelActive: { color: C.primary, fontWeight: '800' },
  bottomTabPlus: {
    width: TAB_PLUS_SIZE,
    height: TAB_PLUS_SIZE,
    borderRadius: TAB_PLUS_SIZE / 2,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Cards / sections */
  block: {
    marginBottom: CARD_GAP,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  blockHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: SPACE.lg,
    paddingTop: SPACE.lg,
    paddingBottom: SPACE.sm,
  },
  blockIcon: {
    width: 40,
    height: 40,
    borderRadius: R.md,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  blockTitle: { ...TYPE.h3, color: C.ink },
  blockHint: { marginTop: 2, ...TYPE.body, fontSize: 13, lineHeight: 19, color: C.body },
  blockBody: { paddingHorizontal: SPACE.lg, paddingBottom: SPACE.lg },

  /* Identity */
  identity: { alignItems: 'center', paddingTop: SPACE.md, paddingBottom: SPACE.xl },
  avatarWrap: { width: 108, height: 108 },
  avatarRing: {
    width: 108,
    height: 108,
    borderRadius: 54,
    padding: 3,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  avatarImage: { width: 100, height: 100, borderRadius: 50, backgroundColor: C.primarySoft },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  avatarInitial: { fontSize: 38, fontWeight: '800', color: C.primary },
  avatarBusy: {
    ...StyleSheet.absoluteFillObject,
    margin: 3,
    borderRadius: 50,
    backgroundColor: 'rgba(10,45,54,0.5)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarCamera: {
    position: 'absolute',
    right: 2,
    bottom: 2,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: C.primary,
    borderWidth: 2,
    borderColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  nameRow: { marginTop: SPACE.md + 2, flexDirection: 'row', alignItems: 'center', maxWidth: '100%' },
  name: { flexShrink: 1, ...TYPE.h1, color: C.ink },
  rolePill: {
    marginTop: SPACE.sm,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    height: 26,
    paddingHorizontal: SPACE.md,
    borderRadius: R.pill,
    backgroundColor: C.primarySoft,
  },
  rolePillText: { fontSize: 12.5, fontWeight: '700', color: C.primary },
  subRow: { marginTop: SPACE.sm, flexDirection: 'row', alignItems: 'center', gap: 5, maxWidth: '100%' },
  subText: { flexShrink: 1, fontSize: 13.5, fontWeight: '500', color: C.body },

  /* Mode card */
  modeCard: {
    marginBottom: CARD_GAP,
    padding: SPACE.lg,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  modeTitle: { ...TYPE.label, letterSpacing: 0.8, color: C.muted },
  segment: {
    marginTop: SPACE.md,
    flexDirection: 'row',
    padding: 4,
    gap: 4,
    borderRadius: R.md,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.line,
  },
  segBtn: {
    flex: 1,
    height: 56,
    borderRadius: R.sm + 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 4,
  },
  segActive: { backgroundColor: C.primary },
  segText: { fontSize: 13, fontWeight: '700', color: C.ink },
  segTextActive: { color: '#fff', fontWeight: '800' },
  modeHint: { marginTop: SPACE.md, flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  modeHintIcon: {
    width: 40,
    height: 40,
    borderRadius: R.md,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modeHintText: { flex: 1, ...TYPE.h3, fontSize: 14.5, color: C.ink },

  /* Menu */
  menuShadow: { marginBottom: CARD_GAP, borderRadius: R.lg, backgroundColor: C.surface },
  menu: {
    borderRadius: R.lg,
    backgroundColor: C.surface,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: C.line,
  },
  menuRow: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
  },
  menuDivider: { borderTopWidth: 1, borderTopColor: C.line },
  menuIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  menuLabel: { flex: 1, fontSize: 15, fontWeight: '700', color: C.ink },

  /* Promo banner (like HeroBanner) */
  promo: { marginBottom: CARD_GAP, borderRadius: R.lg, backgroundColor: C.primaryDark },
  promoClip: {
    minHeight: 112,
    borderRadius: R.lg,
    overflow: 'hidden',
    backgroundColor: C.primaryDark,
    flexDirection: 'row',
    alignItems: 'center',
    padding: SPACE.lg,
    gap: SPACE.md,
  },
  promoText: { flex: 1 },
  promoTitle: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: '#fff' },
  promoSub: { marginTop: 4, fontSize: 13, lineHeight: 18, color: 'rgba(255,255,255,0.9)' },
  promoArrow: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: '#fff',
    alignItems: 'center',
    justifyContent: 'center',
  },

  /* Tags + pills */
  tag: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, height: 22, borderRadius: R.pill },
  tagText: { fontSize: 11, fontWeight: '800', letterSpacing: 0.3 },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 38,
    paddingHorizontal: SPACE.lg - 2,
    borderRadius: R.pill,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  pillText: { fontSize: 13, fontWeight: '700', color: C.primary },

  verifyActions: { flexDirection: 'row', gap: SPACE.sm + 2 },

  /* Buttons */
  btnPrimary: {
    height: 48,
    borderRadius: R.md,
    backgroundColor: C.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: SPACE.md,
  },
  btnPrimaryText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  btnSecondary: {
    height: 48,
    borderRadius: R.md,
    backgroundColor: C.primarySoft,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: SPACE.md,
  },
  btnSecondaryText: { color: C.primary, fontSize: 14.5, fontWeight: '700' },
  linkText: { fontSize: 13.5, fontWeight: '700', color: C.primary },

  /* Profile strength */
  percent: { fontSize: 18, fontWeight: '800', color: C.primary },
  progressTrack: { height: 8, marginTop: SPACE.xs, borderRadius: R.pill, backgroundColor: C.line, overflow: 'hidden' },
  progressFill: { height: 8, borderRadius: R.pill },
  missingRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: SPACE.md },
  missingChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: SPACE.sm + 2,
    paddingVertical: 5,
    borderRadius: R.pill,
    backgroundColor: C.primarySoft,
  },
  missingText: { fontSize: 11.5, fontWeight: '700', color: C.primary },

  /* Detail rows */
  detailRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, minHeight: 56, paddingVertical: SPACE.sm },
  rowDivider: { borderBottomWidth: 1, borderBottomColor: C.line },
  detailIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailLabel: { ...TYPE.label, color: C.muted },
  detailValue: { marginTop: 2, fontSize: 15, fontWeight: '600', color: C.ink },
  detailValueEmpty: { color: C.muted, fontWeight: '500', fontStyle: 'italic' },

  /* Form */
  fieldLabel: { ...TYPE.h3, fontSize: 13.5, color: C.ink, marginBottom: SPACE.sm },
  fieldBox: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingHorizontal: SPACE.md,
    borderRadius: R.md,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.line,
  },
  fieldBoxError: { borderColor: C.danger, backgroundColor: C.dangerSoft },
  fieldBoxLocked: { backgroundColor: '#EDF2F3' },
  fieldInput: { flex: 1, ...TYPE.body, fontSize: 15, color: C.ink, paddingVertical: 0 },
  fieldError: { marginTop: 6, fontSize: 12.5, fontWeight: '600', color: C.danger },
  fieldNote: { marginTop: 6, fontSize: 12.5, color: C.muted },
  editActions: { flexDirection: 'row', gap: SPACE.sm + 2, marginTop: SPACE.xs },
  cancelBtn: {
    paddingHorizontal: SPACE.xl,
    height: 48,
    borderRadius: R.md,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelBtnText: { fontSize: 14, fontWeight: '700', color: C.body },

  /* Action rows */
  actionRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, minHeight: 54, paddingVertical: SPACE.sm },
  actionRowText: { flex: 1, fontSize: 15, fontWeight: '600', color: C.ink },

  /* Skeleton */
  shimmerBlock: { backgroundColor: '#E1EBEC', borderRadius: R.sm },
});