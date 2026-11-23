// src/contexts/CallContext.js
//
// In-app voice calls (Agora). Mount <CallProvider> ONCE, inside AuthProvider
// and SafeAreaProvider, so incoming calls ring on every screen:
//
//   <AuthProvider><SafeAreaProvider><CallProvider>{app}</CallProvider>...
//
// Phases: idle -> outgoing | incoming -> connecting -> active -> ended -> idle
//
// Ringing travels over the shared socket (call_incoming ...). The audio itself
// goes through Agora, with a short-lived token from POST /api/calls/*.

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Alert, PermissionsAndroid, Platform, Vibration } from 'react-native';
import axios from 'axios';

import { useAuth } from './AuthContext';
import { API_BASE_URL } from '../config/api';
import { connectSocket, getSocket } from '../services/socket';
import CallOverlay from '../components/call/CallOverlay';
import { normalizeProfile, roleLabelFor } from '../utils/chat';

const RING_TIMEOUT_MS = 45000;
const ENDED_SCREEN_MS = 1600;
const IDLE = { phase: 'idle' };

const CallContext = createContext({ call: IDLE, busy: false, startCall: async () => {} });
export const useCall = () => useContext(CallContext);

/*
 * Agora is a native module. It is loaded lazily so the app still starts (and
 * calling is simply switched off) in Expo Go or any build that does not
 * include it.
 */
let agoraModule;
const loadAgora = () => {
  if (agoraModule === undefined) {
    try {
      // eslint-disable-next-line global-require
      agoraModule = require('react-native-agora');
    } catch {
      agoraModule = null;
    }
  }
  return agoraModule;
};

const warnNoCalling = () =>
  Alert.alert(
    'Calling not available',
    'In-app calls need the Interpark development build. Use the phone or WhatsApp option for now.'
  );

const api = (path) => `${API_BASE_URL}/api/calls${path}`;

const ensureMicPermission = async () => {
  if (Platform.OS !== 'android') return true; // iOS asks on first use (Info.plist text required)
  try {
    const result = await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO, {
      title: 'Microphone access',
      message: 'Interpark needs the microphone so the other person can hear you.',
      buttonPositive: 'Allow',
      buttonNegative: 'Not now',
    });
    if (result === PermissionsAndroid.RESULTS.GRANTED) return true;
  } catch {
    /* fall through */
  }
  Alert.alert('Microphone needed', 'Allow microphone access in Settings to make calls.');
  return false;
};

