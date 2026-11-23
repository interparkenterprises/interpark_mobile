// src/components/useAvatar.js
//
// Profile-photo flow, in one self-contained module (no import from ProfileKit,
// so there is no circular dependency). ProfileKit re-exports `useAvatar` and
// `AvatarImage`, so Profile.js / AgentProfile.js keep importing from there.
//
//   pick -> crop 1:1 -> resize/encode JPEG -> instant preview -> upload
//        -> verify the saved URL loads -> sync user -> roll back on failure
//
// Returns { avatar, uploading, pick } (same contract as before).
// The Bearer token is added (and refreshed on a 401) by services/axiosSetup.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Image, Linking, Text, View } from 'react-native';
import * as ImagePicker from 'expo-image-picker';
import * as ImageManipulator from 'expo-image-manipulator';
import axios from 'axios';

import { API_BASE_URL } from '../config/api';
import { useAuth } from '../contexts/AuthContext';

/* ------------------------------------------------------------------ */
/* CONFIG                                                              */
/* ------------------------------------------------------------------ */

const AVATAR_MAX_EDGE = 512;
const AVATAR_JPEG_QUALITY = 0.8;
const UPLOAD_TIMEOUT_MS = 60000;
const RETRY_DELAY_MS = 1500;

// HEIC/HEIF are accepted here because we always re-encode to JPEG before upload.
const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];
const MIME_ALIASES = { 'image/jpg': 'image/jpeg', 'image/pjpeg': 'image/jpeg' };
const MIME_BY_EXT = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
};

/* ------------------------------------------------------------------ */
/* HELPERS                                                             */
/* ------------------------------------------------------------------ */

const safeText = (v) => (v === null || v === undefined ? '' : String(v));

const firstFilled = (...values) => {
  const hit = values.find((v) => v !== undefined && v !== null && String(v).trim() !== '');
  return hit === undefined ? '' : String(hit).trim();
};

/*
 * Makes whatever URL the server returns loadable from this device:
 *  - relative path            -> API_BASE_URL + path
 *  - localhost / LAN host     -> API_BASE_URL host
 *  - http on an https API host -> https (Android blocks cleartext)
 */
