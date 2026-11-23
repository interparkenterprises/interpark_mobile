import React, { useCallback, useEffect, useState } from 'react';
import {
  Alert,
  Image,
  Linking,
  Platform,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import axios from 'axios';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import { tokenStore } from '../services/authApi';
import { API_BASE_URL } from '../config/api';
import { useAuth } from '../contexts/AuthContext';
import { useContactGate } from '../hooks/useContactGate';

import {
  ActionBar,
  AmenitiesSection,
  C,
  DescriptionSection,
  DetailsSection,
  EmptyState,
  GalleryModal,
  Hero,
  IconAction,
  LikePill,
  LoadingState,
  PrimaryAction,
  RoundAction,
  SummaryCard,
  buildShareMessage,
  getAgentId,
  getAgentName,
  getAgentPhone,
  getImageUrls,
  getLikesCount,
  getPropertyId,
  getVideoUrl,
  safeText,
  usePropertyLoader,
} from '../components/PropertyDetailKit';
import VideoPlayerModal, { VideoCard, canPlayInApp } from '../components/VideoPlayerModal';
import { getListingCoords, getLocationLabel } from '../utils/location';

/*
|--------------------------------------------------------------------------
| CONFIG
|--------------------------------------------------------------------------
*/

// Route names in your navigator — keep in sync with PropertiesList.
const ROUTES = {
  chatRoom: 'ChatRooms',
  chatList: 'ChatList',
  map: 'MapPlace',
  userProfile: 'UserProfile',
};

// Brand colors used by the pieces defined in this file.
const BRAND = '#1B7089';
const BRAND_SOFT = '#E3F1F4';

// Roles that see the agent-style layout (no favorites, "Call agent" button).
// This is UI ONLY. Contact gating lives in useContactGate and applies to
// every role.
const STAFF_ROLES = ['AGENT_LANDLORD', 'AGENT', 'LANDLORD'];

/* The agent / landlord object embedded in the listing, if there is one. */
const getEmbeddedAgent = (property) => {
  const embedded = property?.agentLandlord || property?.agent || property?.landlord;
  return embedded && typeof embedded === 'object' ? embedded : null;
};

/* First usable photo URL on the agent record (field names vary). */
const getAgentPhoto = (property) => {
  const agent = getEmbeddedAgent(property);
  if (!agent) return null;
  const value =
    agent.photoURL ||
    agent.photoUrl ||
    agent.profilePhoto ||
    agent.profileImage ||
    agent.avatar ||
    agent.photo ||
    agent.image ||
    '';
  return /^https?:\/\//i.test(String(value)) ? String(value) : null;
};

const getAgentRoleLabel = (property) => {
  const role = safeText(getEmbeddedAgent(property)?.role).toUpperCase();
  if (role.includes('LANDLORD') && role.includes('AGENT')) return 'Agent & landlord';
  if (role.includes('LANDLORD')) return 'Landlord';
  return 'Agent';
};

const getAgentCompany = (property) => {
  const agent = getEmbeddedAgent(property);
  return safeText(agent?.company || agent?.companyName || agent?.agency || agent?.agencyName).trim();
};

const getInitials = (name) => {
  const parts = safeText(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  const first = parts[0][0] || '';
  const last = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return (first + last).toUpperCase();
};

/* Bearer header for the backend (our own access token). */
const authHeaders = async () => {
  try {
    const token = await tokenStore.getAccess();
    return token ? { Authorization: `Bearer ${token}` } : {};
  } catch {
    return {};
  }
};

/*
|--------------------------------------------------------------------------
| SCREEN
|--------------------------------------------------------------------------
|
| Reached only by a registered, logged-in user. Chat and Call both
| go through useContactGate, which applies the subscription check to every
| role (clients, agents, landlords).
|
*/

export default function PropertyDetails() {
  const navigation = useNavigation();
  const route = useRoute();
  const { propertyId, property: passedProperty } = route.params || {};

  const { user } = useAuth();
  const { canViewContact, requireAccess, call } = useContactGate();

  const role = safeText(user?.role).trim().toUpperCase();
  const isStaff = STAFF_ROLES.includes(role);
  const isClient = !isStaff; // UI only. The paywall does not depend on this.
  const currentUserId = user?.id ? String(user.id) : null;

  const { property, loading, error, retry } = usePropertyLoader(propertyId, passedProperty);

  const [galleryOpen, setGalleryOpen] = useState(false);
  const [galleryIndex, setGalleryIndex] = useState(0);
  const [videoOpen, setVideoOpen] = useState(false);
  const [isFavorite, setIsFavorite] = useState(false);
  const [initialFavorite, setInitialFavorite] = useState(false);
  const [favBusy, setFavBusy] = useState(false);
  const [chatBusy, setChatBusy] = useState(false);

  const currentId = getPropertyId(property) || (propertyId ? String(propertyId) : null);
  const isOwner = !!currentUserId && getAgentId(property) === currentUserId;

  /* ---------- Favorite state ---------- */

  useEffect(() => {
    if (!isClient || !currentUserId || !currentId) {
      setIsFavorite(false);
      setInitialFavorite(false);
      return undefined;
    }

    let cancelled = false;

    (async () => {
      try {
        const res = await axios.get(`${API_BASE_URL}/api/favorites/${currentUserId}`, {
          headers: await authHeaders(),
        });
        const list = Array.isArray(res.data?.favorites) ? res.data.favorites : [];
        if (cancelled) return;
        const found = list.some((f) => getPropertyId(f?.property) === currentId);
        setIsFavorite(found);
        setInitialFavorite(found);
      } catch (err) {
        console.error('Error fetching favorites:', err?.response?.data || err?.message || err);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [isClient, currentUserId, currentId]);

  /* ---------- Actions ---------- */

  const openGallery = useCallback((index) => {
    setGalleryIndex(index);
    setGalleryOpen(true);
  }, []);

  const goBack = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
  }, [navigation]);

  /*
   * Plays the listing video inside the app. Direct video files open in the
   * in-app player. Page links (YouTube, Vimeo...) cannot play in a native
   * player, so those fall back to the browser.
   */
  const openVideo = useCallback(() => {
    const url = getVideoUrl(property);
    if (!url) return;

    if (canPlayInApp(url)) {
      setVideoOpen(true);
      return;
    }

    Linking.openURL(url).catch(() =>
      Alert.alert('Unable to open video', 'Could not open this video link.')
    );
  }, [property]);

  /*
   * Opens the map on the exact pin the lister chose during upload. The pin is
   * read from the listing itself (the loaded record first, then the copy passed
   * in from the list), so it does not depend on what LocationSection forwards.
   * Only listings with no pin fall back to geocoding the address text.
   */
  const openMap = useCallback(
    (location, pin) => {
      const source = property || passedProperty;
      const coords =
        getListingCoords(property) || getListingCoords(passedProperty) || getListingCoords(pin);
      const label = getLocationLabel(source) || String(location || '').trim();

      if (!label && !coords) {
        Alert.alert('Location unavailable', 'This property does not have a location.');
        return;
      }

      const target = navigation.getParent() || navigation;
      target.navigate(ROUTES.map, {
        location: label,
        county: source?.county ? String(source.county) : '',
        neighbourhood: source?.neighbourhood ? String(source.neighbourhood) : '',
        title: source?.title ? String(source.title) : undefined,
        latitude: coords ? coords.latitude : null,
        longitude: coords ? coords.longitude : null,
      });
    },
    [navigation, property, passedProperty]
  );

  const openMessages = useCallback(() => {
    const target = navigation.getParent() || navigation;
    target.navigate(ROUTES.chatList);
  }, [navigation]);

  /*
   * Opens the public profile (photo + details) of the listing's agent/landlord.
   * If the listing already embeds the agent object we pass it along so the
   * profile screen can render instantly while it fetches the full record.
   */
  const openAgentProfile = useCallback(() => {
    const agentId = getAgentId(property);
    if (!agentId) {
      Alert.alert('Profile unavailable', 'This listing has no agent or landlord attached yet.');
      return;
    }

    const embedded = property?.agentLandlord || property?.agent || property?.landlord;
    const preview = embedded && typeof embedded === 'object' ? embedded : undefined;

    const target = navigation.getParent() || navigation;
    target.navigate(ROUTES.userProfile, { userId: agentId, user: preview });
  }, [navigation, property]);

  const shareProperty = useCallback(async () => {
    try {
      await Share.share({ message: buildShareMessage(property) });
    } catch (err) {
      console.warn('Share failed:', err);
    }
  }, [property]);

  // Call: the hook validates the number, runs the subscription check for
  // every role, then opens the dialer.
  const callAgent = useCallback(() => {
    const phone = getAgentPhone(property);
    const noPhoneMessage =
      'The agent has not added a phone number for this listing. You can still send them a message using Chat.';
    return call(phone, { noPhoneMessage });
  }, [property, call]);

  const toggleFavorite = useCallback(async () => {
    if (!currentId) {
      Alert.alert('Error', 'This property does not have a valid ID.');
      return;
    }
    if (favBusy) return;

    setFavBusy(true);
    const next = !isFavorite;
    setIsFavorite(next); // optimistic

    try {
      await axios({
        method: next ? 'post' : 'delete',
        url: `${API_BASE_URL}/api${next ? '/favorites/add' : '/favorites/remove'}`,
        data: { userId: currentUserId, propertyId: currentId },
        headers: await authHeaders(),
      });
    } catch (err) {
      setIsFavorite(!next); // rollback
      console.error('Error toggling favorite:', err?.response?.data || err?.message || err);
      Alert.alert('Error', err?.response?.data?.message || 'Failed to update favorite.');
    } finally {
      setFavBusy(false);
    }
  }, [currentUserId, currentId, isFavorite, favBusy]);

  // Starts (or reopens) a conversation with the listing's agent. The server
  // returns the existing room for this client + property, so tapping Chat
  // again resumes the same thread. The listing is validated first, then the
  // subscription check runs.
  const openChat = useCallback(async () => {
    if (chatBusy) return;

    const agentLandlordId = getAgentId(property);

    if (!currentId) {
      Alert.alert('Chat unavailable', 'This listing does not have a valid ID.');
      return;
    }
    if (!agentLandlordId) {
      Alert.alert('Chat unavailable', 'This listing has no agent or landlord attached yet.');
      return;
    }
    if (currentUserId === agentLandlordId) {
      Alert.alert('This is your listing', 'Open Messages to reply to people who enquire about it.');
      return;
    }

    try {
      setChatBusy(true);

      if (!(await requireAccess())) return; // finally{} resets chatBusy

      const response = await axios.post(
        `${API_BASE_URL}/api/chat/create`,
        { propertyId: currentId, agentLandlordId, clientId: currentUserId },
        { headers: await authHeaders() }
      );

      const chatRoomId = response.data?.id;
      if (!chatRoomId) throw new Error('Chat room ID was not returned by the server.');

      const target = navigation.getParent() || navigation;
      target.navigate(ROUTES.chatRoom, {
        chatRoomId,
        clientId: currentUserId,
        agentLandlordId,
        propertyId: currentId,
        property,
      });
    } catch (err) {
      console.error('Error creating or retrieving chat room:', err?.response?.data || err?.message || err);
      Alert.alert(
        'Could not open chat',
        err?.response?.data?.message || 'Check your connection and try again.'
      );
    } finally {
      setChatBusy(false);
    }
  }, [chatBusy, property, currentId, currentUserId, navigation, requireAccess]);

  /* ---------- States ---------- */

  if (loading) return <LoadingState />;

  if (error && !property) {
    return (
      <EmptyState
        icon="cloud-offline-outline"
        title="Couldn't load this property"
        text="Check your connection and try again."
        actionLabel="Try again"
        onAction={retry}
        secondary={{ label: 'Go back', onPress: goBack }}
      />
    );
  }

  if (!property) {
    return (
      <EmptyState
        title="Property not found"
        text="This listing may have been removed or is no longer available."
        actionLabel="Go back"
        onAction={goBack}
      />
    );
  }

  /* ---------- Values ---------- */

  const images = getImageUrls(property);
  const videoUrl = getVideoUrl(property);
  const agentName = getAgentName(property);
  const agentPhone = getAgentPhone(property);
  const showFavorite = isClient && !isOwner;
  const locationLabel = getLocationLabel(property);
  const agentPhoto = getAgentPhoto(property);
  const agentRoleLabel = getAgentRoleLabel(property);
  const agentCompany = getAgentCompany(property);

  // Likes shown = server count adjusted for this session's changes.
  const likes = Math.max(
    0,
    getLikesCount(property) + (isFavorite ? 1 : 0) - (initialFavorite ? 1 : 0)
  );

  // The phone number is only shown once the user has access.
  const phoneLine = agentPhone && canViewContact ? agentPhone : '';

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 32 }}>
        <Hero
          images={images}
          onBack={goBack}
          onOpenGallery={openGallery}
          actions={
            <>
              <RoundAction
                icon="share-outline"
                onPress={shareProperty}
                label="Share property"
              />
              <LikePill
                liked={isFavorite}
                count={likes}
                disabled={!showFavorite || favBusy}
                onPress={showFavorite ? toggleFavorite : undefined}
                label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              />
            </>
          }
        />

        <SummaryCard property={property} likes={likes} isOwner={isOwner} />
        <DescriptionSection text={property.description} />
        <DetailsSection property={property} />
        <AmenitiesSection property={property} />
        <TouchableOpacity
          style={styles.locationRow}
          activeOpacity={0.85}
          onPress={() => openMap(locationLabel)}
          accessibilityRole="button"
          accessibilityLabel={`Open ${locationLabel || 'property location'} on the map`}
        >
          <View style={styles.locationIcon}>
            <Ionicons name="location" size={18} color={BRAND} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.locationTitle} numberOfLines={1}>
              {locationLabel || 'Location unavailable'}
            </Text>
            <Text style={styles.locationSub}>View on map</Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color="#6B8590" />
        </TouchableOpacity>

        {videoUrl ? (
          <VideoCard onPress={openVideo} image={images[0]} title={safeText(property?.title)} />
        ) : null}

        {!isOwner && (agentName || agentPhone) ? (
          <View style={styles.listedBySection}>
            <Text style={styles.listedByHeading}>Listed by</Text>

            <TouchableOpacity
              style={styles.listedByCard}
              activeOpacity={0.88}
              onPress={openAgentProfile}
              accessibilityRole="button"
              accessibilityLabel={`View profile of ${agentName || 'the agent'}`}
            >
              {agentPhoto ? (
                <Image source={{ uri: agentPhoto }} style={styles.avatar} />
              ) : (
                <View style={[styles.avatar, styles.avatarFallback]}>
                  <Text style={styles.avatarInitials}>{getInitials(agentName)}</Text>
                </View>
              )}

              <View style={styles.listedByInfo}>
                <Text style={styles.agentNameText} numberOfLines={1}>
                  {agentName || 'Interpark agent'}
                </Text>

                <View style={styles.roleRow}>
                  <View style={styles.rolePill}>
                    <Text style={styles.rolePillText}>{agentRoleLabel}</Text>
                  </View>
                  {agentCompany ? (
                    <Text style={styles.agentCompanyText} numberOfLines={1}>
                      {agentCompany}
                    </Text>
                  ) : null}
                </View>

                {phoneLine ? (
                  <View style={styles.phoneRow}>
                    <Ionicons name="call-outline" size={13} color="#456069" />
                    <Text style={styles.phoneText}>{phoneLine}</Text>
                  </View>
                ) : null}
              </View>

              <View style={styles.chevronWrap}>
                <Ionicons name="chevron-forward" size={18} color={BRAND} />
              </View>
            </TouchableOpacity>
          </View>
        ) : null}
      </ScrollView>

      <ActionBar>
        {isOwner ? (
          <PrimaryAction icon="chatbubbles" label="View enquiries" onPress={openMessages} />
        ) : isClient ? (
          <PrimaryAction
            icon="chatbubbles"
            label={chatBusy ? 'Opening…' : 'Chat with agent'}
            onPress={openChat}
            busy={chatBusy}
          />
        ) : (
          <PrimaryAction icon="call" label="Call agent" onPress={callAgent} />
        )}

        {!isOwner && isClient ? (
          <IconAction icon="call-outline" label="Call agent" onPress={callAgent} />
        ) : null}
      </ActionBar>

      <GalleryModal
        visible={galleryOpen}
        property={property}
        startIndex={galleryIndex}
        onClose={() => setGalleryOpen(false)}
      />

      <VideoPlayerModal
        visible={videoOpen}
        url={videoUrl}
        title={safeText(property?.title)}
        onClose={() => setVideoOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },
  locationRow: {
    marginHorizontal: 20,
    marginTop: 20,
    minHeight: 60,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 14,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E4EDEF',
  },
  locationIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: BRAND_SOFT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locationTitle: { fontSize: 14.5, fontWeight: '700', color: '#102A32' },
  locationSub: { marginTop: 1, fontSize: 12.5, fontWeight: '600', color: BRAND },
  listedBySection: { marginHorizontal: 20, marginTop: 26 },
  listedByHeading: { fontSize: 18, lineHeight: 24, fontWeight: '800', color: '#102A32', marginBottom: 12 },
  listedByCard: {
    padding: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    borderRadius: 18,
    backgroundColor: '#fff',
    borderWidth: 1,
    borderColor: '#E4EDEF',
    ...Platform.select({
      ios: {
        shadowColor: '#0B2530',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.08,
        shadowRadius: 10,
      },
      android: { elevation: 2, shadowColor: '#0B2530' },
    }),
  },
  avatar: { width: 60, height: 60, borderRadius: 30, backgroundColor: BRAND_SOFT },
  avatarFallback: { alignItems: 'center', justifyContent: 'center' },
  avatarInitials: { fontSize: 20, fontWeight: '800', color: BRAND },
  listedByInfo: { flex: 1 },
  agentNameText: { fontSize: 16.5, lineHeight: 22, fontWeight: '800', color: '#102A32' },
  roleRow: { marginTop: 4, flexDirection: 'row', alignItems: 'center', gap: 8 },
  rolePill: {
    height: 22,
    paddingHorizontal: 9,
    borderRadius: 11,
    backgroundColor: BRAND_SOFT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rolePillText: { fontSize: 11.5, fontWeight: '800', color: BRAND },
  agentCompanyText: { flexShrink: 1, fontSize: 12.5, fontWeight: '500', color: '#6B8590' },
  phoneRow: { marginTop: 8, flexDirection: 'row', alignItems: 'center', gap: 6 },
  phoneText: { fontSize: 13.5, fontWeight: '600', color: '#456069' },
  chevronWrap: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: BRAND_SOFT,
    alignItems: 'center',
    justifyContent: 'center',
  },
});