export function CallProvider({ children }) {
  const { user } = useAuth();
  const userId = user?.id ? String(user.id) : null;

  const [call, setCall] = useState(IDLE);
  const callRef = useRef(IDLE); // always-current copy for socket handlers and timers
  const engineRef = useRef(null);
  const ringTimer = useRef(null);
  const tickTimer = useRef(null);
  const closeTimer = useRef(null);

  const update = useCallback((patch) => {
    callRef.current = { ...callRef.current, ...patch };
    setCall(callRef.current);
  }, []);

  const clearTimers = useCallback(() => {
    clearTimeout(ringTimer.current);
    clearInterval(tickTimer.current);
    Vibration.cancel();
  }, []);

  const releaseEngine = useCallback(() => {
    const engine = engineRef.current;
    engineRef.current = null;
    if (!engine) return;
    try {
      engine.leaveChannel();
    } catch {
      /* already left */
    }
    try {
      engine.release();
    } catch {
      /* already released */
    }
  }, []);

  /* Stops everything and shows a short closing message before going idle. */
  const finish = useCallback(
    (message = '') => {
      clearTimers();
      releaseEngine();
      clearTimeout(closeTimer.current);
      if (!message || callRef.current.phase === 'idle') {
        callRef.current = IDLE;
        setCall(IDLE);
        return;
      }
      update({ phase: 'ended', message });
      closeTimer.current = setTimeout(() => {
        callRef.current = IDLE;
        setCall(IDLE);
      }, ENDED_SCREEN_MS);
    },
    [clearTimers, releaseEngine, update]
  );

  const sendEnd = useCallback((callId, reason) => {
    if (callId) axios.post(api(`/${callId}/end`), { reason }).catch(() => {});
  }, []);

  const markActive = useCallback(() => {
    if (callRef.current.phase === 'active' || callRef.current.phase === 'ended') return;
    clearTimeout(ringTimer.current);
    Vibration.cancel();
    update({ phase: 'active', seconds: 0 });
    clearInterval(tickTimer.current);
    tickTimer.current = setInterval(() => {
      update({ seconds: (callRef.current.seconds || 0) + 1 });
    }, 1000);
  }, [update]);

  /* ---------- Agora ---------- */

  const joinChannel = useCallback(
    ({ appId, token, channel, uid }) => {
      const { createAgoraRtcEngine, ChannelProfileType, ClientRoleType } = loadAgora();
      const engine = createAgoraRtcEngine();
      engineRef.current = engine;

      engine.initialize({
        appId,
        channelProfile: ChannelProfileType.ChannelProfileCommunication,
      });

      engine.registerEventHandler({
        // The other person is in the channel: audio is flowing both ways.
        onUserJoined: () => markActive(),
        onUserOffline: () => {
          const { callId, phase } = callRef.current;
          if (phase === 'idle' || phase === 'ended') return;
          sendEnd(callId, 'hangup');
          finish('Call ended');
        },
        onError: (err, msg) => console.warn('Agora error:', err, msg),
      });

      engine.enableAudio();
      engine.setEnableSpeakerphone(false);
      engine.joinChannel(token, channel, uid, {
        clientRoleType: ClientRoleType.ClientRoleBroadcaster,
        publishMicrophoneTrack: true,
        autoSubscribeAudio: true,
      });
    },
    [finish, markActive, sendEnd]
  );

  /* ---------- Actions ---------- */

  const hangUp = useCallback(
    (reason) => {
      const c = callRef.current;
      if (c.phase === 'idle' || c.phase === 'ended') return;
      const why = reason || (c.phase !== 'active' && c.direction === 'out' ? 'cancelled' : 'hangup');
      sendEnd(c.callId, why);
      finish(why === 'no_answer' ? 'No answer' : '');
    },
    [finish, sendEnd]
  );

  const startCall = useCallback(
    async ({ chatRoomId, peerId, name, avatar, subtitle }) => {
      if (callRef.current.phase !== 'idle') return;
      if (!loadAgora()) {
        warnNoCalling();
        return;
      }
      if (!getSocket()?.connected) {
        Alert.alert('You are offline', 'Connect to the internet to make a call.');
        return;
      }
      if (!(await ensureMicPermission())) return;

      clearTimeout(closeTimer.current);
      callRef.current = {
        phase: 'outgoing',
        direction: 'out',
        chatRoomId,
        peerId,
        peerName: name,
        peerAvatar: avatar,
        subtitle,
        muted: false,
        speaker: false,
        accepted: false,
        seconds: 0,
      };
      setCall(callRef.current);

      try {
        const { data } = await axios.post(api('/start'), { chatRoomId }, { timeout: 15000 });

        // The user cancelled while the request was in flight.
        if (callRef.current.phase !== 'outgoing') {
          sendEnd(data.callId, 'cancelled');
          return;
        }

        update({ callId: data.callId });
        joinChannel(data);
        ringTimer.current = setTimeout(() => hangUp('no_answer'), RING_TIMEOUT_MS);
      } catch (err) {
        const status = err?.response?.status;
        const code = err?.response?.data?.code;
        finish();
        if (code === 'PAYMENT_REQUIRED') {
          Alert.alert('Subscription needed', 'Subscribe to call agents and landlords.');
        } else if (status === 409) {
          Alert.alert('Line busy', 'They are on another call. Try again in a moment.');
        } else if (status === 503) {
          Alert.alert('Calling unavailable', 'Calling is not available right now.');
        } else {
          Alert.alert('Call failed', 'We could not start the call. Please try again.');
        }
      }
    },
    [finish, hangUp, joinChannel, sendEnd, update]
  );

  const acceptCall = useCallback(async () => {
    const c = callRef.current;
    if (c.phase !== 'incoming') return;

    clearTimeout(ringTimer.current);
    Vibration.cancel();

    if (!loadAgora()) {
      axios.post(api(`/${c.callId}/decline`)).catch(() => {});
      finish();
      warnNoCalling();
      return;
    }

    if (!(await ensureMicPermission())) {
      axios.post(api(`/${c.callId}/decline`)).catch(() => {});
      finish();
      return;
    }

    update({ phase: 'connecting' });
    try {
      const { data } = await axios.post(api(`/${c.callId}/accept`), null, { timeout: 15000 });
      joinChannel(data);
    } catch (err) {
      finish(err?.response?.status === 409 ? 'This call has ended' : 'Could not join the call');
    }
  }, [finish, joinChannel, update]);

  const declineCall = useCallback(() => {
    const c = callRef.current;
    if (c.phase !== 'incoming') return;
    axios.post(api(`/${c.callId}/decline`)).catch(() => {});
    finish();
  }, [finish]);

  const toggleMute = useCallback(() => {
    const next = !callRef.current.muted;
    try {
      engineRef.current?.muteLocalAudioStream(next);
    } catch {
      /* engine gone */
    }
    update({ muted: next });
  }, [update]);

  const toggleSpeaker = useCallback(() => {
    const next = !callRef.current.speaker;
    try {
      engineRef.current?.setEnableSpeakerphone(next);
    } catch {
      /* engine gone */
    }
    update({ speaker: next });
  }, [update]);

  /* ---------- Incoming calls and call events (socket) ---------- */

  useEffect(() => {
    if (!userId) return undefined;
    const socket = connectSocket();

    const loadCallerProfile = async (payload) => {
      // The caller sits on the owner side -> read the agent profile, else the client profile.
      const path = payload.callerSide === 'owner' ? 'agent-profile' : 'client-profile';
      try {
        const { data } = await axios.get(`${API_BASE_URL}/api/auth/${path}/${payload.callerId}`, {
          timeout: 15000,
        });
        if (callRef.current.callId !== payload.callId) return;
        const p = normalizeProfile(data);
        update({ peerName: p.name, peerAvatar: p.avatar, peerRole: roleLabelFor(p.role, '') });
      } catch {
        /* the fallback label stays */
      }
    };

    const onIncoming = (p) => {
      if (!p?.callId || !p?.callerId) return;
      if (callRef.current.phase !== 'idle') {
        axios.post(api(`/${p.callId}/decline`)).catch(() => {}); // already on a call
        return;
      }
      clearTimeout(closeTimer.current);
      callRef.current = {
        phase: 'incoming',
        direction: 'in',
        callId: p.callId,
        chatRoomId: p.chatRoomId,
        peerId: p.callerId,
        peerName: '',
        peerRole: p.callerSide === 'owner' ? 'Agent / Landlord' : 'Client',
        muted: false,
        speaker: false,
        seconds: 0,
      };
      setCall(callRef.current);
      Vibration.vibrate([0, 600, 400], true);
      ringTimer.current = setTimeout(() => finish('Missed call'), RING_TIMEOUT_MS);
      loadCallerProfile(p);
    };

    const onAccepted = (p) => {
      if (callRef.current.callId === p?.callId && callRef.current.phase === 'outgoing') {
        update({ accepted: true });
      }
    };

    const onDeclined = (p) => {
      if (callRef.current.callId !== p?.callId) return;
      finish('Call declined');
    };

    const onEnded = (p) => {
      const c = callRef.current;
      if (c.callId !== p?.callId || c.phase === 'idle' || c.phase === 'ended') return;
      finish(c.phase === 'incoming' ? 'Missed call' : 'Call ended');
    };

    socket.on('call_incoming', onIncoming);
    socket.on('call_accepted', onAccepted);
    socket.on('call_declined', onDeclined);
    socket.on('call_ended', onEnded);

    return () => {
      socket.off('call_incoming', onIncoming);
      socket.off('call_accepted', onAccepted);
      socket.off('call_declined', onDeclined);
      socket.off('call_ended', onEnded);
    };
  }, [userId, finish, update]);

  // Leaving the app tree (sign-out) must not leave a live call behind.
  useEffect(
    () => () => {
      clearTimers();
      clearTimeout(closeTimer.current);
      const c = callRef.current;
      if (c.callId && c.phase !== 'idle' && c.phase !== 'ended') sendEnd(c.callId, 'hangup');
      releaseEngine();
    },
    [clearTimers, releaseEngine, sendEnd]
  );

  const value = useMemo(
    () => ({ call, busy: call.phase !== 'idle', startCall }),
    [call, startCall]
  );

  return (
    <CallContext.Provider value={value}>
      {children}
      <CallOverlay
        call={call}
        onAccept={acceptCall}
        onDecline={declineCall}
        onHangUp={() => hangUp()}
        onMute={toggleMute}
        onSpeaker={toggleSpeaker}
      />
    </CallContext.Provider>
  );
}