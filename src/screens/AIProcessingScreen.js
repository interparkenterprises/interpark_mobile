import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import axios from 'axios';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';

/*
 * Publishes a listing in two steps:
 *   1. Upload device photos / video   (skipped when there are none)
 *   2. Save the listing
 *
 * - A listing must have at least one photo AND a video (device or link).
 * - Uploaded media is cached, so "Try again" never re-uploads files.
 * - The listing carries a clientRequestId, so a retry after a lost response
 *   can't create a duplicate (the server treats it as idempotent).
 * - The session token is attached (and refreshed) automatically by the axios
 *   interceptors, so long uploads never fail on an expired token.
 */

const C = {
  primary: '#1B7089',
  primarySoft: '#E3F1F4',
  bg: '#FBFEFE',
  surface: '#FFFFFF',
  ink: '#102A32',
  body: '#4A6670',
  muted: '#8AA3AB',
  line: '#EAF2F3',
  danger: '#B42318',
  dangerSoft: '#FDECEA',
  success: '#1E8E5A',
  successSoft: '#E4F6EC',
};

const UPLOAD_TIMEOUT_MS = 10 * 60 * 1000;
const SAVE_TIMEOUT_MS = 30 * 1000;

const MIME_BY_EXT = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  m4v: 'video/x-m4v',
  '3gp': 'video/3gpp',
};

const EXT_BY_MIME = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/x-m4v': 'm4v',
  'video/3gpp': '3gp',
};

const getExtension = (uri, fallback) => {
  const ext = String(uri).split('?')[0].split('.').pop()?.toLowerCase();
  return MIME_BY_EXT[ext] ? ext : fallback;
};

const localError = (message) => Object.assign(new Error(message), { local: true });

const describeError = (err) => {
  // Errors raised by this screen itself (missing media, empty upload reply).
  if (err.local) return { message: err.message, retryable: err.retryable === true };

  if (err.response) {
    const { status, data } = err.response;
    if (status === 401) return { message: 'Your session expired. Please log in again.', retryable: true };
    if (status === 413) return { message: data?.error || 'A file is too large.', retryable: false };
    if (status >= 500) {
      return {
        message: data?.error || 'The server had a problem. Please try again.',
        retryable: true,
      };
    }
    return { message: data?.error || data?.feedback || `Request failed (${status}).`, retryable: false };
  }

  if (err.code === 'ECONNABORTED') {
    return {
      message: 'The upload took too long. Check your connection and try again.',
      retryable: true,
    };
  }

  if (err.request) {
    return { message: "Can't reach the server. Check your internet connection.", retryable: true };
  }

  return { message: err.message || 'Something went wrong.', retryable: true };
};

const StepRow = ({ label, state }) => (
  <View style={styles.stepRow}>
    <View
      style={[
        styles.stepDot,
        state === 'done' && styles.stepDotDone,
        state === 'active' && styles.stepDotActive,
      ]}
    >
      {state === 'done' ? (
        <Ionicons name="checkmark" size={14} color="#fff" />
      ) : state === 'active' ? (
        <ActivityIndicator size="small" color={C.primary} />
      ) : null}
    </View>
    <Text style={[styles.stepLabel, state === 'pending' && { color: C.muted }]}>{label}</Text>
  </View>
);

