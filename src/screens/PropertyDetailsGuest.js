import React, { useCallback } from 'react';
import {
  Alert,
  ScrollView,
  Share,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

import Ionicons from 'react-native-vector-icons/Ionicons';
import { useNavigation, useRoute } from '@react-navigation/native';

import {
  ActionBar,
  AgentSection,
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
  LocationSection,
  PrimaryAction,
  R,
  RoundAction,
  SummaryCard,
  VideoButton,
  buildShareMessage,
  getAgentName,
  getImageUrls,
  getLikesCount,
  getVideoUrl,
  kit,
  usePropertyLoader,
} from '../components/PropertyDetailKit';
import { getListingCoords, getLocationLabel } from '../utils/location';

/*
|--------------------------------------------------------------------------
| CONFIG
|--------------------------------------------------------------------------
*/

// Route names in your navigator — check these against your auth stack.
const ROUTES = {
  login: 'Login',
  signup: 'SignUp',
  map: 'MapPlace',
};

/*
|--------------------------------------------------------------------------
| SCREEN
|--------------------------------------------------------------------------
|
| Guest-facing twin of PropertyDetails. Nobody is logged in, so:
|   - Photos, description, details, amenities, location and agent name are
|     fully visible. Browsing needs no account.
|   - Chat, favorites, Call and WhatsApp all open a sign-in prompt. The
|     agent's phone number is never read, dialled or displayed here.
|
*/

export default function PropertyDetailsGuest() {
  const navigation = useNavigation();
  const route = useRoute();
  const { propertyId, property: passedProperty } = route.params || {};

  const { property, loading, error, retry } = usePropertyLoader(propertyId, passedProperty);

  const [galleryOpen, setGalleryOpen] = React.useState(false);
  const [galleryIndex, setGalleryIndex] = React.useState(0);

  /* ---------- Actions ---------- */

  const promptSignIn = useCallback(
    (message) => {
      Alert.alert('Create a free account', message, [
        { text: 'Not now', style: 'cancel' },
        { text: 'Log in', onPress: () => navigation.navigate(ROUTES.login) },
        { text: 'Sign up', onPress: () => navigation.navigate(ROUTES.signup) },
      ]);
    },
    [navigation]
  );

  const openGallery = useCallback((index) => {
    setGalleryIndex(index);
    setGalleryOpen(true);
  }, []);

  const goBack = useCallback(() => {
    if (navigation.canGoBack()) navigation.goBack();
  }, [navigation]);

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

  const shareProperty = useCallback(async () => {
    try {
      await Share.share({ message: buildShareMessage(property) });
    } catch (err) {
      console.warn('Share failed:', err);
    }
  }, [property]);

  const contactAgent = useCallback(
    () => promptSignIn('Sign in or create a free account to contact the agent or landlord.'),
    [promptSignIn]
  );

  const saveProperty = useCallback(
    () =>
      promptSignIn('Sign in to save this property and find it again later in your favorites.'),
    [promptSignIn]
  );

  const openChat = useCallback(
    () =>
      promptSignIn('Sign in to message the agent directly and keep track of your conversation.'),
    [promptSignIn]
  );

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
  const likes = getLikesCount(property);

  return (
    <View style={styles.container}>
      <StatusBar barStyle="light-content" backgroundColor="transparent" translucent />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
        <Hero
          images={images}
          onBack={goBack}
          onOpenGallery={openGallery}
          actions={
            <>
              <RoundAction icon="share-outline" onPress={shareProperty} label="Share property" />
              <LikePill
                liked={false}
                count={likes}
                onPress={saveProperty}
                label={`${likes} ${likes === 1 ? 'like' : 'likes'}. Save to favorites, sign in required`}
              />
            </>
          }
        />

        <SummaryCard property={property} likes={likes} />

        <TouchableOpacity
          style={styles.guestBanner}
          activeOpacity={0.85}
          onPress={() =>
            promptSignIn('Create a free account to save favorites and message agents directly.')
          }
          accessibilityRole="button"
        >
          <View style={styles.guestBannerIcon}>
            <Ionicons name="person-add-outline" size={18} color={C.primary} />
          </View>
          <View style={{ flex: 1 }}>
            <Text style={styles.guestBannerTitle}>You're browsing as a guest</Text>
            <Text style={styles.guestBannerText}>
              Sign in to save this property and chat with the agent
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={18} color={C.primary} />
        </TouchableOpacity>

        <DescriptionSection text={property.description} />
        <DetailsSection property={property} />
        <AmenitiesSection property={property} />
        <LocationSection property={property} onOpenMap={openMap} />
        <VideoButton url={videoUrl} />

        {getAgentName(property) ? (
          <AgentSection property={property}>
            <Text style={kit.agentExtra}>Sign in to see contact details</Text>
          </AgentSection>
        ) : null}
      </ScrollView>

      <ActionBar>
        <PrimaryAction icon="log-in-outline" label="Sign in to chat" onPress={openChat} />
        <IconAction icon="call-outline" label="Call agent" onPress={contactAgent} />
        <IconAction icon="logo-whatsapp" label="Message on WhatsApp" onPress={contactAgent} />
      </ActionBar>

      <GalleryModal
        visible={galleryOpen}
        property={property}
        startIndex={galleryIndex}
        onClose={() => setGalleryOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg },

  guestBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginHorizontal: 16,
    marginTop: 14,
    padding: 14,
    backgroundColor: C.primarySoft,
    borderRadius: R.lg,
    borderWidth: 1,
    borderColor: C.primary,
    borderStyle: 'dashed',
  },
  guestBannerIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: C.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  guestBannerTitle: { fontSize: 14, fontWeight: '800', color: C.primaryDark },
  guestBannerText: { marginTop: 2, fontSize: 12.5, color: C.body },
});