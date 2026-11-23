// AdminVerification.js
//
// Admin screen for reviewing Agent / Landlord verification requests.
// Register it in your navigator as "AdminVerification" (inside the signed-in
// stack) and open it from the admin dashboard / settings menu.

import React, {
  memo,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import {
  ActivityIndicator,
  Alert,
  Animated,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '../contexts/AuthContext';
import {
  VERIFICATION_STATUS as S,
  approveVerification,
  fetchVerifications,
  rejectVerification,
} from '../services/adminApi';

/*
|--------------------------------------------------------------------------
| DESIGN TOKENS  (identical to GuestMode / Login / Register)
|--------------------------------------------------------------------------
*/

const C = {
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

const R = { sm: 8, md: 12, lg: 16, xl: 22, pill: 999 };

const SPACE = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 24, xxxl: 32 };

const TYPE = {
  h1: { fontSize: 22, fontWeight: '800', lineHeight: 28, letterSpacing: 0.1 },
  h2: { fontSize: 18, fontWeight: '800', lineHeight: 24 },
  h3: { fontSize: 15.5, fontWeight: '700', lineHeight: 21 },
  body: { fontSize: 14.5, fontWeight: '400', lineHeight: 21 },
  caption: { fontSize: 12.5, fontWeight: '600', lineHeight: 17 },
  label: { fontSize: 11.5, fontWeight: '700', lineHeight: 15, letterSpacing: 0.3 },
};

const SHADOW = Platform.select({
  ios: {
    shadowColor: '#0B2530',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.1,
    shadowRadius: 18,
  },
  android: { elevation: 4, shadowColor: '#0B2530' },
});

const SHADOW_SOFT = Platform.select({
  ios: {
    shadowColor: '#0B2530',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
  },
  android: { elevation: 2, shadowColor: '#0B2530' },
});

const SCREEN_PADDING = 20;
const PAGE_SIZE = 20;

const TABS = [
  { key: S.PENDING, label: 'Pending', countKey: 'pending' },
  { key: S.VERIFIED, label: 'Verified', countKey: 'verified' },
  { key: S.REJECTED, label: 'Rejected', countKey: 'rejected' },
];

const STATUS_STYLE = {
  [S.PENDING]: { label: 'Pending', icon: 'time-outline', color: C.goldDark, soft: C.goldSoft },
  [S.VERIFIED]: { label: 'Verified', icon: 'checkmark-circle', color: C.success, soft: C.successSoft },
  [S.REJECTED]: { label: 'Rejected', icon: 'close-circle', color: C.danger, soft: C.dangerSoft },
};

const QUICK_REASONS = [
  'ID document is unclear',
  'Details do not match the ID',
  'Incomplete information',
  'Unable to verify business',
];

/*
|--------------------------------------------------------------------------
| HELPERS
|--------------------------------------------------------------------------
*/

const safeText = (v) => (v === null || v === undefined ? '' : String(v));

const getId = (a) => (a?.id !== undefined && a?.id !== null ? String(a.id) : null);

const getName = (a) =>
  safeText(a?.fullName).trim() || safeText(a?.username).trim() || 'Unnamed applicant';

const getInitials = (name) => {
  const parts = name.split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0][0] || '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase();
};

const getStatus = (a) => {
  const s = safeText(a?.verificationStatus).toUpperCase();
  return STATUS_STYLE[s] ? s : S.PENDING;
};

const isLandlord = (a) => safeText(a?.accountType).toUpperCase() === 'LANDLORD';

const formatDate = (value) => {
  if (!value) return '';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return '';
  try {
    return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  } catch {
    return d.toDateString();
  }
};

/* "A1234567" -> "A1••••67" so the ID is not on screen by default. */
const maskId = (value) => {
  const v = safeText(value).trim();
  if (!v) return '—';
  if (v.length <= 4) return '••••';
  return `${v.slice(0, 2)}${'•'.repeat(Math.max(v.length - 4, 2))}${v.slice(-2)}`;
};

const digitsOnly = (v) => safeText(v).replace(/[^0-9]/g, '');

const getErrorMessage = (err) =>
  err?.response?.data?.error || err?.message || 'Something went wrong. Please try again.';

/*
|--------------------------------------------------------------------------
| SMALL UI PIECES
|--------------------------------------------------------------------------
*/

const StatusPill = ({ status }) => {
  const st = STATUS_STYLE[status] || STATUS_STYLE[S.PENDING];
  return (
    <View style={[styles.pill, { backgroundColor: st.soft }]}>
      <Ionicons name={st.icon} size={12} color={st.color} />
      <Text style={[styles.pillText, { color: st.color }]}>{st.label}</Text>
    </View>
  );
};

const Avatar = ({ name, size = 46 }) => (
  <View
    style={[
      styles.avatar,
      { width: size, height: size, borderRadius: size / 2 },
    ]}
  >
    <Text style={[styles.avatarText, { fontSize: size * 0.36 }]}>{getInitials(name)}</Text>
  </View>
);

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

const SkeletonList = () => (
  <View style={styles.skeletonWrap}>
    {[0, 1, 2, 3].map((i) => (
      <View key={i} style={[styles.card, SHADOW_SOFT]}>
        <View style={styles.cardTop}>
          <Shimmer style={styles.skeletonAvatar} />
          <View style={{ flex: 1, gap: SPACE.sm }}>
            <Shimmer style={styles.skeletonTitle} />
            <Shimmer style={styles.skeletonLine} />
          </View>
        </View>
        <Shimmer style={styles.skeletonFooter} />
      </View>
    ))}
  </View>
);

/* One row of label + value inside the detail sheet. */
const DetailRow = ({ icon, label, value, right }) => (
  <View style={styles.detailRow}>
    <View style={styles.detailIcon}>
      <Ionicons name={icon} size={17} color={C.primary} />
    </View>
    <View style={{ flex: 1 }}>
      <Text style={styles.detailLabel}>{label}</Text>
      <Text style={styles.detailValue} selectable>
        {value || '—'}
      </Text>
    </View>
    {right}
  </View>
);

const ContactButton = ({ icon, label, color, soft, onPress }) => (
  <TouchableOpacity
    style={[styles.contactBtn, { backgroundColor: soft }]}
    onPress={onPress}
    activeOpacity={0.8}
    accessibilityRole="button"
    accessibilityLabel={label}
  >
    <Ionicons name={icon} size={18} color={color} />
    <Text style={[styles.contactText, { color }]}>{label}</Text>
  </TouchableOpacity>
);

/*
|--------------------------------------------------------------------------
| APPLICANT CARD
|--------------------------------------------------------------------------
*/

const ApplicantCard = memo(function ApplicantCard({ item, onOpen }) {
  const name = getName(item);
  const status = getStatus(item);
  const landlord = isLandlord(item);
  const business = safeText(item?.agencyName).trim();
  const city = safeText(item?.city).trim();
  const submitted = formatDate(item?.createdAt);

  return (
    <TouchableOpacity
      style={[styles.card, SHADOW_SOFT]}
      onPress={() => onOpen(item)}
      activeOpacity={0.9}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${landlord ? 'landlord' : 'agent'}, ${STATUS_STYLE[status].label}. Open details`}
    >
      <View style={styles.cardTop}>
        <Avatar name={name} />
        <View style={{ flex: 1 }}>
          <Text style={styles.cardName} numberOfLines={1}>
            {name}
          </Text>
          <Text style={styles.cardSub} numberOfLines={1}>
            {business || safeText(item?.email) || '—'}
          </Text>
        </View>
        <StatusPill status={status} />
      </View>

      <View style={styles.cardMeta}>
        <View style={styles.metaItem}>
          <Ionicons
            name={landlord ? 'home-outline' : 'briefcase-outline'}
            size={14}
            color={C.body}
          />
          <Text style={styles.metaText}>{landlord ? 'Landlord' : 'Agent'}</Text>
        </View>
        {city ? (
          <View style={styles.metaItem}>
            <Ionicons name="location-outline" size={14} color={C.body} />
            <Text style={styles.metaText} numberOfLines={1}>
              {city}
            </Text>
          </View>
        ) : null}
        {submitted ? (
          <View style={[styles.metaItem, { marginLeft: 'auto' }]}>
            <Ionicons name="calendar-outline" size={14} color={C.muted} />
            <Text style={[styles.metaText, { color: C.muted }]}>{submitted}</Text>
          </View>
        ) : null}
      </View>
    </TouchableOpacity>
  );
});

/*
|--------------------------------------------------------------------------
| DETAIL / REVIEW SHEET
|--------------------------------------------------------------------------
*/

const ReviewSheet = ({ applicant, visible, busy, onClose, onApprove, onReject }) => {
  const insets = useSafeAreaInsets();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState('');
  const [showId, setShowId] = useState(false);

  // Reset local state whenever a different applicant is opened.
  useEffect(() => {
    setRejecting(false);
    setReason('');
    setShowId(false);
  }, [applicant ? getId(applicant) : null]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!applicant) return null;

  const name = getName(applicant);
  const status = getStatus(applicant);
  const landlord = isLandlord(applicant);
  const phone = safeText(applicant.phoneNumber).trim();
  const email = safeText(applicant.email).trim();
  const reviewable = status === S.PENDING;
  const reasonValid = reason.trim().length >= 5;

  const open = async (url, failMsg) => {
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('Unable to open', failMsg);
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={busy ? undefined : onClose}
      statusBarTranslucent
      navigationBarTranslucent
    >
      <KeyboardAvoidingView
        style={styles.sheetOverlay}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <TouchableOpacity
          style={{ flex: 1 }}
          activeOpacity={1}
          onPress={busy ? undefined : onClose}
          accessibilityRole="button"
          accessibilityLabel="Close details"
        />

        <View
          style={[
            styles.sheet,
            SHADOW,
            { paddingBottom: Math.max(insets.bottom, SPACE.lg) + SPACE.sm },
          ]}
        >
          <View style={styles.sheetGrabber} />

          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Review request</Text>
            <TouchableOpacity
              onPress={onClose}
              disabled={busy}
              hitSlop={10}
              style={styles.sheetClose}
              accessibilityRole="button"
              accessibilityLabel="Close"
            >
              <Ionicons name="close" size={20} color={C.ink} />
            </TouchableOpacity>
          </View>

          <ScrollView
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={{ paddingBottom: SPACE.md }}
          >
            {/* Identity */}
            <View style={styles.identity}>
              <Avatar name={name} size={58} />
              <View style={{ flex: 1 }}>
                <Text style={styles.identityName} numberOfLines={2}>
                  {name}
                </Text>
                <View style={styles.identityTags}>
                  <View style={styles.typeTag}>
                    <Ionicons
                      name={landlord ? 'home-outline' : 'briefcase-outline'}
                      size={12}
                      color={C.primary}
                    />
                    <Text style={styles.typeTagText}>{landlord ? 'Landlord' : 'Agent'}</Text>
                  </View>
                  <StatusPill status={status} />
                </View>
              </View>
            </View>

            {/* Quick contact */}
            {(phone || email) ? (
              <View style={styles.contactRow}>
                {phone ? (
                  <ContactButton
                    icon="call-outline"
                    label="Call"
                    color={C.primary}
                    soft={C.primarySoft}
                    onPress={() => open(`tel:${phone}`, 'Could not start the call.')}
                  />
                ) : null}
                {phone ? (
                  <ContactButton
                    icon="logo-whatsapp"
                    label="WhatsApp"
                    color={C.whatsapp}
                    soft={C.whatsappSoft}
                    onPress={() =>
                      open(`https://wa.me/${digitsOnly(phone)}`, 'Could not open WhatsApp.')
                    }
                  />
                ) : null}
                {email ? (
                  <ContactButton
                    icon="mail-outline"
                    label="Email"
                    color={C.info}
                    soft={C.infoSoft}
                    onPress={() => open(`mailto:${email}`, 'Could not open your mail app.')}
                  />
                ) : null}
              </View>
            ) : null}

            {/* Details */}
            <Text style={styles.groupLabel}>CONTACT</Text>
            <View style={styles.group}>
              <DetailRow icon="mail-outline" label="Email" value={email} />
              <View style={styles.groupDivider} />
              <DetailRow icon="call-outline" label="Phone" value={phone} />
            </View>

            <Text style={styles.groupLabel}>BUSINESS</Text>
            <View style={styles.group}>
              <DetailRow
                icon="storefront-outline"
                label={landlord ? 'Business name' : 'Agency / business'}
                value={safeText(applicant.agencyName).trim()}
              />
              <View style={styles.groupDivider} />
              <DetailRow
                icon="ribbon-outline"
                label="Agent / licence number"
                value={safeText(applicant.agentNumber).trim()}
              />
              <View style={styles.groupDivider} />
              <DetailRow
                icon="location-outline"
                label="Town / city"
                value={safeText(applicant.city).trim()}
              />
            </View>

            <Text style={styles.groupLabel}>IDENTITY</Text>
            <View style={styles.group}>
              <DetailRow
                icon="card-outline"
                label="National ID / Passport"
                value={showId ? safeText(applicant.nationalIdOrPassport).trim() : maskId(applicant.nationalIdOrPassport)}
                right={
                  safeText(applicant.nationalIdOrPassport).trim() ? (
                    <TouchableOpacity
                      onPress={() => setShowId((v) => !v)}
                      hitSlop={10}
                      accessibilityRole="button"
                      accessibilityLabel={showId ? 'Hide ID number' : 'Show ID number'}
                    >
                      <Ionicons
                        name={showId ? 'eye-outline' : 'eye-off-outline'}
                        size={20}
                        color={C.muted}
                      />
                    </TouchableOpacity>
                  ) : null
                }
              />
              <View style={styles.groupDivider} />
              <DetailRow
                icon="calendar-outline"
                label="Submitted"
                value={formatDate(applicant.createdAt)}
              />
              {applicant.reviewedAt ? (
                <>
                  <View style={styles.groupDivider} />
                  <DetailRow
                    icon="checkmark-done-outline"
                    label="Reviewed"
                    value={formatDate(applicant.reviewedAt)}
                  />
                </>
              ) : null}
            </View>

            {/* Previous rejection reason */}
            {status === S.REJECTED && applicant.rejectionReason ? (
              <View style={styles.reasonBox}>
                <Ionicons name="information-circle" size={18} color={C.danger} />
                <View style={{ flex: 1 }}>
                  <Text style={styles.reasonBoxTitle}>Reason given</Text>
                  <Text style={styles.reasonBoxText}>{safeText(applicant.rejectionReason)}</Text>
                </View>
              </View>
            ) : null}

            {/* Rejection form */}
            {reviewable && rejecting ? (
              <View style={styles.rejectForm}>
                <Text style={styles.groupLabel}>REASON FOR REJECTION</Text>
                <View style={styles.reasonChips}>
                  {QUICK_REASONS.map((r) => {
                    const active = reason === r;
                    return (
                      <TouchableOpacity
                        key={r}
                        style={[styles.chip, active && styles.chipActive]}
                        onPress={() => setReason(r)}
                        activeOpacity={0.8}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={r}
                      >
                        <Text style={[styles.chipText, active && styles.chipTextActive]}>{r}</Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                <TextInput
                  value={reason}
                  onChangeText={setReason}
                  placeholder="Explain what needs to be corrected"
                  placeholderTextColor={C.muted}
                  style={styles.reasonInput}
                  multiline
                  maxLength={300}
                  editable={!busy}
                  textAlignVertical="top"
                  accessibilityLabel="Rejection reason"
                />
                <Text style={styles.reasonHelp}>
                  The applicant will see this message. Minimum 5 characters.
                </Text>
              </View>
            ) : null}
          </ScrollView>

          {/* Actions */}
          {reviewable ? (
            rejecting ? (
              <View style={styles.sheetFooter}>
                <TouchableOpacity
                  style={styles.footerSecondary}
                  onPress={() => {
                    Keyboard.dismiss();
                    setRejecting(false);
                  }}
                  disabled={busy}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Cancel rejection"
                >
                  <Text style={styles.footerSecondaryText}>Back</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.footerDanger, (!reasonValid || busy) && styles.disabled]}
                  onPress={() => onReject(reason.trim())}
                  disabled={!reasonValid || busy}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="Confirm rejection"
                >
                  {busy ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <Text style={styles.footerPrimaryText}>Confirm rejection</Text>
                  )}
                </TouchableOpacity>
              </View>
            ) : (
              <View style={styles.sheetFooter}>
                <TouchableOpacity
                  style={[styles.footerReject, busy && styles.disabled]}
                  onPress={() => setRejecting(true)}
                  disabled={busy}
                  activeOpacity={0.8}
                  accessibilityRole="button"
                  accessibilityLabel="Reject"
                >
                  <Ionicons name="close" size={18} color={C.danger} />
                  <Text style={styles.footerRejectText}>Reject</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  style={[styles.footerPrimary, busy && styles.disabled]}
                  onPress={onApprove}
                  disabled={busy}
                  activeOpacity={0.85}
                  accessibilityRole="button"
                  accessibilityLabel="Approve and verify"
                >
                  {busy ? (
                    <ActivityIndicator size="small" color="#fff" />
                  ) : (
                    <>
                      <Ionicons name="shield-checkmark" size={18} color="#fff" />
                      <Text style={styles.footerPrimaryText}>Approve</Text>
                    </>
                  )}
                </TouchableOpacity>
              </View>
            )
          ) : (
            <View style={styles.sheetFooter}>
              <TouchableOpacity
                style={styles.footerSecondaryWide}
                onPress={onClose}
                activeOpacity={0.8}
                accessibilityRole="button"
                accessibilityLabel="Close"
              >
                <Text style={styles.footerSecondaryText}>Close</Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

/*
|--------------------------------------------------------------------------
| MAIN SCREEN
|--------------------------------------------------------------------------
*/

export default function AdminVerification({ navigation }) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();

  // The server must also enforce this; the check here only hides the screen.
  const isAdmin = safeText(user?.role).toUpperCase() === 'ADMIN';

  const [tab, setTab] = useState(S.PENDING);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');

  const [items, setItems] = useState([]);
  const [counts, setCounts] = useState({ pending: 0, verified: 0, rejected: 0 });
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState('');

  const [selected, setSelected] = useState(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [acting, setActing] = useState(false);

  // Guards against out-of-order responses (e.g. fast tab switching).
  const requestRef = useRef(0);
  const loadingMoreRef = useRef(false);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 350);
    return () => clearTimeout(t);
  }, [search]);

  /* ---------- Data ---------- */

  const load = useCallback(
    async ({ refresh = false } = {}) => {
      const reqId = ++requestRef.current;

      try {
        if (refresh) setRefreshing(true);
        else setLoading(true);
        setError('');

        const res = await fetchVerifications({
          status: tab,
          search: debouncedSearch,
          page: 1,
          limit: PAGE_SIZE,
        });

        if (reqId !== requestRef.current) return;

        setItems(res.items);
        setCounts(res.counts);
        setHasMore(res.hasMore);
        setPage(1);
      } catch (err) {
        if (reqId !== requestRef.current) return;
        console.error('ADMIN VERIFICATION: load failed', err);
        setError(getErrorMessage(err));
        if (refresh) Alert.alert('Could not refresh', 'Check your connection and try again.');
      } finally {
        if (reqId === requestRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [tab, debouncedSearch]
  );

  useEffect(() => {
    if (isAdmin) load();
  }, [load, isAdmin]);

  const loadMore = useCallback(async () => {
    if (!hasMore || loadingMoreRef.current || loading) return;

    loadingMoreRef.current = true;
    setLoadingMore(true);
    const reqId = requestRef.current;

    try {
      const res = await fetchVerifications({
        status: tab,
        search: debouncedSearch,
        page: page + 1,
        limit: PAGE_SIZE,
      });

      if (reqId !== requestRef.current) return;

      setItems((cur) => {
        const seen = new Set(cur.map(getId));
        return [...cur, ...res.items.filter((a) => !seen.has(getId(a)))];
      });
      setHasMore(res.hasMore);
      setPage((p) => p + 1);
    } catch (err) {
      console.error('ADMIN VERIFICATION: load more failed', err);
      setHasMore(false); // stop looping; pull-to-refresh resets this
    } finally {
      loadingMoreRef.current = false;
      setLoadingMore(false);
    }
  }, [hasMore, loading, tab, debouncedSearch, page]);

  /* ---------- Review actions ---------- */

  const openApplicant = useCallback((applicant) => {
    setSelected(applicant);
    setSheetOpen(true);
  }, []);

  const closeSheet = useCallback(() => {
    if (acting) return;
    setSheetOpen(false);
  }, [acting]);

  /* Remove the reviewed row from the current list and move the counters. */
  const applyDecision = useCallback((id, from, to) => {
    setItems((cur) => cur.filter((a) => getId(a) !== id));
    setCounts((c) => ({
      ...c,
      [from]: Math.max(0, c[from] - 1),
      [to]: c[to] + 1,
    }));
  }, []);

  const handleApprove = useCallback(() => {
    const id = getId(selected);
    if (!id || acting) return;

    Alert.alert(
      'Verify this account?',
      `${getName(selected)} will get a verified badge and can publish listings.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Approve',
          onPress: async () => {
            setActing(true);
            try {
              await approveVerification(id);
              applyDecision(id, 'pending', 'verified');
              setSheetOpen(false);
            } catch (err) {
              console.error('ADMIN VERIFICATION: approve failed', err);
              Alert.alert('Could not approve', getErrorMessage(err));
            } finally {
              setActing(false);
            }
          },
        },
      ]
    );
  }, [selected, acting, applyDecision]);

  const handleReject = useCallback(
    async (reason) => {
      const id = getId(selected);
      if (!id || acting) return;

      setActing(true);
      try {
        await rejectVerification(id, reason);
        applyDecision(id, 'pending', 'rejected');
        setSheetOpen(false);
      } catch (err) {
        console.error('ADMIN VERIFICATION: reject failed', err);
        Alert.alert('Could not reject', getErrorMessage(err));
      } finally {
        setActing(false);
      }
    },
    [selected, acting, applyDecision]
  );

  /* ---------- Rendering ---------- */

  const keyExtractor = useCallback((item, i) => getId(item) || `applicant-${i}`, []);

  const renderItem = useCallback(
    ({ item }) => <ApplicantCard item={item} onOpen={openApplicant} />,
    [openApplicant]
  );

  const emptyCopy = useMemo(() => {
    if (debouncedSearch) {
      return { title: 'No matches found', text: 'Try a different name, email or phone number.' };
    }
    if (tab === S.PENDING) {
      return { title: 'All caught up', text: 'There are no verification requests waiting for review.' };
    }
    if (tab === S.VERIFIED) {
      return { title: 'No verified accounts yet', text: 'Approved agents and landlords appear here.' };
    }
    return { title: 'No rejected requests', text: 'Rejected requests appear here.' };
  }, [tab, debouncedSearch]);

  const renderEmpty = () => {
    if (loading) return <SkeletonList />;

    if (error && items.length === 0) {
      return (
        <View style={styles.emptyWrap}>
          <View style={[styles.emptyIcon, { backgroundColor: C.dangerSoft }]}>
            <Ionicons name="cloud-offline-outline" size={32} color={C.danger} />
          </View>
          <Text style={styles.emptyTitle}>Couldn't load requests</Text>
          <Text style={styles.emptyText}>{error}</Text>
          <TouchableOpacity
            style={styles.emptyButton}
            onPress={() => load()}
            accessibilityRole="button"
            accessibilityLabel="Try again"
          >
            <Text style={styles.emptyButtonText}>Try again</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <View style={styles.emptyWrap}>
        <View style={styles.emptyIcon}>
          <Ionicons
            name={debouncedSearch ? 'search-outline' : 'shield-checkmark-outline'}
            size={32}
            color={C.primary}
          />
        </View>
        <Text style={styles.emptyTitle}>{emptyCopy.title}</Text>
        <Text style={styles.emptyText}>{emptyCopy.text}</Text>
      </View>
    );
  };

  const renderFooter = () =>
    loadingMore ? (
      <View style={styles.listFooter}>
        <ActivityIndicator size="small" color={C.primary} />
      </View>
    ) : null;

  /* ---------- Access guard ---------- */

  if (!isAdmin) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />
        <View style={[styles.denied, { paddingTop: insets.top + SPACE.xxxl }]}>
          <View style={[styles.emptyIcon, { backgroundColor: C.dangerSoft }]}>
            <Ionicons name="lock-closed-outline" size={32} color={C.danger} />
          </View>
          <Text style={styles.emptyTitle}>Admins only</Text>
          <Text style={styles.emptyText}>
            You don't have permission to review verification requests.
          </Text>
          <TouchableOpacity
            style={styles.emptyButton}
            onPress={() => navigation.goBack()}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Text style={styles.emptyButtonText}>Go back</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  /* ---------- Render ---------- */

  return (
    <View style={styles.container}>
      <StatusBar barStyle="dark-content" backgroundColor="transparent" translucent />

      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + SPACE.md }]}>
        <View style={styles.headerRow}>
          <TouchableOpacity
            style={[styles.roundBtn, SHADOW_SOFT]}
            onPress={() => navigation.goBack()}
            activeOpacity={0.8}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={20} color={C.ink} />
          </TouchableOpacity>

          <View style={{ flex: 1 }}>
            <Text style={styles.headerTitle} accessibilityRole="header" numberOfLines={1}>
              Verification
            </Text>
            <Text style={styles.headerSub} numberOfLines={1}>
              Review agent and landlord requests
            </Text>
          </View>

          <TouchableOpacity
            style={[styles.roundBtn, SHADOW_SOFT]}
            onPress={() => load({ refresh: true })}
            disabled={loading || refreshing}
            activeOpacity={0.8}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel="Refresh"
          >
            {refreshing ? (
              <ActivityIndicator size="small" color={C.primary} />
            ) : (
              <Ionicons name="refresh-outline" size={20} color={C.ink} />
            )}
          </TouchableOpacity>
        </View>

        {/* Search */}
        <View style={[styles.searchField, SHADOW_SOFT]}>
          <Ionicons name="search" size={20} color={C.ink} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search name, email or phone"
            placeholderTextColor={C.muted}
            style={styles.searchInput}
            returnKeyType="search"
            onSubmitEditing={() => Keyboard.dismiss()}
            autoCorrect={false}
            autoCapitalize="none"
            accessibilityLabel="Search applicants"
          />
          {search.length > 0 ? (
            <TouchableOpacity
              onPress={() => setSearch('')}
              hitSlop={10}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={19} color={C.muted} />
            </TouchableOpacity>
          ) : null}
        </View>

        {/* Status tabs */}
        <View style={[styles.segment, SHADOW_SOFT]}>
          {TABS.map((t) => {
            const active = tab === t.key;
            const count = counts[t.countKey];
            return (
              <TouchableOpacity
                key={t.key}
                style={[styles.segmentItem, active && styles.segmentItemActive]}
                onPress={() => setTab(t.key)}
                activeOpacity={0.85}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                accessibilityLabel={`${t.label}, ${count}`}
              >
                <Text
                  style={[styles.segmentText, active && styles.segmentTextActive]}
                  numberOfLines={1}
                >
                  {t.label}
                </Text>
                <View style={[styles.countBadge, active && styles.countBadgeActive]}>
                  <Text style={[styles.countText, active && styles.countTextActive]}>
                    {count > 99 ? '99+' : count}
                  </Text>
                </View>
              </TouchableOpacity>
            );
          })}
        </View>
      </View>

      {/* List */}
      <FlatList
        data={loading ? [] : items}
        keyExtractor={keyExtractor}
        renderItem={renderItem}
        ListEmptyComponent={renderEmpty}
        ListFooterComponent={renderFooter}
        contentContainerStyle={{
          paddingHorizontal: SCREEN_PADDING,
          paddingTop: SPACE.sm,
          paddingBottom: Math.max(insets.bottom, SPACE.lg) + SPACE.xxl,
        }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshing={refreshing}
        onRefresh={() => load({ refresh: true })}
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        initialNumToRender={8}
        windowSize={7}
      />

      <ReviewSheet
        applicant={selected}
        visible={sheetOpen}
        busy={acting}
        onClose={closeSheet}
        onApprove={handleApprove}
        onReject={handleReject}
      />
    </View>
  );
}

/*
|--------------------------------------------------------------------------
| STYLES
|--------------------------------------------------------------------------
*/

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  disabled: { opacity: 0.5 },

  /* Header */
  header: { paddingHorizontal: SCREEN_PADDING, paddingBottom: SPACE.sm, backgroundColor: C.bg },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  headerTitle: { ...TYPE.h1, color: C.ink },
  headerSub: { marginTop: 1, ...TYPE.caption, fontWeight: '500', color: C.muted },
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

  searchField: {
    marginTop: SPACE.lg,
    height: 54,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    paddingHorizontal: SPACE.lg,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  searchInput: { flex: 1, fontSize: 15.5, color: C.ink, paddingVertical: 0 },

  /* Status tabs */
  segment: {
    marginTop: SPACE.md,
    flexDirection: 'row',
    padding: 5,
    borderRadius: R.lg,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  segmentItem: {
    flex: 1,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: R.md,
  },
  segmentItemActive: { backgroundColor: C.primary },
  segmentText: { fontSize: 13.5, fontWeight: '700', color: C.body },
  segmentTextActive: { color: '#fff' },
  countBadge: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeActive: { backgroundColor: 'rgba(255,255,255,0.22)' },
  countText: { fontSize: 11.5, fontWeight: '800', color: C.body },
  countTextActive: { color: '#fff' },

  /* Applicant card */
  card: {
    marginTop: SPACE.md,
    padding: SPACE.lg,
    borderRadius: R.xl,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
  },
  cardTop: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md },
  cardName: { ...TYPE.h3, color: C.ink },
  cardSub: { marginTop: 1, fontSize: 13, color: C.muted, fontWeight: '500' },
  cardMeta: {
    marginTop: SPACE.md + 2,
    paddingTop: SPACE.md,
    borderTopWidth: 1,
    borderTopColor: C.line,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.lg,
  },
  metaItem: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 5 },
  metaText: { fontSize: 12.5, fontWeight: '600', color: C.body },

  avatar: { backgroundColor: C.primarySoft, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontWeight: '800', color: C.primary, letterSpacing: 0.3 },

  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    height: 24,
    borderRadius: R.pill,
  },
  pillText: { fontSize: 11.5, fontWeight: '800' },

  listFooter: { paddingVertical: SPACE.xl, alignItems: 'center' },

  /* Empty / error / denied */
  emptyWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACE.xxl,
    paddingVertical: SPACE.xxxl + SPACE.lg,
  },
  denied: { flex: 1, alignItems: 'center', paddingHorizontal: SPACE.xxl + SPACE.sm },
  emptyIcon: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyTitle: { marginTop: SPACE.lg + 2, ...TYPE.h2, color: C.ink, textAlign: 'center' },
  emptyText: { marginTop: SPACE.sm, textAlign: 'center', ...TYPE.body, color: C.body },
  emptyButton: {
    marginTop: SPACE.xl,
    paddingHorizontal: SPACE.xl + 2,
    height: 46,
    borderRadius: R.md,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyButtonText: { color: '#fff', fontSize: 13.5, fontWeight: '700' },

  /* Skeleton */
  skeletonWrap: { paddingBottom: SPACE.lg },
  shimmerBlock: { backgroundColor: '#E1EBEC', borderRadius: R.sm },
  skeletonAvatar: { width: 46, height: 46, borderRadius: 23 },
  skeletonTitle: { width: '60%', height: 15 },
  skeletonLine: { width: '40%', height: 12 },
  skeletonFooter: { marginTop: SPACE.lg, width: '70%', height: 12 },

  /* Review sheet */
  sheetOverlay: { flex: 1, backgroundColor: C.overlay, justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '92%',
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
    marginBottom: SPACE.md,
  },
  sheetHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: SPACE.md,
  },
  sheetTitle: { ...TYPE.h1, fontSize: 19, color: C.ink },
  sheetClose: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: C.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },

  identity: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md + 2 },
  identityName: { ...TYPE.h2, color: C.ink },
  identityTags: { marginTop: SPACE.sm - 2, flexDirection: 'row', alignItems: 'center', gap: SPACE.sm },
  typeTag: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 9,
    height: 24,
    borderRadius: R.pill,
    backgroundColor: C.primarySoft,
  },
  typeTagText: { fontSize: 11.5, fontWeight: '800', color: C.primary },

  contactRow: { marginTop: SPACE.lg, flexDirection: 'row', gap: SPACE.sm + 2 },
  contactBtn: {
    flex: 1,
    height: 44,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: R.md,
  },
  contactText: { fontSize: 13, fontWeight: '700' },

  groupLabel: {
    marginTop: SPACE.xl,
    marginBottom: SPACE.sm,
    paddingHorizontal: SPACE.xs,
    ...TYPE.label,
    letterSpacing: 0.8,
    color: C.muted,
  },
  group: {
    borderRadius: R.lg,
    borderWidth: 1,
    borderColor: C.line,
    backgroundColor: C.surface,
    paddingHorizontal: SPACE.lg,
  },
  groupDivider: { height: 1, backgroundColor: C.line },
  detailRow: {
    minHeight: 58,
    paddingVertical: SPACE.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
  },
  detailIcon: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  detailLabel: { fontSize: 11.5, fontWeight: '600', color: C.muted },
  detailValue: { marginTop: 2, fontSize: 14.5, fontWeight: '700', color: C.ink },

  reasonBox: {
    marginTop: SPACE.lg,
    flexDirection: 'row',
    gap: SPACE.sm + 2,
    padding: SPACE.md + 2,
    borderRadius: R.md,
    backgroundColor: C.dangerSoft,
  },
  reasonBoxTitle: { fontSize: 13, fontWeight: '800', color: C.danger },
  reasonBoxText: { marginTop: 2, fontSize: 13, lineHeight: 19, color: C.ink },

  rejectForm: { marginTop: SPACE.xs },
  reasonChips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm },
  chip: {
    height: 36,
    paddingHorizontal: SPACE.md + 3,
    borderRadius: R.pill,
    backgroundColor: C.bg,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chipActive: { backgroundColor: C.primary, borderColor: C.primary },
  chipText: { fontSize: 13, fontWeight: '600', color: C.body },
  chipTextActive: { color: '#fff' },
  reasonInput: {
    marginTop: SPACE.md,
    minHeight: 96,
    padding: SPACE.lg,
    borderRadius: R.lg,
    borderWidth: 1.5,
    borderColor: C.line,
    backgroundColor: C.bg,
    fontSize: 15,
    color: C.ink,
  },
  reasonHelp: { marginTop: SPACE.sm - 2, ...TYPE.caption, fontWeight: '500', color: C.muted },

  sheetFooter: {
    flexDirection: 'row',
    gap: SPACE.sm + 2,
    paddingTop: SPACE.md + 2,
    borderTopWidth: 1,
    borderTopColor: C.line,
  },
  footerPrimary: {
    flex: 1.4,
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderRadius: R.md,
    backgroundColor: C.success,
  },
  footerDanger: {
    flex: 1.4,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: R.md,
    backgroundColor: C.danger,
  },
  footerPrimaryText: { color: '#fff', fontSize: 14.5, fontWeight: '700' },
  footerReject: {
    flex: 1,
    height: 50,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    borderRadius: R.md,
    backgroundColor: C.dangerSoft,
  },
  footerRejectText: { color: C.danger, fontSize: 14.5, fontWeight: '700' },
  footerSecondary: {
    flex: 1,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: R.md,
    backgroundColor: C.bg,
  },
  footerSecondaryWide: {
    flex: 1,
    height: 50,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: R.md,
    backgroundColor: C.bg,
  },
  footerSecondaryText: { fontSize: 14.5, fontWeight: '700', color: C.body },
});