const resolveUrl = (url) => {
  let u = safeText(url).trim();
  if (!u || /^(data|file|content):/i.test(u)) return u;

  const base = safeText(API_BASE_URL).replace(/\/+$/, '');

  if (!/^https?:\/\//i.test(u)) return `${base}${u.startsWith('/') ? '' : '/'}${u}`;

  u = u.replace(/^https?:\/\/(localhost|127\.0\.0\.1|10\.0\.2\.2)(:\d+)?/i, base);

  if (/^https:/i.test(base)) {
    const baseHost = base.replace(/^https?:\/\//i, '').toLowerCase();
    if (u.toLowerCase().startsWith(`http://${baseHost}`)) u = `https://${u.slice(7)}`;
  }
  return u;
};

/* The upload response may name the URL a few different ways. */
const extractAvatarUrl = (data) =>
  firstFilled(data?.avatar, data?.avatarUrl, data?.url, data?.user?.avatar, data?.profile?.avatar, data?.data?.avatar);

/* A URL the backend built from a missing value, e.g. ".../undefined". */
const isBadUrl = (u) => /\/(undefined|null)(\?.*)?$/i.test(safeText(u));

const pickedType = (asset) => {
  const source = safeText(asset?.fileName || asset?.uri).split('?')[0];
  const ext = source.includes('.') ? source.split('.').pop().toLowerCase() : '';
  const declared = safeText(asset?.mimeType).toLowerCase();
  return MIME_ALIASES[declared] || declared || MIME_BY_EXT[ext] || 'image/jpeg';
};

/*
 * Cap the long edge at 512 px, keep the aspect ratio (only ONE dimension is
 * given, so nothing is stretched), never upscale, and always output JPEG
 * (this also converts HEIC). Throws if it fails: we never upload an
 * unprocessed original.
 */
const prepareForUpload = async (asset) => {
  const { width, height } = asset;
  const actions = [];

  if (width && height) {
    if (Math.max(width, height) > AVATAR_MAX_EDGE) {
      actions.push({ resize: width >= height ? { width: AVATAR_MAX_EDGE } : { height: AVATAR_MAX_EDGE } });
    }
  } else {
    actions.push({ resize: { width: AVATAR_MAX_EDGE } });
  }

  const result = await ImageManipulator.manipulateAsync(asset.uri, actions, {
    compress: AVATAR_JPEG_QUALITY,
    format: ImageManipulator.SaveFormat.JPEG,
  });
  return result.uri;
};

const messageForError = (error) => {
  const status = error?.response?.status;
  const serverMessage = error?.response?.data?.error;

  if (typeof serverMessage === 'string' && serverMessage.trim()) return serverMessage;
  if (error?.code === 'ECONNABORTED' || /timeout/i.test(error?.message || '')) {
    return 'The upload took too long. Check your connection and try again.';
  }
  if (!error?.response && error?.isAxiosError) {
    return 'Could not reach the server. Check your connection and try again.';
  }
  if (status === 401) return 'Your session expired. Please sign in again.';
  if (status === 403) return 'You can only change your own photo.';
  if (status === 413) return 'That photo is too large for the server. Try a different one.';
  if (status === 415) return 'That photo format is not supported. Try a JPEG or PNG.';
  if (status === 429) return 'Too many attempts. Please wait a minute and try again.';
  if (status >= 500) return 'Our server had a problem. Please try again in a moment.';
  return error?.message && !error?.response ? error.message : 'Could not upload your photo. Please try again.';
};

/* ------------------------------------------------------------------ */
/* UPLOAD                                                              */
/* ------------------------------------------------------------------ */

const sendOnce = async (userId, uri) => {
  const form = new FormData();
  form.append('avatar', { uri, type: 'image/jpeg', name: `avatar-${Date.now()}.jpg` });

  const { data } = await axios({
    method: 'post',
    url: `${API_BASE_URL}/api/auth/upload-avatar/${userId}`,
    data: form,
    headers: { 'Content-Type': 'multipart/form-data', Accept: 'application/json' },
    transformRequest: (body) => body, // send FormData untouched
    timeout: UPLOAD_TIMEOUT_MS,
  });

  const url = resolveUrl(extractAvatarUrl(data));
  if (!url) {
    console.warn('Avatar: unexpected upload response:', data);
    throw new Error('The server did not return the new photo URL.');
  }
  if (isBadUrl(url)) throw new Error('The server saved an invalid photo URL. Please contact support.');
  return url;
};

/* One retry, only for genuine network failures / timeouts. */
const uploadAvatar = async (userId, uri) => {
  try {
    return await sendOnce(userId, uri);
  } catch (error) {
    const transient = !error?.response && (error?.isAxiosError || error?.code === 'ECONNABORTED');
    if (!transient) throw error;
    console.warn('Avatar: transient upload failure, retrying once…');
    await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
    return sendOnce(userId, uri);
  }
};

/* ------------------------------------------------------------------ */
/* HOOK                                                                */
/* ------------------------------------------------------------------ */

export function useAvatar(user) {
  const { checkAuthState, refreshUser } = useAuth();
  const sync = refreshUser || checkAuthState;

  // `override` is what we show instead of user.avatar right after a pick.
  //   uri  = local file (while uploading) or the verified saved URL
  //   base = user.avatar at the time, so we know when the server has caught up
  const [override, setOverride] = useState(null);
  const [brokenUrl, setBrokenUrl] = useState(null);
  const [uploading, setUploading] = useState(false);
  const busyRef = useRef(false); // ref, so rapid taps cannot start two uploads

  const resolved = resolveUrl(firstFilled(user?.avatar));
  const remoteUrl = isBadUrl(resolved) ? '' : resolved;
  const remoteRef = useRef(remoteUrl);
  remoteRef.current = remoteUrl;

  // A different account must never see the previous account's photo.
  useEffect(() => {
    setOverride(null);
    setBrokenUrl(null);
  }, [user?.id]);

  // Drop the override once user.avatar has changed (server caught up, or it was
  // changed on another device). Waits until the upload has finished.
  useEffect(() => {
    if (uploading || !override) return;
    if (remoteUrl !== override.base) setOverride(null);
  }, [remoteUrl, uploading, override]);

  // Check the saved photo really loads; otherwise fall back to the initial.
  useEffect(() => {
    if (!remoteUrl) return undefined;
    let cancelled = false;
    Image.prefetch(remoteUrl)
      .then(() => !cancelled && setBrokenUrl(null))
      .catch(() => {
        if (cancelled) return;
        console.warn('Avatar: saved photo does not load:', remoteUrl);
        setBrokenUrl(remoteUrl);
      });
    return () => {
      cancelled = true;
    };
  }, [remoteUrl]);

  const avatar = override?.uri || (remoteUrl && remoteUrl !== brokenUrl ? remoteUrl : null);

  const pick = useCallback(async () => {
    if (busyRef.current) return;
    if (!user?.id) {
      Alert.alert('Not signed in', 'Sign in again to change your photo.');
      return;
    }

    // The system photo picker (iOS PHPicker / Android Photo Picker) needs no
    // library permission, so we do not gate on one.
    let result;
    try {
      result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.9, // we compress ourselves below
      });
    } catch (error) {
      console.error('Avatar: picker failed:', error);
      if (/permission/i.test(String(error?.message))) {
        Alert.alert('Photo access needed', 'Allow Interpark to access your photos in Settings.', [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open Settings', onPress: () => Linking.openSettings() },
        ]);
      } else {
        Alert.alert('Something went wrong', 'Could not open your photo library.');
      }
      return;
    }
    if (result.canceled) return;

    const picked = result.assets?.[0];
    if (!picked?.uri) {
      Alert.alert('Invalid image', 'The selected image could not be read.');
      return;
    }
    if (!ACCEPTED_TYPES.includes(pickedType(picked))) {
      Alert.alert('Unsupported image', 'Choose a JPEG, PNG or WebP photo.');
      return;
    }

    const previous = override;
    const base = remoteRef.current;
    busyRef.current = true;
    setUploading(true);
    setOverride({ uri: picked.uri, base }); // instant preview

    try {
      const uri = await prepareForUpload(picked);
      const savedUrl = await uploadAvatar(user.id, uri);
      console.log('Avatar saved at:', savedUrl);

      // Swap the local preview for the server copy only once it is proven to load.
      try {
        await Image.prefetch(savedUrl);
        setOverride({ uri: savedUrl, base });
      } catch {
        console.warn('Avatar: uploaded, but the saved URL does not load. Check bucket ACL / public URL:', savedUrl);
      }

      try {
        await sync?.();
      } catch (error) {
        console.warn('Avatar: user sync failed:', error?.message || error);
      }
      Alert.alert('Photo updated', 'Your profile photo has been changed.');
    } catch (error) {
      console.error('Avatar upload failed:', error?.response?.status, error?.response?.data || error?.message || error);
      setOverride(previous); // roll back
      Alert.alert('Upload failed', messageForError(error));
    } finally {
      busyRef.current = false;
      setUploading(false);
    }
  }, [user?.id, override, sync]);

  return { avatar, uploading, pick };
}

/* ------------------------------------------------------------------ */
/* IMAGE                                                               */
/* ------------------------------------------------------------------ */

/* Photo with an initial fallback, so a failed load never leaves a blank circle. */
export const AvatarImage = ({ uri, initial, style, fallbackStyle, textStyle }) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [uri]);

  if (uri && !failed) {
    return (
      <Image source={{ uri }} style={style} onError={() => setFailed(true)} accessibilityIgnoresInvertColors />
    );
  }
  return (
    <View style={[style, fallbackStyle]}>
      <Text style={textStyle}>{initial}</Text>
    </View>
  );
};