export default function AIProcessingScreen() {
  const navigation = useNavigation();
  const route = useRoute();

  const {
    uploadEndpoint,
    addEndpoint,
    payload,
    onSuccessRedirect,
    successMessageKey = 'message',
  } = route.params;

  const hasImages = (payload.localImageUris || []).length > 0;
  const hasVideo = !!payload.localVideoUri;
  const hasUpload = hasImages || hasVideo;

  const [status, setStatus] = useState('working'); // working | success | error
  const [step, setStep] = useState(hasUpload ? 'upload' : 'save'); // upload | save
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState('');
  const [retryable, setRetryable] = useState(true);

  const statusRef = useRef('working');
  const uploadedRef = useRef(null); // { images: [], videoUrl } once uploaded
  const abortRef = useRef(null);

  const updateStatus = (next) => {
    statusRef.current = next;
    setStatus(next);
  };

  const publish = useCallback(async () => {
    const controller = new AbortController();
    abortRef.current = controller;

    updateStatus('working');
    setMessage('');

    try {
      // ---- Guard: a listing needs at least one photo and a video -----
      const imageCount =
        (payload.localImageUris || []).length + (payload.externalImageUrls || []).length;
      const hasAnyVideo = !!payload.localVideoUri || !!payload.externalVideoUrl;

      if (imageCount < 1) throw localError('A listing needs at least one photo.');
      if (!hasAnyVideo) throw localError('A listing needs a video.');

      // ---- Step 1: upload device media (only once) -------------------
      if (!uploadedRef.current) {
        let uploaded = { images: [], videoUrl: null };

        if (hasUpload) {
          setStep('upload');
          setProgress(0);

          const form = new FormData();

          (payload.localImageUris || []).forEach((uri, i) => {
            const ext = getExtension(uri, 'jpg');
            form.append('images', {
              uri,
              name: `photo-${i + 1}.${ext}`,
              type: MIME_BY_EXT[ext],
            });
          });

          if (hasVideo) {
            const ext = getExtension(
              payload.localVideoUri,
              EXT_BY_MIME[payload.localVideoMime] || 'mp4'
            );
            form.append('video', {
              uri: payload.localVideoUri,
              name: `property-video.${ext}`,
              type: payload.localVideoMime || MIME_BY_EXT[ext],
            });
          }

          const response = await axios.post(uploadEndpoint, form, {
            headers: {
              'Content-Type': 'multipart/form-data',
              Accept: 'application/json',
            },
            // Stops axios from re-serialising the React Native FormData
            // (a known cause of "Network Error" on file uploads).
            transformRequest: (data) => data,
            signal: controller.signal,
            timeout: UPLOAD_TIMEOUT_MS,
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
            onUploadProgress: (event) => {
              if (event.total) setProgress(event.loaded / event.total);
            },
          });

          uploaded = {
            images: response.data?.images || [],
            videoUrl: response.data?.video?.url || null,
          };

          if (hasImages && !uploaded.images.length) {
            throw localError('Photo upload failed. Please try again.');
          }
          if (hasVideo && !uploaded.videoUrl) {
            throw localError('Video upload failed. Please try again.');
          }
          if (hasImages && uploaded.images.length !== payload.localImageUris.length) {
            throw localError('Some photos did not upload. Please try again.');
          }
        }

        uploadedRef.current = uploaded;
      }

      // ---- Step 2: save the listing ----------------------------------
      setStep('save');

      const {
        localImageUris,
        localVideoUri,
        localVideoMime,
        externalImageUrls,
        externalVideoUrl,
        ...listing
      } = payload;

      const finalImages = [...uploadedRef.current.images, ...(externalImageUrls || [])];
      const finalVideoUrl = uploadedRef.current.videoUrl || externalVideoUrl || null;

      if (!finalImages.length || !finalVideoUrl) {
        // Uploaded media came back incomplete: clear the cache so a retry uploads again.
        uploadedRef.current = null;
        throw localError('Photo or video upload was incomplete. Please try again.');
      }

      const response = await axios.post(
        addEndpoint,
        {
          ...listing,
          images: finalImages,
          videoUrl: finalVideoUrl,
        },
        {
          headers: {
            'Content-Type': 'application/json',
          },
          signal: controller.signal,
          timeout: SAVE_TIMEOUT_MS,
        }
      );

      setMessage(response.data?.[successMessageKey] || 'Your property is now live.');
      updateStatus('success');
    } catch (err) {
      if (axios.isCancel(err) || err.name === 'CanceledError') return;

      const { message: text, retryable: canRetry } = describeError(err);
      setMessage(text);
      setRetryable(canRetry);
      updateStatus('error');
    }
  }, [addEndpoint, hasImages, hasUpload, hasVideo, payload, successMessageKey, uploadEndpoint]);

  // Start once on mount; abort in-flight requests on unmount.
  useEffect(() => {
    publish();
    return () => abortRef.current?.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Confirm before leaving mid-upload (back button, swipe, header).
  useEffect(() => {
    const unsubscribe = navigation.addListener('beforeRemove', (event) => {
      if (statusRef.current !== 'working') return;

      event.preventDefault();
      Alert.alert('Cancel publishing?', 'Your listing has not been published yet.', [
        { text: 'Keep waiting', style: 'cancel' },
        {
          text: 'Cancel upload',
          style: 'destructive',
          onPress: () => {
            abortRef.current?.abort();
            navigation.dispatch(event.data.action);
          },
        },
      ]);
    });

    return unsubscribe;
  }, [navigation]);

  const handleDone = () => {
    if (onSuccessRedirect) {
      navigation.navigate('AgentDashboard', {
        screen: onSuccessRedirect,
        params: { refresh: true },
      });
    } else {
      navigation.goBack();
    }
  };

  const mediaLabel =
    hasImages && hasVideo
      ? 'Uploading photos and video'
      : hasVideo
      ? 'Uploading video'
      : 'Uploading photos';

  const uploadState = step === 'upload' ? 'active' : 'done';
  const saveState = step === 'save' ? 'active' : 'pending';

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.card}>
        {status === 'working' && (
          <>
            <Text style={styles.title}>Publishing your listing</Text>
            <Text style={styles.subtitle}>Please keep the app open until this finishes.</Text>

            <View style={styles.steps}>
              {hasUpload ? <StepRow label={mediaLabel} state={uploadState} /> : null}
              <StepRow label="Saving your listing" state={hasUpload ? saveState : 'active'} />
            </View>

            {step === 'upload' ? (
              <View style={styles.progressWrap}>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${Math.round(progress * 100)}%` }]} />
                </View>
                <Text style={styles.progressText}>{Math.round(progress * 100)}%</Text>
              </View>
            ) : null}
          </>
        )}

        {status === 'success' && (
          <>
            <View style={[styles.badge, { backgroundColor: C.successSoft }]}>
              <Ionicons name="checkmark" size={34} color={C.success} />
            </View>
            <Text style={styles.title}>Listing published</Text>
            <Text style={styles.subtitle}>{message}</Text>
            <TouchableOpacity style={styles.primaryButton} onPress={handleDone} activeOpacity={0.85}>
              <Text style={styles.primaryButtonText}>Done</Text>
            </TouchableOpacity>
          </>
        )}

        {status === 'error' && (
          <>
            <View style={[styles.badge, { backgroundColor: C.dangerSoft }]}>
              <Ionicons name="alert" size={32} color={C.danger} />
            </View>
            <Text style={styles.title}>Couldn't publish</Text>
            <Text style={styles.subtitle}>{message}</Text>

            {uploadedRef.current?.images?.length || uploadedRef.current?.videoUrl ? (
              <Text style={styles.hint}>Your photos are already uploaded and won't be sent again.</Text>
            ) : null}

            {retryable ? (
              <TouchableOpacity style={styles.primaryButton} onPress={publish} activeOpacity={0.85}>
                <Text style={styles.primaryButtonText}>Try again</Text>
              </TouchableOpacity>
            ) : null}

            <TouchableOpacity
              style={retryable ? styles.secondaryButton : styles.primaryButton}
              onPress={() => navigation.goBack()}
              activeOpacity={0.85}
            >
              <Text style={retryable ? styles.secondaryButtonText : styles.primaryButtonText}>
                Edit listing
              </Text>
            </TouchableOpacity>
          </>
        )}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: C.bg, justifyContent: 'center', padding: 20 },
  card: {
    padding: 24,
    borderRadius: 22,
    backgroundColor: C.surface,
    borderWidth: 1,
    borderColor: C.line,
    alignItems: 'center',
  },
  badge: {
    width: 72,
    height: 72,
    borderRadius: 36,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: { fontSize: 20, fontWeight: '800', color: C.ink, textAlign: 'center' },
  subtitle: { marginTop: 8, fontSize: 14.5, lineHeight: 21, color: C.body, textAlign: 'center' },
  hint: { marginTop: 10, fontSize: 12.5, color: C.muted, textAlign: 'center' },

  steps: { alignSelf: 'stretch', marginTop: 22, gap: 12 },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  stepDot: {
    width: 26,
    height: 26,
    borderRadius: 13,
    borderWidth: 2,
    borderColor: C.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepDotActive: { borderColor: C.primary, backgroundColor: C.primarySoft },
  stepDotDone: { borderColor: C.success, backgroundColor: C.success },
  stepLabel: { fontSize: 14.5, fontWeight: '600', color: C.ink },

  progressWrap: { alignSelf: 'stretch', marginTop: 20, flexDirection: 'row', alignItems: 'center', gap: 10 },
  progressTrack: { flex: 1, height: 8, borderRadius: 4, backgroundColor: C.primarySoft, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 4, backgroundColor: C.primary },
  progressText: { width: 40, textAlign: 'right', fontSize: 12.5, fontWeight: '700', color: C.primary },

  primaryButton: {
    alignSelf: 'stretch',
    marginTop: 22,
    height: 50,
    borderRadius: 12,
    backgroundColor: C.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryButtonText: { color: '#fff', fontSize: 15.5, fontWeight: '700' },
  secondaryButton: {
    alignSelf: 'stretch',
    marginTop: 10,
    height: 50,
    borderRadius: 12,
    backgroundColor: C.primarySoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondaryButtonText: { color: C.primary, fontSize: 15.5, fontWeight: '700' },
});