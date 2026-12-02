import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  deleteDoc,
  collection,
  query,
  where,
  onSnapshot,
  writeBatch,
  serverTimestamp,
  Timestamp,
} from 'firebase/firestore';
import {
  db,
  auth,
  googleProvider,
  OperationType,
  handleFirestoreError,
  isFirestoreQuotaError,
} from './firebase';
import {
  Phone,
  Video,
  Bell,
  Check,
  ChevronRight,
  FileText,
  Home,
  Users,
  MoreVertical,
  MessageSquare,
  ShieldCheck,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  VideoOff,
  PhoneOff,
  ArrowLeft,
  Sliders,
  RefreshCw,
  PhoneIncoming,
  PhoneOutgoing,
  User,
  Settings,
  UserPlus,
  X,
  Lock,
  Globe,
  Headphones,
  LogOut,
  AtSign,
  Search,
  AlertCircle,
  CheckCircle2,
  CloudCheck,
  Send,
  Clock,
  CheckCheck,
  Info,
  Smile,
  Paperclip,
  Star,
  Pencil,
  Copy,
  Radio,
  EyeOff,
  ChevronUp,
  Ban,
  Music,
  Play,
  Square,
  Reply,
  Trash2,
} from 'lucide-react';

type BottomTab = 'home' | 'profile' | 'contacts' | 'talkie' | 'chat';
type ActiveScreen =
  | 'main'
  | 'add-contact'
  | 'contact-detail'
  | 'walkie-talkie'
  | 'incoming'
  | 'audio-call'
  | 'video-call'
  | 'settings'
  | 'notifications'
  | 'blocked-contacts'
  | 'privacy-policy';
type NetworkQuality = 'excellent' | 'medium' | 'weak';

interface ContactItem {
  id: string;
  name: string;
  username: string;
  initial: string;
  avatarColor: string;
}

interface CallHistoryItem {
  id: string;
  contactName: string;
  username: string;
  initial: string;
  avatarColor: string;
  callType: 'audio' | 'video' | 'incoming';
  timeLabel: string;
}

interface ChatMessageReply {
  id: string;
  sender: 'me' | 'them';
  senderName: string;
  text: string;
}

interface ChatMessage {
  id: string;
  sender: 'me' | 'them';
  text: string;
  time: string;
  attachmentUrl?: string;
  attachmentName?: string;
  attachmentType?: 'image' | 'video' | 'file';
  replyTo?: ChatMessageReply;
  myReaction?: string;
  theirReaction?: string;
}

interface DirectoryUser {
  username: string;
  name: string;
  avatarColor: string;
}

interface IncomingCallPayload {
  callId: string;
  callerUid: string;
  callerUsername: string;
  callerName: string;
  calleeUid: string;
  calleeUsername: string;
  callType: 'audio' | 'video';
  offerSdp: string;
}

function buildRtcConfig(): RTCConfiguration {
  const iceServers: RTCIceServer[] = [
    {
      urls: [
        'stun:stun.cloudflare.com:3478',
        'stun:stun.l.google.com:19302',
        'stun:stun1.l.google.com:19302',
        'stun:stun2.l.google.com:19302',
        'stun:global.stun.twilio.com:3478',
      ],
    },
  ];

  // Optional custom TURN relay (e.g., Metered Open Relay / Cloudflare TURN over TCP/TLS 443)
  const turnUrl = (import.meta.env.VITE_TURN_URL as string | undefined)?.trim();
  const turnUsername = (import.meta.env.VITE_TURN_USERNAME as string | undefined)?.trim();
  const turnCredential = (import.meta.env.VITE_TURN_CREDENTIAL as string | undefined)?.trim();
  if (turnUrl) {
    const urls = turnUrl
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      iceServers.push({
        urls,
        ...(turnUsername ? { username: turnUsername } : {}),
        ...(turnCredential ? { credential: turnCredential } : {}),
      });
    }
  }

  return {
    iceServers,
    bundlePolicy: 'max-bundle',
    rtcpMuxPolicy: 'require',
    iceCandidatePoolSize: 10,
  };
}

const RTC_CONFIG: RTCConfiguration = buildRtcConfig();

type AdaptiveCallProfile = 'hd' | 'lowdata' | 'ultralow';

interface NetworkConnectionLike {
  effectiveType?: string;
  downlink?: number;
  rtt?: number;
  saveData?: boolean;
  addEventListener?: (type: string, listener: () => void) => void;
  removeEventListener?: (type: string, listener: () => void) => void;
}

function getBrowserNetworkConnection(): NetworkConnectionLike | undefined {
  if (typeof navigator === 'undefined') return undefined;
  const nav = navigator as Navigator & {
    connection?: NetworkConnectionLike;
    mozConnection?: NetworkConnectionLike;
    webkitConnection?: NetworkConnectionLike;
  };
  return nav.connection || nav.mozConnection || nav.webkitConnection;
}

// Classify local device link into 3 automatic gears: 'hd' (4G/5G/Wi-Fi), 'lowdata' (3G/Data Saver), 'ultralow' (2G/extreme)
function getDeviceNetworkProfile(): AdaptiveCallProfile {
  const conn = getBrowserNetworkConnection();
  if (!conn) return 'hd';
  const eff = (conn.effectiveType || '').toLowerCase();
  if (
    eff === 'slow-2g' ||
    eff === '2g' ||
    (typeof conn.downlink === 'number' && conn.downlink > 0 && conn.downlink < 0.25) ||
    (typeof conn.rtt === 'number' && conn.rtt > 600)
  ) {
    return 'ultralow';
  }
  if (
    conn.saveData === true ||
    eff === '3g' ||
    (typeof conn.downlink === 'number' && conn.downlink > 0 && conn.downlink < 0.75) ||
    (typeof conn.rtt === 'number' && conn.rtt > 350)
  ) {
    return 'lowdata';
  }
  return 'hd';
}

// Pure native Hardware AEC & Noise Suppression constraints:
// Avoids forcing sampleRate/voiceIsolation/legacy goog* flags that break Android VOICE_COMMUNICATION
// hardware Acoustic Echo Cancellation (which causes voice echo loopback & audio routing glitches).
function buildVoiceIsolationAudioConstraints(enableNoiseCut: boolean): MediaTrackConstraints {
  return {
    echoCancellation: true,
    noiseSuppression: enableNoiseCut,
    autoGainControl: false,
    channelCount: 1,
  };
}

// 3-Gear Opus SDP tuning (keeps voice natural & non-robotic at every tier):
// - HD (fast net): 40kbps fullband 48kHz voice, 20ms frames, In-Band FEC, dtx=0
// - Low-Data (weak 3G/4G): 16kbps crisp voice, 20ms frames, In-Band FEC, DTX silence saving
// - Ultra-Low (2G/1-bar): 10kbps clear natural SIM-call voice (~1.25 KB/s, above robotic threshold), In-Band FEC, DTX
function optimizeOpusSdp(sdp: string, profile: AdaptiveCallProfile = 'hd'): string {
  if (!sdp) return sdp;
  try {
    const eol = sdp.includes('\r\n') ? '\r\n' : '\n';
    const lines = sdp.split(eol);
    let opusPayloadType: string | null = null;
    let rtpmapIndex = -1;
    let audioSectionStart = -1;
    let audioSectionEnd = lines.length;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith('m=audio ')) {
        audioSectionStart = i;
      } else if (audioSectionStart !== -1 && line.startsWith('m=')) {
        audioSectionEnd = i;
        break;
      }
      if (audioSectionStart !== -1) {
        const opusMatch = line.match(/^a=rtpmap:(\d+)\s+opus\/48000\/2/i);
        if (opusMatch) {
          opusPayloadType = opusMatch[1];
          rtpmapIndex = i;
        }
      }
    }

    if (!opusPayloadType || audioSectionStart === -1) return sdp;

    const targetBitrate = profile === 'ultralow' ? '16000' : profile === 'lowdata' ? '24000' : '40000';

    // Always keep dtx=0 so continuous smooth RTP audio keeps mobile Hardware AEC & NetEQ in sync
    const desiredParams: Record<string, string> = {
      minptime: '20',
      useinbandfec: '1',
      maxaveragebitrate: targetBitrate,
      maxplaybackrate: '48000',
      stereo: '0',
      'sprop-stereo': '0',
      dtx: '0',
    };

    const fmtpPrefix = `a=fmtp:${opusPayloadType} `;
    const fmtpIndex = lines.findIndex(
      (l, idx) => idx > audioSectionStart && idx < audioSectionEnd && l.startsWith(fmtpPrefix)
    );

    if (fmtpIndex !== -1) {
      const existingRaw = lines[fmtpIndex].slice(fmtpPrefix.length).trim();
      const paramMap = new Map<string, string>();
      existingRaw.split(';').forEach((part) => {
        const trimmed = part.trim();
        if (!trimmed) return;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx > 0) {
          paramMap.set(trimmed.slice(0, eqIdx).trim(), trimmed.slice(eqIdx + 1).trim());
        }
      });
      paramMap.delete('usedtx');
      Object.entries(desiredParams).forEach(([k, v]) => paramMap.set(k, v));
      const merged = Array.from(paramMap.entries())
        .map(([k, v]) => `${k}=${v}`)
        .join(';');
      lines[fmtpIndex] = `${fmtpPrefix}${merged}`;
    } else if (rtpmapIndex !== -1) {
      const merged = Object.entries(desiredParams)
        .map(([k, v]) => `${k}=${v}`)
        .join(';');
      lines.splice(rtpmapIndex + 1, 0, `${fmtpPrefix}${merged}`);
    }

    return lines.join(eol);
  } catch {
    return sdp;
  }
}

// Keep native WebRTC NetEQ adaptive jitter buffer untouched (no playoutDelayHint/jitterBufferTarget overrides)
// so Chrome never locks into a 2-4s runaway underrun buffer on mobile networks.
function configureReceiverJitterBuffer(_receiver: RTCRtpReceiver | undefined) {
  // Intentionally left to native WebRTC NetEQ hardware clock
}

// Dynamically switch VIDEO sender bitrates on gear transitions (HD <-> Low-Data <-> Ultra-Low)
// Never call setParameters() on the live AUDIO sender mid-call, because reconfiguring the mobile
// Opus hardware encoder mid-speech causes 1s voice dropouts and resets the hardware AEC delay lock.
async function applyAdaptiveCallProfile(
  pc: RTCPeerConnection,
  profile: AdaptiveCallProfile
) {
  const videoMaxBitrate = profile === 'ultralow' ? 35000 : profile === 'lowdata' ? 95000 : 450000;
  const videoMaxFramerate = profile === 'ultralow' ? 6 : profile === 'lowdata' ? 12 : 24;
  const videoScaleDown = profile === 'ultralow' ? 4 : profile === 'lowdata' ? 2 : 1;

  for (const sender of pc.getSenders()) {
    if (!sender.track || sender.track.kind !== 'video') continue;
    try {
      const params = sender.getParameters();
      if (!params.encodings || params.encodings.length === 0) {
        params.encodings = [{}];
      }
      const enc = params.encodings[0] as RTCRtpEncodingParameters & {
        priority?: 'very-low' | 'low' | 'medium' | 'high';
        networkPriority?: 'very-low' | 'low' | 'medium' | 'high';
      };

      enc.maxBitrate = videoMaxBitrate;
      enc.maxFramerate = videoMaxFramerate;
      enc.scaleResolutionDownBy = videoScaleDown;
      enc.priority = profile === 'ultralow' ? 'very-low' : profile === 'lowdata' ? 'low' : 'medium';
      enc.networkPriority = profile === 'ultralow' ? 'very-low' : 'low';
      try {
        await sender.setParameters(params);
      } catch {
        const fallbackParams = sender.getParameters();
        if (!fallbackParams.encodings || fallbackParams.encodings.length === 0) {
          fallbackParams.encodings = [{}];
        }
        fallbackParams.encodings[0].maxBitrate = videoMaxBitrate;
        fallbackParams.encodings[0].maxFramerate = videoMaxFramerate;
        fallbackParams.encodings[0].scaleResolutionDownBy = videoScaleDown;
        await sender.setParameters(fallbackParams);
      }
    } catch {
      // Ignore if peer connection is closed or browser rejects optional sender parameters
    }
  }
}

// 3-Gear Dual-Side Auto-Adaptive Engine:
// Monitors BOTH local & remote network health via WebRTC getStats() + navigator.connection.
// Shifts DOWN immediately (HD -> Low-Data -> Ultra-Low) on congestion; recovers smoothly step-by-step (3 clean checks per gear).
function attachAdaptiveNetworkMonitor(
  pc: RTCPeerConnection,
  onProfileChange?: (profile: AdaptiveCallProfile) => void
): () => void {
  let activeProfile: AdaptiveCallProfile = getDeviceNetworkProfile();
  let cleanStreak = 0;
  let stopped = false;

  let prevInboundLost = 0;
  let prevInboundReceived = 0;
  let prevRemoteLost = 0;
  let prevRemoteSent = 0;
  let hasBaseline = false;

  const isPeerClosed = () => pc.signalingState === 'closed';

  const shiftProfile = (nextProfile: AdaptiveCallProfile, forceApply = false) => {
    if (stopped || isPeerClosed()) return;
    if (!forceApply && nextProfile === activeProfile) return;
    activeProfile = nextProfile;
    if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
      void applyAdaptiveCallProfile(pc, nextProfile);
    }
    onProfileChange?.(nextProfile);
  };

  // Report initial profile to UI without calling setParameters before ICE/SDP connects
  onProfileChange?.(activeProfile);

  const evaluateStats = async () => {
    if (stopped || isPeerClosed()) return;

    if (pc.iceConnectionState !== 'connected' && pc.iceConnectionState !== 'completed') {
      return;
    }

    const deviceTier = getDeviceNetworkProfile();
    if (deviceTier === 'ultralow') {
      cleanStreak = 0;
      shiftProfile('ultralow');
      return;
    }

    try {
      const stats = await pc.getStats();
      if (stopped || isPeerClosed()) return;

      let inboundLost = 0;
      let inboundReceived = 0;
      let inboundJitter = 0;

      let remoteLost = 0;
      let remoteJitter = 0;
      let remoteRtt = 0;
      let outboundSent = 0;

      let pairRtt = 0;
      let availableOutgoingBitrate = 0;

      stats.forEach((report) => {
        const r = report as Record<string, unknown>;
        const kind = r.kind || r.mediaType;

        if (report.type === 'inbound-rtp' && kind === 'audio') {
          if (typeof r.packetsLost === 'number') inboundLost += Math.max(0, r.packetsLost);
          if (typeof r.packetsReceived === 'number') inboundReceived += Math.max(0, r.packetsReceived);
          if (typeof r.jitter === 'number') inboundJitter = Math.max(inboundJitter, r.jitter);
        } else if (report.type === 'outbound-rtp' && kind === 'audio') {
          if (typeof r.packetsSent === 'number') outboundSent += Math.max(0, r.packetsSent);
        } else if (report.type === 'remote-inbound-rtp' && kind === 'audio') {
          if (typeof r.packetsLost === 'number') remoteLost += Math.max(0, r.packetsLost);
          if (typeof r.jitter === 'number') remoteJitter = Math.max(remoteJitter, r.jitter);
          if (typeof r.roundTripTime === 'number') remoteRtt = Math.max(remoteRtt, r.roundTripTime);
        } else if (
          report.type === 'candidate-pair' &&
          (r.state === 'succeeded' || r.nominated === true)
        ) {
          if (typeof r.currentRoundTripTime === 'number' && r.currentRoundTripTime > 0) {
            pairRtt = Math.max(pairRtt, r.currentRoundTripTime);
          }
          if (
            typeof r.availableOutgoingBitrate === 'number' &&
            r.availableOutgoingBitrate > 0
          ) {
            availableOutgoingBitrate = r.availableOutgoingBitrate;
          }
        }
      });

      let deltaInboundLossRate = 0;
      let deltaRemoteLossRate = 0;

      if (hasBaseline) {
        const dInLost = Math.max(0, inboundLost - prevInboundLost);
        const dInRecv = Math.max(0, inboundReceived - prevInboundReceived);
        const dInTotal = dInLost + dInRecv;
        if (dInTotal >= 10) {
          deltaInboundLossRate = dInLost / dInTotal;
        }

        const dRemLost = Math.max(0, remoteLost - prevRemoteLost);
        const dRemSent = Math.max(0, outboundSent - prevRemoteSent);
        if (dRemSent >= 10) {
          deltaRemoteLossRate = dRemLost / dRemSent;
        }
      }

      prevInboundLost = inboundLost;
      prevInboundReceived = inboundReceived;
      prevRemoteLost = remoteLost;
      prevRemoteSent = outboundSent;
      hasBaseline = true;

      const hasActiveVideoSender = pc
        .getSenders()
        .some((s) => s.track && s.track.kind === 'video' && s.track.readyState === 'live');

      const worstLoss = Math.max(deltaInboundLossRate, deltaRemoteLossRate);
      const worstJitter = Math.max(inboundJitter, remoteJitter);
      const worstRtt = Math.max(pairRtt, remoteRtt);

      // Only evaluate availableOutgoingBitrate when video is active; audio-only calls naturally report
      // low BWE (~30-45kbps) which previously caused false Severe downgrades & mid-call audio glitches.
      const isSevere =
        worstLoss > 0.12 ||
        worstJitter > 0.14 ||
        worstRtt > 0.65 ||
        (hasActiveVideoSender && availableOutgoingBitrate > 0 && availableOutgoingBitrate < 45000);

      const isModerate =
        deviceTier === 'lowdata' ||
        worstLoss > 0.05 ||
        worstJitter > 0.08 ||
        worstRtt > 0.4 ||
        (hasActiveVideoSender && availableOutgoingBitrate > 0 && availableOutgoingBitrate < 120000);

      const canRecoverToLowData =
        worstLoss < 0.045 &&
        worstJitter < 0.065 &&
        (worstRtt === 0 || worstRtt < 0.38) &&
        (!hasActiveVideoSender || availableOutgoingBitrate === 0 || availableOutgoingBitrate > 80000);

      const canRecoverToHd =
        deviceTier === 'hd' &&
        worstLoss < 0.015 &&
        worstJitter < 0.03 &&
        (worstRtt === 0 || worstRtt < 0.25) &&
        (!hasActiveVideoSender || availableOutgoingBitrate === 0 || availableOutgoingBitrate > 220000);

      if (isSevere) {
        cleanStreak = 0;
        shiftProfile('ultralow');
      } else if (isModerate) {
        if (activeProfile === 'hd') {
          cleanStreak = 0;
          shiftProfile('lowdata');
        } else if (activeProfile === 'ultralow' && canRecoverToLowData) {
          cleanStreak += 1;
          if (cleanStreak >= 3) {
            cleanStreak = 0;
            shiftProfile('lowdata');
          }
        } else {
          cleanStreak = 0;
        }
      } else if (activeProfile === 'ultralow' && canRecoverToLowData) {
        cleanStreak += 1;
        // Stepwise recovery: Ultra-Low -> Low-Data after 3 clean checks (~7.5s)
        if (cleanStreak >= 3) {
          cleanStreak = 0;
          shiftProfile('lowdata');
        }
      } else if (activeProfile === 'lowdata' && canRecoverToHd) {
        cleanStreak += 1;
        // Stepwise recovery: Low-Data -> HD after 3 clean checks (~7.5s)
        if (cleanStreak >= 3) {
          cleanStreak = 0;
          shiftProfile('hd');
        }
      } else {
        cleanStreak = 0;
      }
    } catch {
      // Ignore transient getStats errors
    }
  };

  const handleConnectionChange = () => {
    if (stopped) return;
    const tier = getDeviceNetworkProfile();
    if (tier === 'ultralow') {
      cleanStreak = 0;
      shiftProfile('ultralow');
    } else if (tier === 'lowdata' && activeProfile === 'hd') {
      cleanStreak = 0;
      shiftProfile('lowdata');
    } else {
      void evaluateStats();
    }
  };

  const conn = getBrowserNetworkConnection();
  try {
    conn?.addEventListener?.('change', handleConnectionChange);
  } catch {
    // Ignore unsupported NetworkInformation event listeners
  }

  const intervalId = window.setInterval(() => {
    void evaluateStats();
  }, 2500);

  return () => {
    stopped = true;
    window.clearInterval(intervalId);
    try {
      conn?.removeEventListener?.('change', handleConnectionChange);
    } catch {
      // Ignore cleanup errors
    }
  };
}

function formatCallDuration(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = totalSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

const AVATAR_COLORS = [
  'bg-[#0066FF]',
  'bg-[#2563EB]',
  'bg-[#0284C7]',
  'bg-[#4F46E5]',
  'bg-[#0D9488]',
];

interface AppNotification {
  id: string;
  title: string;
  message: string;
  time: string;
  category: 'app' | 'account' | 'call';
  unread?: boolean;
}

const MY_USERNAME_STORAGE_KEY = 'letstalk_permanent_username_v2';
const AUTH_PROFILE_CACHE_KEY = 'letstalk_cached_auth_profile_v1';
const TAKEN_USERNAMES_REGISTRY_KEY = 'letstalk_taken_usernames_registry_v2';
const CALL_HISTORY_STORAGE_KEY = 'letstalk_call_history_v2';
const APP_NOTIFICATIONS_STORAGE_KEY = 'letstalk_app_notifications_v1';
const PINNED_CONTACTS_STORAGE_KEY = 'letstalk_pinned_contacts_v1';
const BLOCKED_CONTACTS_STORAGE_KEY = 'letstalk_blocked_contacts_v1';
const CHAT_THREADS_STORAGE_KEY = 'letstalk_chat_threads_v1';
const UNREAD_CHATS_STORAGE_KEY = 'letstalk_unread_chats_v2';
const USERNAME_UID_CACHE_STORAGE_KEY = 'letstalk_username_uid_cache_v1';
const CACHED_CONTACTS_STORAGE_KEY = 'letstalk_cached_contacts_v1';
const CACHED_CONTACTS_UID_STORAGE_KEY = 'letstalk_cached_contacts_uid_v1';
const CACHED_CONTACT_PROFILES_STORAGE_KEY = 'letstalk_cached_contact_profiles_v1';

interface CachedContactProfilesData {
  photos: Record<string, string>;
  names: Record<string, string>;
  bios: Record<string, string>;
  fetched: Record<string, boolean>;
}

function loadCachedContactProfiles(): CachedContactProfilesData {
  try {
    const raw = localStorage.getItem(CACHED_CONTACT_PROFILES_STORAGE_KEY);
    if (!raw) return { photos: {}, names: {}, bios: {}, fetched: {} };
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      return {
        photos: parsed.photos && typeof parsed.photos === 'object' ? parsed.photos : {},
        names: parsed.names && typeof parsed.names === 'object' ? parsed.names : {},
        bios: parsed.bios && typeof parsed.bios === 'object' ? parsed.bios : {},
        fetched: parsed.fetched && typeof parsed.fetched === 'object' ? parsed.fetched : {},
      };
    }
  } catch {
    // Ignore storage read error
  }
  return { photos: {}, names: {}, bios: {}, fetched: {} };
}

function saveCachedContactProfiles(data: CachedContactProfilesData) {
  try {
    localStorage.setItem(CACHED_CONTACT_PROFILES_STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Ignore storage quota error
  }
}

function loadCachedContacts(): ContactItem[] {
  try {
    const raw = localStorage.getItem(CACHED_CONTACTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      return parsed
        .filter((item) => item && typeof item.username === 'string')
        .map((item) => {
          const name = String(item.name || 'Contact');
          const uname = sanitizeUsername(String(item.username || item.id || ''));
          return {
            id: String(item.id || uname),
            name,
            username: uname,
            initial: name.charAt(0).toUpperCase() || 'U',
            avatarColor: String(item.avatarColor || 'bg-[#0066FF]'),
          };
        })
        .filter((item) => item.username.length >= 3);
    }
  } catch {
    // Ignore storage read error
  }
  return [];
}

function saveCachedContacts(items: ContactItem[], ownerUid?: string | null) {
  try {
    localStorage.setItem(CACHED_CONTACTS_STORAGE_KEY, JSON.stringify(items));
    if (ownerUid) {
      localStorage.setItem(CACHED_CONTACTS_UID_STORAGE_KEY, ownerUid);
    }
  } catch {
    // Ignore storage quota error
  }
}

function loadUsernameUidCache(): Record<string, string> {
  try {
    const raw = localStorage.getItem(USERNAME_UID_CACHE_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === 'object') {
      const clean: Record<string, string> = {};
      Object.entries(parsed).forEach(([k, v]) => {
        const u = sanitizeUsername(k);
        if (u.length >= 3 && typeof v === 'string' && v.trim().length > 0) {
          clean[u] = v.trim();
        }
      });
      return clean;
    }
  } catch {
    // Ignore storage read error
  }
  return {};
}

function saveUsernameUidCache(map: Record<string, string>) {
  try {
    localStorage.setItem(USERNAME_UID_CACHE_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota error
  }
}

interface CachedAuthProfile {
  uid: string;
  email: string;
  name: string;
  username: string;
  photoUrl: string | null;
}

function loadCachedAuthProfile(): CachedAuthProfile | null {
  try {
    const raw = localStorage.getItem(AUTH_PROFILE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.uid === 'string' && parsed.uid.length > 0) {
      return {
        uid: parsed.uid,
        email: typeof parsed.email === 'string' ? parsed.email : '',
        name: typeof parsed.name === 'string' ? parsed.name : '',
        username: typeof parsed.username === 'string' ? sanitizeUsername(parsed.username) : '',
        photoUrl: typeof parsed.photoUrl === 'string' && parsed.photoUrl ? parsed.photoUrl : null,
      };
    }
  } catch {
    // Ignore storage read error
  }
  return null;
}

function saveCachedAuthProfile(profile: CachedAuthProfile) {
  try {
    localStorage.setItem(AUTH_PROFILE_CACHE_KEY, JSON.stringify(profile));
  } catch {
    // Ignore storage write error
  }
}

function clearCachedAuthProfile() {
  try {
    localStorage.removeItem(AUTH_PROFILE_CACHE_KEY);
  } catch {
    // Ignore storage error
  }
}

function loadChatThreads(): Record<string, ChatMessage[]> {
  try {
    const raw = localStorage.getItem(CHAT_THREADS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parsed as Record<string, ChatMessage[]>;
      }
    }
  } catch {
    // Ignore storage read error
  }
  return {};
}

function saveChatThreads(threads: Record<string, ChatMessage[]>) {
  try {
    const sanitized: Record<string, ChatMessage[]> = {};
    Object.entries(threads).forEach(([uname, msgs]) => {
      if (!Array.isArray(msgs)) return;
      sanitized[uname] = msgs.slice(-500).map((m) => ({
        id: m.id,
        sender: m.sender,
        text: m.text,
        time: m.time,
        ...(m.attachmentName ? { attachmentName: m.attachmentName } : {}),
        ...(m.attachmentType ? { attachmentType: m.attachmentType } : {}),
        ...(m.replyTo ? { replyTo: m.replyTo } : {}),
        ...(m.myReaction ? { myReaction: m.myReaction } : {}),
        ...(m.theirReaction ? { theirReaction: m.theirReaction } : {}),
      }));
    });
    localStorage.setItem(CHAT_THREADS_STORAGE_KEY, JSON.stringify(sanitized));
  } catch {
    // Ignore storage write error
  }
}

function loadUnreadChats(): Record<string, boolean> {
  try {
    const raw = localStorage.getItem(UNREAD_CHATS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const cleanMap: Record<string, boolean> = {};
        Object.entries(parsed).forEach(([k, v]) => {
          const clean = sanitizeUsername(k);
          if (clean && v === true) {
            cleanMap[clean] = true;
          }
        });
        return cleanMap;
      }
    }
  } catch {
    // Ignore storage read error
  }
  return {};
}

function saveUnreadChats(unreadMap: Record<string, boolean>) {
  try {
    const cleanMap: Record<string, boolean> = {};
    Object.entries(unreadMap).forEach(([k, v]) => {
      const clean = sanitizeUsername(k);
      if (clean && v === true) {
        cleanMap[clean] = true;
      }
    });
    localStorage.setItem(UNREAD_CHATS_STORAGE_KEY, JSON.stringify(cleanMap));
  } catch {
    // Ignore storage write error
  }
}

function loadPinnedContacts(): string[] {
  try {
    const raw = localStorage.getItem(PINNED_CONTACTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return Array.from(new Set(parsed.map((item) => sanitizeUsername(String(item))))).filter(
          Boolean
        );
      }
    }
  } catch {
    // Ignore storage read error
  }
  return [];
}

function savePinnedContacts(usernames: string[]) {
  try {
    const unique = Array.from(new Set(usernames.map(sanitizeUsername))).filter(Boolean);
    localStorage.setItem(PINNED_CONTACTS_STORAGE_KEY, JSON.stringify(unique));
  } catch {
    // Ignore storage write error
  }
}

function loadBlockedContacts(): string[] {
  try {
    const raw = localStorage.getItem(BLOCKED_CONTACTS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return Array.from(new Set(parsed.map((item) => sanitizeUsername(String(item))))).filter(
          Boolean
        );
      }
    }
  } catch {
    // Ignore storage read error
  }
  return [];
}

function saveBlockedContacts(usernames: string[]) {
  try {
    const unique = Array.from(new Set(usernames.map(sanitizeUsername))).filter(Boolean);
    localStorage.setItem(BLOCKED_CONTACTS_STORAGE_KEY, JSON.stringify(unique));
  } catch {
    // Ignore storage write error
  }
}

function loadAppNotifications(): AppNotification[] {
  try {
    const raw = localStorage.getItem(APP_NOTIFICATIONS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return parsed;
    }
  } catch {
    // Ignore storage read error
  }
  return [
    {
      id: 'welcome_letstalk',
      title: 'Welcome to LetsTalk',
      message:
        'Your encrypted audio & video calling app is ready. Incoming calls will ring directly on your screen.',
      time: 'App Notice',
      category: 'app',
      unread: false,
    },
  ];
}

function saveAppNotifications(items: AppNotification[]) {
  try {
    localStorage.setItem(APP_NOTIFICATIONS_STORAGE_KEY, JSON.stringify(items.slice(0, 30)));
  } catch {
    // Ignore storage write error
  }
}

function sanitizeUsername(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 20);
}

function formatUsername(username: string): string {
  const clean = sanitizeUsername(username);
  return clean ? `@${clean}` : '@user';
}

function formatDisplayNameFromUsername(username: string): string {
  const clean = sanitizeUsername(username);
  return (
    clean
      .split('_')
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ') || 'LetsTalk User'
  );
}

function loadTakenUsernamesRegistry(): string[] {
  try {
    const raw = localStorage.getItem(TAKEN_USERNAMES_REGISTRY_KEY);
    const parsed: string[] = raw ? JSON.parse(raw) : [];
    const merged = new Set<string>(parsed.map(sanitizeUsername));
    return Array.from(merged).filter(Boolean);
  } catch {
    return [];
  }
}

function saveTakenUsernamesRegistry(list: string[]) {
  try {
    const unique = Array.from(new Set(list.map(sanitizeUsername))).filter(Boolean);
    localStorage.setItem(TAKEN_USERNAMES_REGISTRY_KEY, JSON.stringify(unique));
  } catch {
    // Ignore storage errors
  }
}

function getOrIssueInitialUsername(): string {
  try {
    const existing = localStorage.getItem(MY_USERNAME_STORAGE_KEY);
    if (existing && sanitizeUsername(existing).length >= 3) {
      return sanitizeUsername(existing);
    }
    return '';
  } catch {
    return '';
  }
}

function loadCallHistory(): CallHistoryItem[] {
  try {
    const raw = localStorage.getItem(CALL_HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveCallHistory(items: CallHistoryItem[]) {
  try {
    localStorage.setItem(CALL_HISTORY_STORAGE_KEY, JSON.stringify(items.slice(0, 30)));
  } catch {
    // Ignore storage errors
  }
}

type RingtoneId = 'marimba' | 'soft_chime';

interface RingtoneOption {
  id: RingtoneId;
  name: string;
  subtitle: string;
  isDefault?: boolean;
  src: string;
}

const RINGTONE_STORAGE_KEY = 'letstalk_selected_ringtone_v1';

const RINGTONE_OPTIONS: RingtoneOption[] = [
  {
    id: 'marimba',
    name: 'Classic Marimba',
    subtitle: 'Bright & crisp default incoming tune',
    isDefault: true,
    src: `${import.meta.env.BASE_URL}assets/aistudio/iphone_style_marimba_ringtone_v3__1__b7b334e6.mp3`,
  },
  {
    id: 'soft_chime',
    name: 'Soft Chime',
    subtitle: 'Calm melodic caller tune',
    src: `${import.meta.env.BASE_URL}assets/aistudio/personal_caller_tune_0dd27ee3.mp3`,
  },
];

function loadSelectedRingtone(): RingtoneId {
  try {
    const raw = localStorage.getItem(RINGTONE_STORAGE_KEY);
    if (raw === 'marimba' || raw === 'soft_chime') return raw;
  } catch {
    // Ignore storage errors
  }
  return 'marimba';
}

function saveSelectedRingtone(id: RingtoneId) {
  try {
    localStorage.setItem(RINGTONE_STORAGE_KEY, id);
  } catch {
    // Ignore storage errors
  }
}

function generateAvailableSuggestions(base: string, takenSet: Set<string>): string[] {
  const clean = sanitizeUsername(base) || 'user';
  const candidates = [
    `${clean}_09`,
    `${clean}_hd`,
    `${clean}_official`,
    `${clean}_india`,
    `${clean}01`,
    `real_${clean}`,
    `${clean}_talk`,
  ];
  const available: string[] = [];
  for (const c of candidates) {
    const s = sanitizeUsername(c);
    if (s.length >= 3 && !takenSet.has(s)) {
      available.push(s);
    }
    if (available.length >= 3) break;
  }
  return available;
}

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; errorMessage: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, errorMessage: error.message || 'Unexpected application error' };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-white text-[#111827] flex items-center justify-center p-4">
          <div className="max-w-md w-full bg-white rounded-[28px] p-6 border border-rose-200 text-center space-y-4">
            <div className="w-12 h-12 mx-auto rounded-full bg-rose-50 text-rose-600 flex items-center justify-center">
              <AlertCircle className="w-6 h-6" />
            </div>
            <h2 className="text-lg font-extrabold text-[#111827]">Connection Issue</h2>
            <p className="text-xs text-slate-600 break-words font-mono bg-slate-50 p-3 rounded-xl">
              {this.state.errorMessage}
            </p>
            <button
              type="button"
              onClick={() => this.setState({ hasError: false, errorMessage: '' })}
              className="w-full min-h-[46px] rounded-xl bg-[#0066FF] hover:bg-[#0055D4] text-white font-bold text-sm cursor-pointer"
            >
              Retry
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function LetsTalkLogo({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const dim = size === 'lg' ? 'w-20 h-20' : 'w-11 h-11';
  return (
    <div className={`${dim} shrink-0 flex items-center justify-center`}>
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 512 512"
        fill="none"
        className="w-full h-full object-contain"
        aria-label="LetsTalk Logo"
      >
        <defs>
          <linearGradient
            id="letstalk_bg_inline"
            x1="460"
            y1="40"
            x2="52"
            y2="472"
            gradientUnits="userSpaceOnUse"
          >
            <stop offset="0%" stopColor="#05C3FF" />
            <stop offset="48%" stopColor="#0057FF" />
            <stop offset="100%" stopColor="#001D8A" />
          </linearGradient>
        </defs>
        <rect x="16" y="16" width="480" height="480" rx="132" fill="url(#letstalk_bg_inline)" />
        <path
          d="M142.5 162.5C153.2 157.8 165.4 162.2 171.2 172.4L196.4 216.8C201.5 225.8 199.4 237.2 191.2 243.6L173.8 257.2C171.2 259.2 170.3 262.8 171.8 265.8C184.6 291.2 217.5 324.1 242.9 336.9C245.9 338.4 249.5 337.5 251.5 334.9L265.1 317.5C271.5 309.3 282.9 307.2 291.9 312.3L336.3 337.5C346.5 343.3 350.9 355.5 346.2 366.2L339.8 380.8C329.4 404.6 302.6 417.1 276.8 409.4C225.4 394.1 176.2 356.1 139.6 308.8C103 261.5 82.8 209.1 89.2 183.2C93.8 164.6 112.1 157.1 131.5 161.2L142.5 162.5Z"
          fill="#FFFFFF"
        />
        <rect x="246" y="196" width="118" height="96" rx="26" fill="#FFFFFF" />
        <path
          d="M372 224.5L410.5 201.8C417.8 197.5 427 202.8 427 211.3V276.7C427 285.2 417.8 290.5 410.5 286.2L372 263.5V224.5Z"
          fill="#FFFFFF"
        />
        <path
          d="M308 148C342 148 369 167 379 191"
          stroke="#FFFFFF"
          strokeWidth="24"
          strokeLinecap="round"
        />
        <path
          d="M308 106C364 106 406 138 419 178"
          stroke="#FFFFFF"
          strokeWidth="24"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}

function GoogleIcon({ className = 'w-5 h-5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
      />
      <path
        fill="#EA4335"
        d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
      />
    </svg>
  );
}

/**
 * Dynamic Signal Bars Icon:
 * - excellent: 4 bars filled in Green (#10B981)
 * - medium: 3 bars filled in Blue (#0066FF)
 * - weak: 1 bar filled in Red (#EF4444)
 */
function DynamicSignalBarsIcon({ quality }: { quality: NetworkQuality }) {
  const activeBars = quality === 'excellent' ? 4 : quality === 'medium' ? 3 : 1;
  const activeColor =
    quality === 'excellent' ? '#10B981' : quality === 'medium' ? '#0066FF' : '#EF4444';
  const inactiveColor =
    quality === 'excellent' ? '#A7F3D0' : quality === 'medium' ? '#BFDBFE' : '#FECACA';

  return (
    <svg width="18" height="14" viewBox="0 0 18 14" fill="none" aria-hidden="true" className="shrink-0">
      <rect
        x="0.5"
        y="9"
        width="3"
        height="5"
        rx="1"
        fill={activeBars >= 1 ? activeColor : inactiveColor}
      />
      <rect
        x="5"
        y="6.5"
        width="3"
        height="7.5"
        rx="1"
        fill={activeBars >= 2 ? activeColor : inactiveColor}
      />
      <rect
        x="9.5"
        y="3.5"
        width="3"
        height="10.5"
        rx="1"
        fill={activeBars >= 3 ? activeColor : inactiveColor}
      />
      <rect
        x="14"
        y="0.5"
        width="3"
        height="13.5"
        rx="1"
        fill={activeBars >= 4 ? activeColor : inactiveColor}
      />
    </svg>
  );
}

/**
 * Remote User DP Bottom-Edge Signal Bars (4 bars only, no text, straddling half on DP & half on outer border):
 * - excellent (Fast): 4 bars in Green (#10B981)
 * - medium (Good): 3 bars in Blue (#0066FF), 4th bar muted (#BFDBFE)
 * - weak (Slow): 1 bar in Red (#EF4444), remaining bars muted (#FECACA)
 */
function DpBottomSignalBarsIcon({ quality }: { quality: NetworkQuality }) {
  const activeBars = quality === 'excellent' ? 4 : quality === 'medium' ? 3 : 1;
  const activeColor =
    quality === 'excellent' ? '#10B981' : quality === 'medium' ? '#0066FF' : '#EF4444';
  const inactiveColor =
    quality === 'excellent' ? '#A7F3D0' : quality === 'medium' ? '#BFDBFE' : '#FECACA';

  return (
    <svg
      width="22"
      height="16"
      viewBox="0 0 22 16"
      fill="none"
      aria-hidden="true"
      className="shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.22)]"
    >
      <rect
        x="1"
        y="9.5"
        width="3.6"
        height="5.8"
        rx="1.2"
        fill={activeBars >= 1 ? activeColor : inactiveColor}
        stroke="#FFFFFF"
        strokeWidth="0.6"
      />
      <rect
        x="6.4"
        y="6.8"
        width="3.6"
        height="8.5"
        rx="1.2"
        fill={activeBars >= 2 ? activeColor : inactiveColor}
        stroke="#FFFFFF"
        strokeWidth="0.6"
      />
      <rect
        x="11.8"
        y="3.8"
        width="3.6"
        height="11.5"
        rx="1.2"
        fill={activeBars >= 3 ? activeColor : inactiveColor}
        stroke="#FFFFFF"
        strokeWidth="0.6"
      />
      <rect
        x="17.2"
        y="0.8"
        width="3.6"
        height="14.5"
        rx="1.2"
        fill={activeBars >= 4 ? activeColor : inactiveColor}
        stroke="#FFFFFF"
        strokeWidth="0.6"
      />
    </svg>
  );
}

const DEFAULT_OUTGOING_DIALING_TUNE_SRC = `${import.meta.env.BASE_URL}assets/aistudio/classic_mobile_dialing_tone_extended_clean_c104a43d.wav`;

function LetsTalkAppContent() {
  const [cachedProfile] = useState<CachedAuthProfile | null>(() => loadCachedAuthProfile());
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(() => auth.currentUser);
  const [authError, setAuthError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [isGoogleConnected, setIsGoogleConnected] = useState<boolean>(() =>
    Boolean(auth.currentUser || cachedProfile)
  );
  const [userEmail, setUserEmail] = useState<string>(
    () => auth.currentUser?.email || cachedProfile?.email || ''
  );
  const [myName, setMyName] = useState<string>(
    () => auth.currentUser?.displayName || cachedProfile?.name || ''
  );
  const [userPhotoUrl, setUserPhotoUrl] = useState<string | null>(
    () => auth.currentUser?.photoURL || cachedProfile?.photoUrl || null
  );
  const [profileCreatedAt, setProfileCreatedAt] = useState<Timestamp | null>(null);

  // Unique @username state (hydrated immediately from cache so returning users see no login flash)
  const [myUsername, setMyUsername] = useState<string>(() => {
    try {
      return (
        cachedProfile?.username ||
        sanitizeUsername(localStorage.getItem(MY_USERNAME_STORAGE_KEY) || '')
      );
    } catch {
      return cachedProfile?.username || '';
    }
  });
  const [takenUsernames, setTakenUsernames] = useState<string[]>(() => loadTakenUsernamesRegistry());
  const [cloudCheckingUsername, setCloudCheckingUsername] = useState(false);
  const [cloudTakenMap, setCloudTakenMap] = useState<Record<string, boolean>>({});
  const [isSavingToCloud, setIsSavingToCloud] = useState(false);

  // Claim / Edit Profile (Name, @username, Bio) modal state & Logout confirmation modal state
  const [showUsernameModal, setShowUsernameModal] = useState(false);
  const [usernameDraft, setUsernameDraft] = useState('');
  const [nameDraft, setNameDraft] = useState('');
  const [myBio, setMyBio] = useState<string>(() => {
    try {
      return localStorage.getItem('letstalk_my_bio_v1') || '';
    } catch {
      return '';
    }
  });
  const [bioDraft, setBioDraft] = useState('');
  const initialCachedProfilesRef = useRef<CachedContactProfilesData>(loadCachedContactProfiles());
  const [contactBios, setContactBios] = useState<Record<string, string>>(
    () => initialCachedProfilesRef.current.bios
  );
  const [usernameSavedSuccess, setUsernameSavedSuccess] = useState(false);
  const [showLogoutConfirmModal, setShowLogoutConfirmModal] = useState(false);
  const [showClearHistoryConfirmModal, setShowClearHistoryConfirmModal] = useState(false);

  // Navigation: Home | Profile | Contacts | Chat
  const [activeTab, setActiveTab] = useState<BottomTab>('home');
  const [activeScreen, setActiveScreen] = useState<ActiveScreen>('main');
  const [networkQuality, setNetworkQuality] = useState<NetworkQuality>('excellent');
  const networkQualityRef = useRef<NetworkQuality>(networkQuality);
  networkQualityRef.current = networkQuality;

  // Contacts & Call History state
  const [contacts, setContacts] = useState<ContactItem[]>(() => loadCachedContacts());
  const [callHistory, setCallHistory] = useState<CallHistoryItem[]>(() => loadCallHistory());
  const [homeHistorySearchQuery, setHomeHistorySearchQuery] = useState('');

  const [selectedContact, setSelectedContact] = useState<ContactItem>({
    id: 'default',
    name: 'Direct Call',
    username: myUsername,
    initial: 'C',
    avatarColor: 'bg-[#0066FF]',
  });

  // Dedicated "Add Contact by @username Search" Screen State
  const [addContactSearchQuery, setAddContactSearchQuery] = useState('');
  const [customDisplayNameInput, setCustomDisplayNameInput] = useState('');
  const [cloudSearchedUser, setCloudSearchedUser] = useState<DirectoryUser | null>(null);
  const [isSearchingCloudUser, setIsSearchingCloudUser] = useState(false);
  const [recentlyAddedUsername, setRecentlyAddedUsername] = useState<string | null>(null);

  // Chat messages state keyed by contact @username (WhatsApp-style local device storage + Firestore relay-and-delete)
  const [chatThreads, setChatThreads] = useState<Record<string, ChatMessage[]>>(() =>
    loadChatThreads()
  );
  const [chatRoomPreviews, setChatRoomPreviews] = useState<
    Record<string, { text: string; time: string }>
  >({});
  const [activeChatContact, setActiveChatContact] = useState<ContactItem | null>(null);
  const [chatInputText, setChatInputText] = useState('');
  const [replyingToMessage, setReplyingToMessage] = useState<ChatMessage | null>(null);
  const [activeActionMessage, setActiveActionMessage] = useState<ChatMessage | null>(null);
  const [swipingMsgId, setSwipingMsgId] = useState<string | null>(null);
  const [swipeOffsetPx, setSwipeOffsetPx] = useState<number>(0);
  const msgTouchRef = useRef<{
    id: string;
    msg: ChatMessage;
    startX: number;
    startY: number;
    moved: boolean;
    swiping: boolean;
    lastDx: number;
  } | null>(null);
  const msgLongPressTimerRef = useRef<number | null>(null);
  const [chatCloudSearchedUser, setChatCloudSearchedUser] = useState<DirectoryUser | null>(null);
  const [isSearchingChatCloudUser, setIsSearchingChatCloudUser] = useState(false);
  const [isVanishMode, setIsVanishMode] = useState(false);
  const [vanishMessages, setVanishMessages] = useState<ChatMessage[]>([]);
  const [vanishPullPx, setVanishPullPx] = useState(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatTextareaRef = useRef<HTMLTextAreaElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatSwipeStartYRef = useRef<number | null>(null);
  const activeChatRoomMetaRef = useRef<{
    roomId: string;
    user1Uid: string;
    user2Uid: string;
    user1Username: string;
    user2Username: string;
    partnerUsername: string;
  } | null>(null);
  const vanishMessageIdsRef = useRef<string[]>([]);
  const deliveredRelayIdsRef = useRef<Set<string>>(new Set());

  const [appNotifications, setAppNotifications] = useState<AppNotification[]>(() =>
    loadAppNotifications()
  );
  const [searchUsernameQuery, setSearchUsernameQuery] = useState('');
  const [contactsSearchQuery, setContactsSearchQuery] = useState('');
  const [talkieSearchQuery, setTalkieSearchQuery] = useState('');
  const [chatSearchQuery, setChatSearchQuery] = useState('');
  const [pinnedUsernames, setPinnedUsernames] = useState<string[]>(() => loadPinnedContacts());
  const [blockedUsernames, setBlockedUsernames] = useState<string[]>(() => loadBlockedContacts());
  const blockedUsernamesRef = useRef<string[]>(blockedUsernames);
  blockedUsernamesRef.current = blockedUsernames;
  const contactDetailScrollRef = useRef<HTMLDivElement | null>(null);
  const [expandedContactId, setExpandedContactId] = useState<string | null>(null);
  const [detailContactUsername, setDetailContactUsername] = useState<string | null>(null);
  const [contactDetailReturnTab, setContactDetailReturnTab] = useState<'home' | 'contacts' | 'chat'>('contacts');
  const [isEditingContactName, setIsEditingContactName] = useState(false);
  const [contactNameDraft, setContactNameDraft] = useState('');
  const [isSavingContactName, setIsSavingContactName] = useState(false);
  const [showDetailMenu, setShowDetailMenu] = useState(false);
  const [copiedDetailUsername, setCopiedDetailUsername] = useState(false);
  const [copiedMyUsername, setCopiedMyUsername] = useState(false);
  const [contactPhotos, setContactPhotos] = useState<Record<string, string>>(
    () => initialCachedProfilesRef.current.photos
  );
  const [contactDirectoryNames, setContactDirectoryNames] = useState<Record<string, string>>(
    () => initialCachedProfilesRef.current.names
  );
  const fetchedProfileUsernamesRef = useRef<Set<string>>(
    new Set(Object.keys(initialCachedProfilesRef.current.fetched))
  );
  const [contactPresenceMap, setContactPresenceMap] = useState<
    Record<string, { isOnline: boolean; lastSeenMs: number; networkQuality?: NetworkQuality }>
  >({});
  const [presenceClockNow] = useState<number>(() => Date.now());
  const presenceUnsubsRef = useRef<Map<string, () => void>>(new Map());
  const usernameUidCacheRef = useRef<Record<string, string>>(loadUsernameUidCache());
  const lastPublishedNetQualityRef = useRef<NetworkQuality | null>(null);

  // Persist contact profiles (DP, Name, Bio, fetched flag) to localStorage whenever updated so reloads use 0 reads
  useEffect(() => {
    const fetchedMap: Record<string, boolean> = {};
    fetchedProfileUsernamesRef.current.forEach((u) => {
      fetchedMap[u] = true;
    });
    saveCachedContactProfiles({
      photos: contactPhotos,
      names: contactDirectoryNames,
      bios: contactBios,
      fetched: fetchedMap,
    });
  }, [contactPhotos, contactDirectoryNames, contactBios]);

  const rememberUsernameUid = (uname: string, uid?: string | null) => {
    const clean = sanitizeUsername(uname);
    const cleanUid = typeof uid === 'string' ? uid.trim() : '';
    if (clean.length < 3 || !cleanUid) return;
    if (usernameUidCacheRef.current[clean] !== cleanUid) {
      usernameUidCacheRef.current = {
        ...usernameUidCacheRef.current,
        [clean]: cleanUid,
      };
      saveUsernameUidCache(usernameUidCacheRef.current);
    }
  };

  const applyAndCacheContactProfile = (
    uname: string,
    data: {
      uid?: unknown;
      photoUrl?: unknown;
      displayName?: unknown;
      bio?: unknown;
      isOnline?: unknown;
      lastSeenAt?: { toMillis?: () => number } | null;
      networkQuality?: unknown;
    }
  ) => {
    const clean = sanitizeUsername(uname);
    if (clean.length < 3) return;
    fetchedProfileUsernamesRef.current.add(clean);

    if (typeof data.uid === 'string' && data.uid) {
      rememberUsernameUid(clean, data.uid);
    }
    const url = typeof data.photoUrl === 'string' ? data.photoUrl.trim() : '';
    if (url) {
      setContactPhotos((prev) => (prev[clean] === url ? prev : { ...prev, [clean]: url }));
    }
    const dirName = typeof data.displayName === 'string' ? data.displayName.trim() : '';
    if (dirName) {
      setContactDirectoryNames((prev) =>
        prev[clean] === dirName ? prev : { ...prev, [clean]: dirName }
      );
    }
    if (typeof data.bio === 'string') {
      const bioStr = data.bio.trim().slice(0, 150);
      setContactBios((prev) => (prev[clean] === bioStr ? prev : { ...prev, [clean]: bioStr }));
    }
    const isOnline = data.isOnline === true;
    const lastSeenMs =
      data.lastSeenAt && typeof data.lastSeenAt.toMillis === 'function'
        ? data.lastSeenAt.toMillis()
        : 0;
    const remoteNetQual: NetworkQuality | undefined =
      data.networkQuality === 'weak' ||
      data.networkQuality === 'medium' ||
      data.networkQuality === 'excellent'
        ? data.networkQuality
        : undefined;
    if (isOnline || lastSeenMs > 0 || remoteNetQual) {
      setContactPresenceMap((prev) => ({
        ...prev,
        [clean]: { isOnline, lastSeenMs, networkQuality: remoteNetQual },
      }));
    }
  };

  const resolveTargetUserUid = async (targetUsername: string): Promise<string | null> => {
    const clean = sanitizeUsername(targetUsername);
    if (clean.length < 3) return null;
    const cachedUid = usernameUidCacheRef.current[clean];
    if (cachedUid) {
      return cachedUid;
    }
    const snap = await getDoc(doc(db, 'usernames', clean));
    if (snap.exists() && snap.data()?.uid) {
      const resolvedUid = String(snap.data().uid);
      rememberUsernameUid(clean, resolvedUid);
      return resolvedUid;
    }
    return null;
  };

  const [unreadChatUsernames, setUnreadChatUsernames] = useState<Record<string, boolean>>(() =>
    loadUnreadChats()
  );
  const activeScreenRef = useRef<ActiveScreen>(activeScreen);
  activeScreenRef.current = activeScreen;
  const activeTabRef = useRef<BottomTab>(activeTab);
  activeTabRef.current = activeTab;
  const activeChatContactRef = useRef<ContactItem | null>(activeChatContact);
  activeChatContactRef.current = activeChatContact;

  // Incoming Call Ringtone preference & Outgoing Dialing Tune refs
  const [selectedRingtoneId, setSelectedRingtoneId] = useState<RingtoneId>(() =>
    loadSelectedRingtone()
  );
  const [isRingtonePickerOpen, setIsRingtonePickerOpen] = useState(false);
  const [previewingRingtoneId, setPreviewingRingtoneId] = useState<RingtoneId | null>(null);
  const incomingRingtoneAudioRef = useRef<HTMLAudioElement | null>(null);
  const outgoingDialToneAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeRingtoneAudiosRef = useRef<Set<HTMLAudioElement>>(new Set());
  const ringtoneSessionIdRef = useRef<number>(0);
  const dialToneTimerRef = useRef<number | null>(null);
  const ringtonePreviewAudioRef = useRef<HTMLAudioElement | null>(null);

  // Slide-up Bottom @username Quick Call Sheet state
  const [isSearchSheetOpen, setIsSearchSheetOpen] = useState(false);

  // In-call UI & WebRTC hardware toggles
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(false);
  const isSpeakerOnRef = useRef<boolean>(isSpeakerOn);
  isSpeakerOnRef.current = isSpeakerOn;
  const [isLoudBoost, setIsLoudBoost] = useState(false);
  const [isNoiseCut, setIsNoiseCut] = useState(true);
  const [showAudioCallMoreMenu, setShowAudioCallMoreMenu] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);
  const [cameraFacingMode, setCameraFacingMode] = useState<'user' | 'environment'>('user');
  const [pipCorner, setPipCorner] = useState<'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'>('bottom-right');
  const [pipDragOffset, setPipDragOffset] = useState<{ x: number; y: number } | null>(null);
  const pipDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    boxLeft: number;
    boxTop: number;
    boxW: number;
    boxH: number;
    lastDx: number;
    lastDy: number;
  } | null>(null);

  // Real WebRTC & Live Call state
  const [callStatus, setCallStatus] = useState<'idle' | 'ringing' | 'connected' | 'failed'>('idle');
  const callStatusRef = useRef<'idle' | 'ringing' | 'connected' | 'failed'>(callStatus);
  callStatusRef.current = callStatus;
  const [activeCallMode, setActiveCallMode] = useState<'audio' | 'video'>('audio');
  const [callSeconds, setCallSeconds] = useState(0);
  const [ringingElapsedSeconds, setRingingElapsedSeconds] = useState(0);
  const [activeCallId, setActiveCallId] = useState<string | null>(null);
  const [incomingCallPayload, setIncomingCallPayload] = useState<IncomingCallPayload | null>(null);
  const [hasLocalVideoStream, setHasLocalVideoStream] = useState(false);
  const [hasRemoteVideoStream, setHasRemoteVideoStream] = useState(false);
  const [micWaveBars, setMicWaveBars] = useState<number[]>([
    35, 65, 90, 55, 100, 75, 45, 85, 95, 60, 40, 70,
  ]);
  const [mediaNotice, setMediaNotice] = useState<string | null>(null);
  const [adaptiveCallProfile, setAdaptiveCallProfile] = useState<AdaptiveCallProfile>('hd');

  // Shared Web Audio & WebRTC Media Refs
  const audioCtxRef = useRef<AudioContext | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const remoteStreamRef = useRef<MediaStream | null>(null);
  const remoteVideoStreamRef = useRef<MediaStream | null>(null);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteVideoRef = useRef<HTMLVideoElement | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const callDocUnsubRef = useRef<(() => void) | null>(null);
  const candidatesUnsubRef = useRef<(() => void) | null>(null);
  const micAnalyserTimerRef = useRef<number | null>(null);
  const qosStatsTimerRef = useRef<number | null>(null);
  const adaptiveMonitorCleanupRef = useRef<(() => void) | null>(null);
  const iceRestartTimerRef = useRef<number | null>(null);
  const remoteSourceNodeRef = useRef<MediaStreamAudioSourceNode | null>(null);
  const remoteCompressorNodeRef = useRef<DynamicsCompressorNode | null>(null);
  const remoteGainNodeRef = useRef<GainNode | null>(null);
  const boostedStreamRef = useRef<MediaStream | null>(null);
  const isCallDocReadyRef = useRef<boolean>(false);
  const isRemoteDescSetRef = useRef<boolean>(false);
  const outgoingIceQueueRef = useRef<
    Array<{ candidate: string; sdpMid: string; sdpMLineIndex: number }>
  >([]);
  const pendingRemoteCandidatesRef = useRef<RTCIceCandidateInit[]>([]);
  const handledCallIdsRef = useRef<Set<string>>(new Set());
  const endActiveCallRef = useRef<() => void>(() => {});

  // Walkie-Talkie (Push-to-Talk) live WebRTC P2P state & isolated refs
  const [walkiePartner, setWalkiePartner] = useState<ContactItem | null>(null);
  const [walkieStatus, setWalkieStatus] = useState<
    'idle' | 'connecting' | 'waiting' | 'connected' | 'error'
  >('idle');
  const [walkieError, setWalkieError] = useState<string | null>(null);
  const [isSelfHoldingPtt, setIsSelfHoldingPtt] = useState(false);
  const [isPartnerHoldingPtt, setIsPartnerHoldingPtt] = useState(false);
  const [isWalkieSpeakerOn, setIsWalkieSpeakerOn] = useState(true);
  const [activeWalkiePeers, setActiveWalkiePeers] = useState<Record<string, boolean>>({});

  const walkiePcRef = useRef<RTCPeerConnection | null>(null);
  const walkieDataChannelRef = useRef<RTCDataChannel | null>(null);
  const walkieLocalStreamRef = useRef<MediaStream | null>(null);
  const walkieRemoteStreamRef = useRef<MediaStream | null>(null);
  const walkieAudioRef = useRef<HTMLAudioElement | null>(null);
  const walkieRoomUnsubRef = useRef<(() => void) | null>(null);
  const walkieCandidatesUnsubRef = useRef<(() => void) | null>(null);
  const walkieAdaptiveCleanupRef = useRef<(() => void) | null>(null);
  const walkiePendingRemoteIceRef = useRef<RTCIceCandidateInit[]>([]);
  const walkieActiveOfferNonceRef = useRef<string>('');
  const walkieLastAnsweredNonceRef = useRef<string>('');
  const walkieLastSeenUser2SessionRef = useRef<string>('');
  const walkieSelfHoldingRef = useRef<boolean>(false);
  const walkieSpeakerOnRef = useRef<boolean>(true);
  const walkieRoomMetaRef = useRef<{
    roomId: string;
    isUser1: boolean;
    user1Uid: string;
    user2Uid: string;
    user1Username: string;
    user2Username: string;
    sessionId: string;
  } | null>(null);
  const leaveWalkieRoomRef = useRef<() => void>(() => {});

  // 1. Listen to Firebase Auth state & load user's cloud @username profile + contacts
  useEffect(() => {
    const unsubscribeAuth = onAuthStateChanged(auth, async (user) => {
      if (user) {
        setIsGoogleConnected(true);
        setAuthError(null);
        if (user.email) setUserEmail(user.email);
        if (user.displayName) setMyName(user.displayName);
        setUserPhotoUrl(user.photoURL || null);

        // Ensure Firebase Auth ID token is ready before Firestore queries run (prevents transient permission-denied on account switch)
        try {
          await user.getIdToken();
        } catch {
          // Ignore token pre-warm error
        }

        setFirebaseUser(user);

        // If this user's own profile is already cached in localStorage, restore instantly with 0 Firestore reads on reload!
        const cachedSelf = loadCachedAuthProfile();
        if (
          cachedSelf &&
          cachedSelf.uid === user.uid &&
          sanitizeUsername(cachedSelf.username).length >= 3
        ) {
          const cleanCachedUname = sanitizeUsername(cachedSelf.username);
          setMyUsername(cleanCachedUname);
          if (cachedSelf.name) setMyName(cachedSelf.name);
          if (cachedSelf.email) setUserEmail(cachedSelf.email);
          if (cachedSelf.photoUrl) setUserPhotoUrl(cachedSelf.photoUrl);
          rememberUsernameUid(cleanCachedUname, user.uid);
          return;
        }

        const userDocPath = `users/${user.uid}`;
        try {
          let userSnap;
          try {
            userSnap = await getDoc(doc(db, 'users', user.uid));
          } catch {
            // Retry once after forcing token propagation if account just switched
            await user.getIdToken(true).catch(() => {});
            await new Promise((r) => setTimeout(r, 350));
            userSnap = await getDoc(doc(db, 'users', user.uid));
          }

          if (userSnap.exists()) {
            const data = userSnap.data();
            const displayName = (
              data.displayName ||
              user.displayName ||
              (user.email ? user.email.split('@')[0] : 'LetsTalk User')
            ).slice(0, 60);
            setMyName(displayName);
            if (data.createdAt) {
              setProfileCreatedAt(data.createdAt as Timestamp);
            }
            if (data.username) {
              const clean = sanitizeUsername(data.username);
              setMyUsername(clean);
              localStorage.setItem(MY_USERNAME_STORAGE_KEY, clean);
              rememberUsernameUid(clean, user.uid);
              saveCachedAuthProfile({
                uid: user.uid,
                email: user.email || '',
                name: displayName,
                username: clean,
                photoUrl: user.photoURL || null,
              });
              // Ensure /usernames/{clean} exists on initial account login
              try {
                const unameSnap = await getDoc(doc(db, 'usernames', clean));
                const safePhotoUrl = (user.photoURL || '').slice(0, 500);
                if (!unameSnap.exists()) {
                  const syncBatch = writeBatch(db);
                  syncBatch.set(doc(db, 'usernames', clean), {
                    uid: user.uid,
                    username: clean,
                    displayName,
                    photoUrl: safePhotoUrl,
                    isOnline: true,
                    lastSeenAt: serverTimestamp(),
                    createdAt: serverTimestamp(),
                  });
                  if (data.username !== clean) {
                    syncBatch.update(doc(db, 'users', user.uid), {
                      username: clean,
                      displayName,
                      updatedAt: serverTimestamp(),
                    });
                  }
                  await syncBatch.commit();
                } else if (unameSnap.data()?.uid === user.uid) {
                  const cloudBio =
                    typeof unameSnap.data()?.bio === 'string'
                      ? String(unameSnap.data()?.bio).slice(0, 150)
                      : '';
                  if (cloudBio) {
                    setMyBio(cloudBio);
                    try {
                      localStorage.setItem('letstalk_my_bio_v1', cloudBio);
                    } catch {
                      // Ignore storage errors
                    }
                  }
                }
              } catch {
                // Ignore secondary username sync errors
              }
            }
          } else {
            const emailPrefix = user.email ? sanitizeUsername(user.email.split('@')[0]) : '';
            const fallbackBase = sanitizeUsername(`user_${user.uid.slice(0, 6).toLowerCase()}`);
            const storedInitial = sanitizeUsername(getOrIssueInitialUsername());
            const baseCandidate =
              emailPrefix.length >= 3
                ? emailPrefix
                : storedInitial.length >= 3
                ? storedInitial
                : fallbackBase;

            const candidatePool = Array.from(
              new Set(
                [
                  baseCandidate,
                  sanitizeUsername(`${baseCandidate.slice(0, 15)}_${user.uid.slice(0, 4).toLowerCase()}`),
                  sanitizeUsername(`user_${user.uid.slice(0, 8).toLowerCase()}`),
                  sanitizeUsername(`user_${user.uid.slice(0, 12).toLowerCase()}`),
                ].filter((c) => c.length >= 3)
              )
            );

            let chosenUsername = candidatePool[0] || fallbackBase;
            let chosenSnapExistsForSelf = false;

            for (const candidate of candidatePool) {
              const snap = await getDoc(doc(db, 'usernames', candidate));
              if (!snap.exists()) {
                chosenUsername = candidate;
                chosenSnapExistsForSelf = false;
                break;
              }
              if (snap.data()?.uid === user.uid) {
                chosenUsername = candidate;
                chosenSnapExistsForSelf = true;
                break;
              }
            }

            const batch = writeBatch(db);
            const displayName = (
              user.displayName ||
              (user.email ? user.email.split('@')[0] : 'LetsTalk User')
            ).slice(0, 60);
            const safePhotoUrl = (user.photoURL || '').slice(0, 500);

            if (chosenSnapExistsForSelf) {
              batch.update(doc(db, 'usernames', chosenUsername), {
                displayName,
                ...(safePhotoUrl ? { photoUrl: safePhotoUrl } : {}),
                isOnline: true,
                lastSeenAt: serverTimestamp(),
              });
            } else {
              batch.set(doc(db, 'usernames', chosenUsername), {
                uid: user.uid,
                username: chosenUsername,
                displayName,
                photoUrl: safePhotoUrl,
                isOnline: true,
                lastSeenAt: serverTimestamp(),
                createdAt: serverTimestamp(),
              });
            }

            batch.set(doc(db, 'users', user.uid), {
              uid: user.uid,
              username: chosenUsername,
              displayName,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            await batch.commit();
            setMyUsername(chosenUsername);
            localStorage.setItem(MY_USERNAME_STORAGE_KEY, chosenUsername);
            rememberUsernameUid(chosenUsername, user.uid);
            saveCachedAuthProfile({
              uid: user.uid,
              email: user.email || '',
              name: displayName,
              username: chosenUsername,
              photoUrl: user.photoURL || null,
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, userDocPath);
        }
      } else {
        setFirebaseUser(null);
        clearCachedAuthProfile();
        setIsGoogleConnected(false);
        setUserEmail('');
        setMyName('');
        setMyUsername('');
        setUserPhotoUrl(null);
      }
    });

    return () => unsubscribeAuth();
  }, []);

  // 2. Read-Once Contacts Loader (/users/{uid}/contacts):
  // If contacts for this user UID are already saved in localStorage, use localStorage directly with 0 Firestore reads on reload!
  useEffect(() => {
    if (!firebaseUser) return;
    let cachedUid = '';
    try {
      cachedUid = localStorage.getItem(CACHED_CONTACTS_UID_STORAGE_KEY) || '';
    } catch {
      // Ignore storage read error
    }
    if (cachedUid === firebaseUser.uid) {
      return;
    }

    let cancelled = false;
    const contactsPath = `users/${firebaseUser.uid}/contacts`;
    const contactsQuery = query(
      collection(db, 'users', firebaseUser.uid, 'contacts'),
      where('ownerId', '==', firebaseUser.uid)
    );

    getDocs(contactsQuery)
      .then((snapshot) => {
        if (cancelled) return;
        const loaded: ContactItem[] = snapshot.docs.map((docSnap) => {
          const d = docSnap.data();
          const name = String(d.name || 'Contact');
          return {
            id: docSnap.id,
            name,
            username: sanitizeUsername(String(d.username || docSnap.id)),
            initial: name.charAt(0).toUpperCase() || 'U',
            avatarColor: String(d.avatarColor || 'bg-[#0066FF]'),
          };
        });
        setContacts(loaded);
        saveCachedContacts(loaded, firebaseUser.uid);
      })
      .catch((err) => {
        handleFirestoreError(err, OperationType.LIST, contactsPath);
      });

    return () => {
      cancelled = true;
    };
  }, [firebaseUser]);

  // 2b. Read-Once Contact Profile Cache + On-Demand Live Listener:
  // - Any newly added contact not yet in localStorage is fetched ONCE with getDoc and saved permanently to localStorage (0 reads on future reloads!)
  // - Live onSnapshot listener is attached ONLY to the single user currently in an active Audio/Video Call or open in Profile Detail
  useEffect(() => {
    const allKnownUsernames = new Set<string>(
      [
        ...contacts.map((c) => sanitizeUsername(c.username)),
        ...Object.keys(chatRoomPreviews).map((u) => sanitizeUsername(u)),
        ...Object.keys(unreadChatUsernames).map((u) => sanitizeUsername(u)),
        detailContactUsername ? sanitizeUsername(detailContactUsername) : '',
        activeChatContact ? sanitizeUsername(activeChatContact.username) : '',
        selectedContact ? sanitizeUsername(selectedContact.username) : '',
      ].filter((u) => u.length >= 3 && u !== sanitizeUsername(myUsername))
    );

    // 1. Read-Once fetch ONLY for brand-new contacts never cached in localStorage yet
    allKnownUsernames.forEach((uname) => {
      if (fetchedProfileUsernamesRef.current.has(uname)) return;
      fetchedProfileUsernamesRef.current.add(uname);
      getDoc(doc(db, 'usernames', uname))
        .then((snap) => {
          if (snap.exists()) {
            applyAndCacheContactProfile(uname, snap.data());
          }
        })
        .catch(() => {
          fetchedProfileUsernamesRef.current.delete(uname);
        });
    });

    // 2. Attach live onSnapshot ONLY to the 1 user currently in an active Call or open in Contact Profile Detail
    const liveWatchedUsernames = new Set<string>();
    if (detailContactUsername && sanitizeUsername(detailContactUsername).length >= 3) {
      liveWatchedUsernames.add(sanitizeUsername(detailContactUsername));
    }
    if (
      (activeScreen === 'audio-call' || activeScreen === 'video-call') &&
      selectedContact &&
      sanitizeUsername(selectedContact.username).length >= 3
    ) {
      liveWatchedUsernames.add(sanitizeUsername(selectedContact.username));
    }

    const activeMap = presenceUnsubsRef.current;

    Array.from(activeMap.keys()).forEach((uname) => {
      if (!liveWatchedUsernames.has(uname)) {
        const unsub = activeMap.get(uname);
        if (unsub) unsub();
        activeMap.delete(uname);
      }
    });

    liveWatchedUsernames.forEach((uname) => {
      if (activeMap.has(uname)) return;
      const unsub = onSnapshot(
        doc(db, 'usernames', uname),
        (snap) => {
          if (!snap.exists()) return;
          applyAndCacheContactProfile(uname, snap.data());
        },
        () => {}
      );
      activeMap.set(uname, unsub);
    });
  }, [
    contacts,
    chatRoomPreviews,
    unreadChatUsernames,
    detailContactUsername,
    activeChatContact,
    selectedContact,
    activeScreen,
    myUsername,
  ]);

  // Clean up all username listeners on unmount
  useEffect(() => {
    const activeMap = presenceUnsubsRef.current;
    return () => {
      activeMap.forEach((unsub) => unsub());
      activeMap.clear();
    };
  }, []);

  const isUsernameOnline = (username: string): boolean => {
    const clean = sanitizeUsername(username);
    if (!clean) return false;
    if (clean === sanitizeUsername(myUsername)) {
      return isGoogleConnected;
    }
    const peer = chatP2PPeersRef.current.get(clean);
    if (peer?.dc?.readyState === 'open') {
      return true;
    }
    const presence = contactPresenceMap[clean];
    if (!presence || !presence.isOnline || presence.lastSeenMs <= 0) return false;
    return presenceClockNow - presence.lastSeenMs < 420000;
  };

  // 3. Live Cloud check on `/usernames/{cleanDraft}` whenever typing in the Claim Modal
  const cleanDraft = sanitizeUsername(usernameDraft);

  useEffect(() => {
    if (!showUsernameModal || cleanDraft.length < 3) return;

    let cancelled = false;
    setCloudCheckingUsername(true);

    const timer = setTimeout(async () => {
      try {
        const snap = await getDoc(doc(db, 'usernames', cleanDraft));
        if (cancelled) return;
        const existsOtherOwner =
          snap.exists() && (!firebaseUser || snap.data()?.uid !== firebaseUser.uid);
        setCloudTakenMap((prev) => ({
          ...prev,
          [cleanDraft]: existsOtherOwner,
        }));
        if (existsOtherOwner) {
          setTakenUsernames((prev) => {
            if (prev.includes(cleanDraft)) return prev;
            const next = [...prev, cleanDraft];
            saveTakenUsernamesRegistry(next);
            return next;
          });
        }
      } catch {
        // Ignore transient lookup errors
      } finally {
        if (!cancelled) {
          setCloudCheckingUsername(false);
        }
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cleanDraft, showUsernameModal, firebaseUser]);

  // 4. Live search lookup in Cloud `/usernames/{cleanAddQuery}` when searching in the Add Contact Interface
  // ONLY returns real usernames manually created by users in Firebase!
  const cleanAddQuery = sanitizeUsername(addContactSearchQuery);

  useEffect(() => {
    if (activeScreen !== 'add-contact' || cleanAddQuery.length < 3) {
      setCloudSearchedUser(null);
      setIsSearchingCloudUser(false);
      return;
    }

    let cancelled = false;
    setIsSearchingCloudUser(true);

    const timer = setTimeout(async () => {
      try {
        const snap = await getDoc(doc(db, 'usernames', cleanAddQuery));
        if (cancelled) return;
        if (snap.exists()) {
          const data = snap.data();
          applyAndCacheContactProfile(cleanAddQuery, data);
          setCloudSearchedUser({
            username: cleanAddQuery,
            name: String(data.displayName || formatDisplayNameFromUsername(cleanAddQuery)),
            avatarColor: 'bg-[#0066FF]',
          });
        } else {
          setCloudSearchedUser(null);
        }
      } catch {
        setCloudSearchedUser(null);
      } finally {
        if (!cancelled) {
          setIsSearchingCloudUser(false);
        }
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cleanAddQuery, activeScreen, firebaseUser]);

  // 4b. Live search lookup in Cloud `/usernames/{cleanChatSearchQuery}` when searching in the Chat Tab
  // Allows anyone to search any @username directly in the Chat tab and message them without saving to contacts
  const cleanChatSearchQuery = sanitizeUsername(chatSearchQuery);

  useEffect(() => {
    if (
      activeTab !== 'chat' ||
      cleanChatSearchQuery.length < 3 ||
      cleanChatSearchQuery === sanitizeUsername(myUsername)
    ) {
      setChatCloudSearchedUser(null);
      setIsSearchingChatCloudUser(false);
      return;
    }

    let cancelled = false;
    setIsSearchingChatCloudUser(true);

    const timer = setTimeout(async () => {
      try {
        const snap = await getDoc(doc(db, 'usernames', cleanChatSearchQuery));
        if (cancelled) return;
        if (snap.exists()) {
          const data = snap.data();
          applyAndCacheContactProfile(cleanChatSearchQuery, data);
          const dirName = String(
            data?.displayName || formatDisplayNameFromUsername(cleanChatSearchQuery)
          ).trim();
          setChatCloudSearchedUser({
            username: cleanChatSearchQuery,
            name: dirName || formatDisplayNameFromUsername(cleanChatSearchQuery),
            avatarColor: 'bg-[#0066FF]',
          });
        } else {
          setChatCloudSearchedUser(null);
        }
      } catch {
        setChatCloudSearchedUser(null);
      } finally {
        if (!cancelled) {
          setIsSearchingChatCloudUser(false);
        }
      }
    }, 180);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [cleanChatSearchQuery, activeTab, myUsername]);

  // Monitor real browser network connection quality automatically (unclickable live indicator)
  useEffect(() => {
    const conn = (
      navigator as unknown as {
        connection?: {
          effectiveType?: string;
          rtt?: number;
          downlink?: number;
          addEventListener?: (type: string, listener: () => void) => void;
          removeEventListener?: (type: string, listener: () => void) => void;
        };
      }
    ).connection;

    const updateFromNavigator = () => {
      if (!navigator.onLine) {
        setNetworkQuality('weak');
        return;
      }

      if (conn) {
        const eff = conn.effectiveType || '4g';
        const rtt = conn.rtt ?? 50;
        const downlink = conn.downlink ?? 10;
        if (eff === 'slow-2g' || eff === '2g' || (rtt > 350 && downlink < 1)) {
          setNetworkQuality('weak');
        } else if (eff === '3g' || rtt > 160 || downlink < 2.5) {
          setNetworkQuality('medium');
        } else {
          setNetworkQuality('excellent');
        }
      } else {
        setNetworkQuality('excellent');
      }
    };

    updateFromNavigator();
    window.addEventListener('online', updateFromNavigator);
    window.addEventListener('offline', updateFromNavigator);
    conn?.addEventListener?.('change', updateFromNavigator);
    const intervalId = window.setInterval(updateFromNavigator, 4000);

    return () => {
      window.removeEventListener('online', updateFromNavigator);
      window.removeEventListener('offline', updateFromNavigator);
      conn?.removeEventListener?.('change', updateFromNavigator);
      window.clearInterval(intervalId);
    };
  }, []);

  // Sync live networkQuality changes to /usernames/{myUsername} ONLY during an active Audio/Video Call
  // so idle tabs never waste daily Firestore read/write quota
  useEffect(() => {
    if (activeScreen !== 'audio-call' && activeScreen !== 'video-call') return;
    const cleanMyUname = sanitizeUsername(myUsername);
    if (!firebaseUser || cleanMyUname.length < 3) return;
    if (!auth.currentUser || auth.currentUser.uid !== firebaseUser.uid) return;
    if (lastPublishedNetQualityRef.current === networkQuality) return;
    lastPublishedNetQualityRef.current = networkQuality;
    updateDoc(doc(db, 'usernames', cleanMyUname), {
      networkQuality,
      lastSeenAt: serverTimestamp(),
    }).catch(() => {});
  }, [networkQuality, firebaseUser, myUsername, activeScreen]);

  const playTapSound = (_freq1 = 770, _freq2 = 1336) => {
    // UI tap/click sound disabled per user preference
  };

  const ensureAudioContext = (): AudioContext | null => {
    try {
      const AudioContextClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextClass) return null;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioContextClass();
      }
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {});
      }
      return audioCtxRef.current;
    } catch {
      return null;
    }
  };

  const playWalkieBeep = (kind: 'start' | 'stop') => {
    try {
      const ctx = ensureAudioContext();
      if (!ctx) return;
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      if (kind === 'start') {
        osc.frequency.setValueAtTime(880, now);
        osc.frequency.exponentialRampToValueAtTime(1320, now + 0.065);
        gain.gain.setValueAtTime(0.06, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.08);
      } else {
        osc.frequency.setValueAtTime(980, now);
        osc.frequency.exponentialRampToValueAtTime(640, now + 0.055);
        gain.gain.setValueAtTime(0.05, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.07);
      }
    } catch {
      // Ignore audio errors
    }
  };

  const formatTimeWithAmPm = (rawTime: string): string => {
    const trimmed = (rawTime || '').trim();
    if (!trimmed) return '';
    const amPmMatch = trimmed.match(/^0?(\d{1,2}):(\d{2})\s*([ap]\.?m\.?)$/i);
    if (amPmMatch) {
      const hour = Number(amPmMatch[1]);
      const minute = amPmMatch[2];
      const period = amPmMatch[3].toUpperCase().startsWith('P') ? 'PM' : 'AM';
      return `${hour}:${minute} ${period}`;
    }
    const twentyFourMatch = trimmed.match(/^(\d{1,2}):(\d{2})$/);
    if (twentyFourMatch) {
      const hours24 = Number(twentyFourMatch[1]);
      const minute = twentyFourMatch[2];
      if (!Number.isNaN(hours24) && hours24 >= 0 && hours24 <= 23) {
        const period = hours24 >= 12 ? 'PM' : 'AM';
        const hour12 = hours24 % 12 || 12;
        return `${hour12}:${minute} ${period}`;
      }
    }
    return trimmed;
  };

  const recordCallHistoryEntry = (
    contact: ContactItem,
    callType: 'audio' | 'video' | 'incoming'
  ) => {
    const now = new Date();
    const timeLabel = now.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    const entry: CallHistoryItem = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      contactName: contact.name,
      username: sanitizeUsername(contact.username),
      initial: contact.initial || contact.name.charAt(0).toUpperCase() || 'U',
      avatarColor: contact.avatarColor || 'bg-[#0066FF]',
      callType,
      timeLabel,
    };
    setCallHistory((prev) => {
      const updated = [entry, ...prev].slice(0, 30);
      saveCallHistory(updated);
      return updated;
    });
  };

  const pushAppNotification = (
    title: string,
    message: string,
    category: 'app' | 'account' | 'call' = 'app'
  ) => {
    const time = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    const item: AppNotification = {
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      message,
      time,
      category,
      unread: true,
    };
    setAppNotifications((prev) => {
      const updated = [item, ...prev].slice(0, 30);
      saveAppNotifications(updated);
      return updated;
    });
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    setIsSigningIn(true);
    try {
      const res = await signInWithPopup(auth, googleProvider);
      if (res.user) {
        setIsGoogleConnected(true);
        if (res.user.email) setUserEmail(res.user.email);
        if (res.user.displayName) setMyName(res.user.displayName);
        setUserPhotoUrl(res.user.photoURL || null);
        pushAppNotification(
          'Signed in to LetsTalk',
          `Connected as ${res.user.displayName || res.user.email || 'Google Account'}.`,
          'account'
        );
      }
    } catch (err: unknown) {
      const code = (err as { code?: string })?.code || '';
      if (code === 'auth/popup-closed-by-user') {
        setAuthError('Google login window was closed. Tap again to connect your Gmail.');
      } else if (code === 'auth/popup-blocked') {
        setAuthError('Popup was blocked by browser. Please allow popups for LetsTalk.');
      } else {
        setAuthError(
          err instanceof Error ? err.message : 'Unable to connect Google account right now.'
        );
      }
    } finally {
      setIsSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    const cleanMyUname = sanitizeUsername(myUsername);
    if (firebaseUser && cleanMyUname.length >= 3) {
      try {
        await updateDoc(doc(db, 'usernames', cleanMyUname), {
          isOnline: false,
          lastSeenAt: serverTimestamp(),
        });
      } catch {
        // Ignore offline status update error during sign-out
      }
    }
    try {
      await signOut(auth);
    } catch {
      // Ignore sign-out errors
    }
    setShowLogoutConfirmModal(false);
    setFirebaseUser(null);
    setIsGoogleConnected(false);
    setUserEmail('');
    setMyName('');
    setMyUsername('');
    setUserPhotoUrl(null);
    setContacts([]);
    clearCachedAuthProfile();
    try {
      localStorage.removeItem(MY_USERNAME_STORAGE_KEY);
      localStorage.removeItem(CACHED_CONTACTS_UID_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  };

  // Live @username availability evaluation
  const takenSet = new Set<string>(
    [...takenUsernames, ...contacts.map((c) => sanitizeUsername(c.username))].filter(Boolean)
  );
  const isSameAsCurrent = cleanDraft === myUsername;
  const isDraftTooShort = cleanDraft.length > 0 && cleanDraft.length < 3;
  const isDraftTaken =
    cleanDraft.length >= 3 &&
    !isSameAsCurrent &&
    (takenSet.has(cleanDraft) || cloudTakenMap[cleanDraft] === true);
  const isDraftAvailable =
    cleanDraft.length >= 3 &&
    !cloudCheckingUsername &&
    (isSameAsCurrent || (!takenSet.has(cleanDraft) && !cloudTakenMap[cleanDraft]));
  const usernameSuggestions = isDraftTaken
    ? generateAvailableSuggestions(cleanDraft, takenSet)
    : [];

  const handleClaimUsername = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDraftAvailable || cleanDraft.length < 3 || isSavingToCloud) return;

    const trimmedName = (
      nameDraft.trim() ||
      myName ||
      firebaseUser?.displayName ||
      'LetsTalk User'
    ).slice(0, 60);
    const trimmedBio = bioDraft.trim().slice(0, 150);
    const oldUsername = sanitizeUsername(myUsername);

    // Immediately update profile state & close full-screen Edit Profile on single click
    const updatedRegistry = Array.from(
      new Set([...takenUsernames.filter((u) => u !== oldUsername), cleanDraft])
    );
    setTakenUsernames(updatedRegistry);
    saveTakenUsernamesRegistry(updatedRegistry);
    setMyUsername(cleanDraft);
    setMyName(trimmedName);
    setMyBio(trimmedBio);
    try {
      localStorage.setItem(MY_USERNAME_STORAGE_KEY, cleanDraft);
      localStorage.setItem('letstalk_my_bio_v1', trimmedBio);
    } catch {
      // Ignore storage errors
    }
    if (firebaseUser) {
      saveCachedAuthProfile({
        uid: firebaseUser.uid,
        email: userEmail || firebaseUser.email || '',
        name: trimmedName,
        username: cleanDraft,
        photoUrl: userPhotoUrl || firebaseUser.photoURL || null,
      });
    }
    setUsernameSavedSuccess(false);
    setShowUsernameModal(false);

    pushAppNotification(
      'Profile Updated',
      `Your profile (${trimmedName} • @${cleanDraft}) has been saved.`,
      'account'
    );

    if (!firebaseUser) return;

    setIsSavingToCloud(true);
    try {
      const targetSnap = await getDoc(doc(db, 'usernames', cleanDraft));
      if (targetSnap.exists() && targetSnap.data()?.uid !== firebaseUser.uid) {
        setCloudTakenMap((prev) => ({ ...prev, [cleanDraft]: true }));
        const nextTaken = Array.from(new Set([...updatedRegistry, cleanDraft]));
        setTakenUsernames(nextTaken);
        saveTakenUsernamesRegistry(nextTaken);
        setMyUsername(oldUsername);
        try {
          localStorage.setItem(MY_USERNAME_STORAGE_KEY, oldUsername);
        } catch {
          // Ignore storage errors
        }
        setIsSavingToCloud(false);
        return;
      }

      const userDocSnap = await getDoc(doc(db, 'users', firebaseUser.uid));
      const batch = writeBatch(db);

      if (targetSnap.exists() && targetSnap.data()?.uid === firebaseUser.uid) {
        batch.update(doc(db, 'usernames', cleanDraft), {
          displayName: trimmedName,
          bio: trimmedBio,
          lastSeenAt: serverTimestamp(),
        });
      } else {
        batch.set(doc(db, 'usernames', cleanDraft), {
          uid: firebaseUser.uid,
          username: cleanDraft,
          displayName: trimmedName,
          photoUrl: (firebaseUser.photoURL || '').slice(0, 500),
          bio: trimmedBio,
          isOnline: true,
          lastSeenAt: serverTimestamp(),
          networkQuality: networkQualityRef.current,
          createdAt: serverTimestamp(),
        });
      }

      if (oldUsername && oldUsername !== cleanDraft) {
        const oldSnap = await getDoc(doc(db, 'usernames', oldUsername));
        if (oldSnap.exists() && oldSnap.data()?.uid === firebaseUser.uid) {
          batch.delete(doc(db, 'usernames', oldUsername));
        }
      }

      if (userDocSnap.exists()) {
        batch.update(doc(db, 'users', firebaseUser.uid), {
          username: cleanDraft,
          displayName: trimmedName,
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(doc(db, 'users', firebaseUser.uid), {
          uid: firebaseUser.uid,
          username: cleanDraft,
          displayName: trimmedName,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();

      // Immediately push the profile change (Name, Bio, Photo) to all active P2P peers
      // and known chat rooms so contacts update their localStorage cache in real time with 0 polling!
      const profileSyncObj = {
        u: cleanDraft,
        n: trimmedName,
        b: trimmedBio,
        p: (userPhotoUrl || firebaseUser.photoURL || '').slice(0, 350),
        uid: firebaseUser.uid,
      };
      chatP2PPeersRef.current.forEach((peer) => {
        if (peer.dc && peer.dc.readyState === 'open') {
          try {
            peer.dc.send(
              JSON.stringify({
                type: 'chat_profile_sync',
                profile: profileSyncObj,
              })
            );
          } catch {
            // Ignore P2P send error
          }
        }
      });
      const encodedProfileMarker = `__LT_PROFILE__:${JSON.stringify(profileSyncObj)}`.slice(0, 900);
      knownChatRoomIdsRef.current.forEach((roomId) => {
        updateDoc(doc(db, 'chats', roomId), {
          lastMessageText: encodedProfileMarker,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `usernames/${cleanDraft}`);
    } finally {
      setIsSavingToCloud(false);
    }
  };

  const openClaimUsernameModal = () => {
    setNameDraft(myName || 'LetsTalk User');
    setUsernameDraft(myUsername);
    setBioDraft(myBio);
    setUsernameSavedSuccess(false);
    setShowUsernameModal(true);
  };

  const openAddContactSearchScreen = () => {
    playTapSound();
    setAddContactSearchQuery('');
    setCustomDisplayNameInput('');
    setRecentlyAddedUsername(null);
    setActiveScreen('add-contact');
  };

  // Cleanup all active WebRTC streams, peer connections, and signaling listeners
  const cleanupCallResources = () => {
    if (callDocUnsubRef.current) {
      callDocUnsubRef.current();
      callDocUnsubRef.current = null;
    }
    if (candidatesUnsubRef.current) {
      candidatesUnsubRef.current();
      candidatesUnsubRef.current = null;
    }
    if (micAnalyserTimerRef.current) {
      window.clearInterval(micAnalyserTimerRef.current);
      micAnalyserTimerRef.current = null;
    }
    if (qosStatsTimerRef.current) {
      window.clearInterval(qosStatsTimerRef.current);
      qosStatsTimerRef.current = null;
    }
    if (adaptiveMonitorCleanupRef.current) {
      adaptiveMonitorCleanupRef.current();
      adaptiveMonitorCleanupRef.current = null;
    }
    stopAllCallTones();
    if (iceRestartTimerRef.current) {
      window.clearTimeout(iceRestartTimerRef.current);
      iceRestartTimerRef.current = null;
    }
    if (peerConnectionRef.current) {
      try {
        peerConnectionRef.current.onicecandidate = null;
        peerConnectionRef.current.ontrack = null;
        peerConnectionRef.current.close();
      } catch {
        // Ignore close errors
      }
      peerConnectionRef.current = null;
    }
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore stop errors
        }
      });
      localStreamRef.current = null;
    }
    if (remoteStreamRef.current) {
      remoteStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore stop errors
        }
      });
      remoteStreamRef.current = null;
    }
    if (remoteVideoStreamRef.current) {
      remoteVideoStreamRef.current.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // Ignore stop errors
        }
      });
      remoteVideoStreamRef.current = null;
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = null;
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = null;
    }
    try {
      remoteSourceNodeRef.current?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    try {
      remoteCompressorNodeRef.current?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    try {
      remoteGainNodeRef.current?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    remoteSourceNodeRef.current = null;
    remoteCompressorNodeRef.current = null;
    remoteGainNodeRef.current = null;
    boostedStreamRef.current = null;
    setHasLocalVideoStream(false);
    setHasRemoteVideoStream(false);
    setIsSpeakerOn(false);
    setIsLoudBoost(false);
    setShowAudioCallMoreMenu(false);
    setPipCorner('bottom-right');
    setPipDragOffset(null);
    pipDragRef.current = null;
    setCallStatus('idle');
    setCallSeconds(0);
    setActiveCallId(null);
    setMediaNotice(null);
    setAdaptiveCallProfile('hd');
    isCallDocReadyRef.current = false;
    isRemoteDescSetRef.current = false;
    outgoingIceQueueRef.current = [];
    pendingRemoteCandidatesRef.current = [];
  };

  // Attach local & remote MediaStreams to video/audio DOM elements (isolated audio-only & video-only sinks)
  useEffect(() => {
    if (localVideoRef.current && localStreamRef.current) {
      if (localVideoRef.current.srcObject !== localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
      }
      localVideoRef.current.play().catch(() => {});
    }
    if (remoteVideoRef.current && remoteVideoStreamRef.current) {
      if (remoteVideoRef.current.srcObject !== remoteVideoStreamRef.current) {
        remoteVideoRef.current.srcObject = remoteVideoStreamRef.current;
      }
      remoteVideoRef.current.muted = true;
      remoteVideoRef.current.play().catch(() => {});
    }
    if (remoteAudioRef.current && remoteStreamRef.current) {
      if (remoteAudioRef.current.srcObject !== remoteStreamRef.current) {
        remoteAudioRef.current.srcObject = remoteStreamRef.current;
      }
      // Normal call mode (isSpeakerOn === false) plays at 50% volume; Speaker ON plays at full 100% volume.
      remoteAudioRef.current.muted = false;
      remoteAudioRef.current.volume = isSpeakerOn ? 1.0 : 0.5;
      remoteAudioRef.current.play().catch(() => {});
    }
  }, [activeScreen, hasLocalVideoStream, hasRemoteVideoStream, isSpeakerOn, isLoudBoost, callStatus]);

  // Suspend shared Web AudioContext while a live call is connected (unless Loud Boost is ON)
  // so Android AudioFocus NEVER ducks or pumps the native WebRTC voice channel.
  useEffect(() => {
    if (
      (activeScreen === 'audio-call' || activeScreen === 'video-call') &&
      callStatus === 'connected' &&
      !isLoudBoost &&
      audioCtxRef.current &&
      audioCtxRef.current.state === 'running'
    ) {
      audioCtxRef.current.suspend().catch(() => {});
    }
  }, [activeScreen, callStatus, isLoudBoost]);

  // Sync remote audio volume (50% in normal mode, 100% when Speaker is ON) and never mute incoming voice
  useEffect(() => {
    const remoteMedia = remoteStreamRef.current;

    if (!isLoudBoost) {
      if (remoteGainNodeRef.current && audioCtxRef.current) {
        remoteGainNodeRef.current.gain.setTargetAtTime(0, audioCtxRef.current.currentTime, 0.03);
      }
      if (remoteAudioRef.current) {
        remoteAudioRef.current.muted = false;
        remoteAudioRef.current.volume = isSpeakerOn ? 1.0 : 0.5;
      }
      return;
    }

    if (!remoteMedia || remoteMedia.getAudioTracks().length === 0) return;

    try {
      const AudioContextClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextClass) return;

      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioContextClass();
      }
      const ctx = audioCtxRef.current;

      if (boostedStreamRef.current !== remoteMedia || !remoteGainNodeRef.current) {
        try {
          remoteSourceNodeRef.current?.disconnect();
          remoteCompressorNodeRef.current?.disconnect();
          remoteGainNodeRef.current?.disconnect();
        } catch {
          // Ignore disconnect errors
        }

        const source = ctx.createMediaStreamSource(remoteMedia);
        const gainNode = ctx.createGain();
        gainNode.gain.value = isSpeakerOn ? 0.55 : 0;

        // Post-gain brickwall safety limiter keeps peaks below -1 dBFS so audio NEVER clips or tears
        const limiter = ctx.createDynamicsCompressor();
        limiter.threshold.value = -3;
        limiter.knee.value = 6;
        limiter.ratio.value = 12;
        limiter.attack.value = 0.002;
        limiter.release.value = 0.12;

        source.connect(gainNode);
        gainNode.connect(limiter);
        limiter.connect(ctx.destination);

        remoteSourceNodeRef.current = source;
        remoteCompressorNodeRef.current = limiter;
        remoteGainNodeRef.current = gainNode;
        boostedStreamRef.current = remoteMedia;
      }

      const targetGain = isSpeakerOn ? 0.55 : 0;
      ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running' && remoteGainNodeRef.current) {
            remoteGainNodeRef.current.gain.setTargetAtTime(targetGain, ctx.currentTime, 0.04);
          }
          if (remoteAudioRef.current) {
            remoteAudioRef.current.muted = false;
            remoteAudioRef.current.volume = isSpeakerOn ? 1.0 : 0.5;
          }
        })
        .catch(() => {
          if (remoteAudioRef.current) {
            remoteAudioRef.current.muted = false;
            remoteAudioRef.current.volume = isSpeakerOn ? 1.0 : 0.5;
          }
        });
    } catch {
      if (remoteAudioRef.current) {
        remoteAudioRef.current.muted = false;
        remoteAudioRef.current.volume = isSpeakerOn ? 1.0 : 0.5;
      }
    }
  }, [isLoudBoost, isSpeakerOn, callStatus, activeScreen]);

  // Real hardware Noise Cut toggle: re-acquires mic & hot-swaps via RTCRtpSender.replaceTrack
  // because Android Chrome ignores noiseSuppression changes in applyConstraints() on running tracks.
  const toggleNoiseCutCall = async () => {
    const nextNoiseCut = !isNoiseCut;
    setIsNoiseCut(nextNoiseCut);
    const currentAudioTrack = localStreamRef.current?.getAudioTracks()[0];
    if (!currentAudioTrack) return;

    try {
      await currentAudioTrack.applyConstraints(
        buildVoiceIsolationAudioConstraints(nextNoiseCut)
      );
    } catch {
      // Fallback to hardware stream re-acquisition below
    }

    if (navigator.mediaDevices?.getUserMedia && localStreamRef.current) {
      try {
        const freshAudioStream = await navigator.mediaDevices.getUserMedia({
          audio: buildVoiceIsolationAudioConstraints(nextNoiseCut),
          video: false,
        });
        const newAudioTrack = freshAudioStream.getAudioTracks()[0];
        if (newAudioTrack) {
          newAudioTrack.enabled = !isMuted;
          const oldAudioTracks = localStreamRef.current.getAudioTracks();
          if (peerConnectionRef.current) {
            const audioSender = peerConnectionRef.current
              .getSenders()
              .find((s) => s.track?.kind === 'audio');
            if (audioSender) {
              await audioSender.replaceTrack(newAudioTrack);
              void applyAdaptiveCallProfile(
                peerConnectionRef.current,
                adaptiveCallProfile
              );
            }
          }
          oldAudioTracks.forEach((t) => {
            localStreamRef.current?.removeTrack(t);
            t.stop();
          });
          localStreamRef.current.addTrack(newAudioTrack);
        }
      } catch {
        // Keep active track if mic re-acquire fails
      }
    }
  };

  // Live Call Timer: Strictly ONLY counts seconds after the other user answers (callStatus === 'connected')
  // Continues counting even if the user navigates to Home/Contacts while the call is ongoing
  useEffect(() => {
    if (callStatus !== 'connected') {
      return;
    }
    const timer = window.setInterval(() => {
      setCallSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [callStatus]);

  const stopRingtonePreview = () => {
    const previewAudio = ringtonePreviewAudioRef.current;
    if (previewAudio) {
      try {
        previewAudio.pause();
        previewAudio.currentTime = 0;
        previewAudio.src = '';
      } catch {
        // Ignore cleanup errors
      }
      ringtonePreviewAudioRef.current = null;
    }
    setPreviewingRingtoneId(null);
  };

  const toggleRingtonePreview = (id: RingtoneId) => {
    if (previewingRingtoneId === id && ringtonePreviewAudioRef.current) {
      stopRingtonePreview();
      return;
    }
    stopRingtonePreview();
    const chosen = RINGTONE_OPTIONS.find((r) => r.id === id) || RINGTONE_OPTIONS[0];
    try {
      const audio = new Audio(chosen.src);
      audio.volume = 1;
      audio.preload = 'auto';
      ringtonePreviewAudioRef.current = audio;
      setPreviewingRingtoneId(id);
      audio.onended = () => {
        if (ringtonePreviewAudioRef.current === audio) {
          ringtonePreviewAudioRef.current = null;
          setPreviewingRingtoneId(null);
        }
      };
      audio.onerror = () => {
        if (ringtonePreviewAudioRef.current === audio) {
          ringtonePreviewAudioRef.current = null;
          setPreviewingRingtoneId(null);
        }
      };
      audio.play().catch(() => {
        if (ringtonePreviewAudioRef.current === audio) {
          ringtonePreviewAudioRef.current = null;
          setPreviewingRingtoneId(null);
        }
      });
    } catch {
      setPreviewingRingtoneId(null);
    }
  };

  const handleSelectRingtone = (id: RingtoneId) => {
    setSelectedRingtoneId(id);
    saveSelectedRingtone(id);
    toggleRingtonePreview(id);
  };

  const killAudioElementHard = (audio: HTMLAudioElement | null) => {
    if (!audio) return;
    try {
      audio.onerror = null;
      audio.onended = null;
      audio.oncanplay = null;
      audio.loop = false;
      audio.muted = true;
      audio.volume = 0;
      audio.pause();
      audio.currentTime = 0;
      // Avoid calling audio.load() synchronously right before getUserMedia() so Android releases
      // STREAM_MUSIC audio focus instantaneously without delaying VOICE_COMMUNICATION call audio.
      audio.removeAttribute('src');
    } catch {
      // Ignore audio cleanup errors
    }
  };

  const stopIncomingRingtone = () => {
    ringtoneSessionIdRef.current += 1;
    killAudioElementHard(incomingRingtoneAudioRef.current);
    incomingRingtoneAudioRef.current = null;
    activeRingtoneAudiosRef.current.forEach((el) => {
      killAudioElementHard(el);
    });
    activeRingtoneAudiosRef.current.clear();
  };

  const stopOutgoingDialTone = () => {
    if (dialToneTimerRef.current !== null) {
      window.clearInterval(dialToneTimerRef.current);
      dialToneTimerRef.current = null;
    }
    killAudioElementHard(outgoingDialToneAudioRef.current);
    outgoingDialToneAudioRef.current = null;
  };

  const startOutgoingDialTone = () => {
    stopOutgoingDialTone();
    try {
      const audio = new Audio(DEFAULT_OUTGOING_DIALING_TUNE_SRC);
      audio.loop = true;
      audio.muted = false;
      audio.volume = isSpeakerOnRef.current ? 1.0 : 0.5;
      audio.preload = 'auto';
      outgoingDialToneAudioRef.current = audio;
      audio.play().catch(() => {});
    } catch {
      // Ignore audio element initialization error
    }
  };

  const stopAllCallTones = () => {
    stopIncomingRingtone();
    stopOutgoingDialTone();
    stopRingtonePreview();
  };

  // Stop any ringtone preview automatically when leaving Settings
  useEffect(() => {
    if (activeScreen !== 'settings') {
      stopRingtonePreview();
      setIsRingtonePickerOpen(false);
    }
  }, [activeScreen]);

  // Incoming Call MP3 Ringtone ONLY (never plays old tuck-tuck beep & hard-stops on answer/decline/end)
  useEffect(() => {
    if (activeScreen !== 'incoming') {
      stopIncomingRingtone();
      return;
    }

    stopAllCallTones();
    const sessionId = ++ringtoneSessionIdRef.current;
    const chosen =
      RINGTONE_OPTIONS.find((r) => r.id === selectedRingtoneId) || RINGTONE_OPTIONS[0];

    const audio = new Audio(chosen.src);
    audio.loop = true;
    audio.volume = 1;
    audio.muted = false;
    audio.preload = 'auto';
    incomingRingtoneAudioRef.current = audio;
    activeRingtoneAudiosRef.current.add(audio);

    const startAudioIfStillIncoming = () => {
      if (sessionId !== ringtoneSessionIdRef.current || activeScreenRef.current !== 'incoming') {
        killAudioElementHard(audio);
        activeRingtoneAudiosRef.current.delete(audio);
        return;
      }
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.then === 'function') {
        playPromise
          .then(() => {
            if (
              sessionId !== ringtoneSessionIdRef.current ||
              activeScreenRef.current !== 'incoming'
            ) {
              killAudioElementHard(audio);
              activeRingtoneAudiosRef.current.delete(audio);
            }
          })
          .catch(() => {
            // Do NOT play legacy tuck-tuck fallback beep if browser blocks autoplay
          });
      }
    };

    startAudioIfStillIncoming();

    return () => {
      if (ringtoneSessionIdRef.current === sessionId) {
        ringtoneSessionIdRef.current += 1;
      }
      killAudioElementHard(audio);
      activeRingtoneAudiosRef.current.delete(audio);
      if (incomingRingtoneAudioRef.current === audio) {
        incomingRingtoneAudioRef.current = null;
      }
    };
  }, [activeScreen, selectedRingtoneId]);

  // Play default outgoing dialing tune while placing an outgoing call (callStatus === 'ringing' and not incoming)
  // and hard-stop immediately the instant the call connects, fails, or ends.
  useEffect(() => {
    const isOutgoingRinging =
      callStatus === 'ringing' &&
      activeScreen !== 'incoming' &&
      (activeScreen === 'audio-call' || activeScreen === 'video-call' || activeCallId !== null);

    if (!isOutgoingRinging) {
      stopOutgoingDialTone();
      return;
    }

    if (!outgoingDialToneAudioRef.current) {
      startOutgoingDialTone();
    } else {
      outgoingDialToneAudioRef.current.volume = isSpeakerOn ? 1.0 : 0.5;
      if (outgoingDialToneAudioRef.current.paused) {
        outgoingDialToneAudioRef.current.play().catch(() => {});
      }
    }
  }, [activeScreen, callStatus, activeCallId, isSpeakerOn]);

  // Track elapsed ringing seconds for the Dialing (0-5s) -> Calling (5-15s) -> Ringing / 3s cycle sequence
  // and keep the outgoing dialing tune alive if mobile getUserMedia() momentarily pauses it
  useEffect(() => {
    if (callStatus !== 'ringing') {
      setRingingElapsedSeconds(0);
      return;
    }
    setRingingElapsedSeconds(0);
    const timer = window.setInterval(() => {
      setRingingElapsedSeconds((prev) => prev + 1);
      if (
        callStatusRef.current === 'ringing' &&
        activeScreenRef.current !== 'incoming' &&
        outgoingDialToneAudioRef.current &&
        outgoingDialToneAudioRef.current.paused
      ) {
        outgoingDialToneAudioRef.current.volume = isSpeakerOnRef.current ? 1.0 : 0.5;
        outgoingDialToneAudioRef.current.play().catch(() => {});
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [callStatus, activeCallId]);

  // Listen for real-time incoming WebRTC calls addressed to firebaseUser.uid
  useEffect(() => {
    if (!firebaseUser) return;
    let isInitialSnapshot = true;

    const incomingCallsQuery = query(
      collection(db, 'calls'),
      where('calleeUid', '==', firebaseUser.uid),
      where('status', '==', 'ringing')
    );

    const unsub = onSnapshot(
      incomingCallsQuery,
      (snap) => {
        snap.docChanges().forEach((change) => {
          const callId = change.doc.id;
          const data = change.doc.data();
          if (data.callerUsername && data.callerUid) {
            rememberUsernameUid(String(data.callerUsername), String(data.callerUid));
          }

          // If caller cancelled/ended the call while it was ringing on receiver's screen
          if (
            change.type === 'removed' ||
            (change.type === 'modified' && (data.status === 'ended' || data.status === 'declined'))
          ) {
            handledCallIdsRef.current.add(callId);
            setIncomingCallPayload((prev) => {
              if (prev && prev.callId === callId) {
                setActiveScreen('main');
                return null;
              }
              return prev;
            });
            return;
          }

          if (change.type === 'added' || change.type === 'modified') {
            if (
              data.status === 'ringing' &&
              data.offerSdp &&
              !handledCallIdsRef.current.has(callId)
            ) {
              // Only filter genuinely old calls (>10 min) on the very first snapshot
              if (isInitialSnapshot) {
                const createdMs =
                  data.createdAt && typeof data.createdAt.toMillis === 'function'
                    ? data.createdAt.toMillis()
                    : Date.now();
                if (Date.now() - createdMs > 600000) {
                  handledCallIdsRef.current.add(callId);
                  return;
                }
              }

              const incomingCallerUname = sanitizeUsername(data.callerUsername || 'user');
              if (blockedUsernamesRef.current.includes(incomingCallerUname)) {
                handledCallIdsRef.current.add(callId);
                return;
              }

              handledCallIdsRef.current.add(callId);
              const callerContact: ContactItem = {
                id: data.callerUsername || callId,
                name:
                  data.callerName ||
                  formatDisplayNameFromUsername(data.callerUsername || 'user'),
                username: sanitizeUsername(data.callerUsername || 'user'),
                initial: (data.callerName || 'U').charAt(0).toUpperCase(),
                avatarColor: 'bg-[#0066FF]',
              };
              setIncomingCallPayload({
                callId,
                callerUid: data.callerUid,
                callerUsername: sanitizeUsername(data.callerUsername || 'user'),
                callerName: callerContact.name,
                calleeUid: data.calleeUid,
                calleeUsername: sanitizeUsername(data.calleeUsername || 'user'),
                callType: data.callType === 'video' ? 'video' : 'audio',
                offerSdp: data.offerSdp,
              });
              setSelectedContact(callerContact);
              recordCallHistoryEntry(callerContact, 'incoming');
              pushAppNotification(
                data.callType === 'video' ? 'Incoming Video Call' : 'Incoming Audio Call',
                `${callerContact.name} (${formatUsername(callerContact.username)}) called you.`,
                'call'
              );
              setActiveScreen('incoming');
            }
          }
        });
        isInitialSnapshot = false;
      },
      (err) => {
        if (!isFirestoreQuotaError(err)) {
          console.warn('Incoming call listener warning:', err);
        }
      }
    );

    return () => unsub();
  }, [firebaseUser]);

  // Acquire real microphone (and camera for video calls) and start real-time mic waveform analyser
  const acquireMediaStream = async (
    mode: 'audio' | 'video',
    facing: 'user' | 'environment' = cameraFacingMode
  ): Promise<MediaStream | null> => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setMediaNotice('Live microphone/camera API is ready on HTTPS devices.');
      return null;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: buildVoiceIsolationAudioConstraints(isNoiseCut),
        video:
          mode === 'video'
            ? {
                facingMode: facing,
                width: { ideal: 640, max: 960 },
                height: { ideal: 480, max: 540 },
                frameRate: { ideal: 24, max: 24 },
              }
            : false,
      });

      // Leave audio contentHint unset so Opus runs in fullband natural voice mode (not thin narrowband speech)
      stream.getVideoTracks().forEach((track) => {
        try {
          track.contentHint = 'motion';
        } catch {
          // Ignore unsupported contentHint
        }
      });

      localStreamRef.current = stream;
      const hasVid = stream.getVideoTracks().length > 0;
      setHasLocalVideoStream(hasVid);
      setIsMuted(false);
      setIsCameraOff(false);
      setMediaNotice(null);

      // Keep the live microphone stream 100% pure native hardware WebRTC (no AudioContext tapping)
      // so Android Chrome stays in clean VOICE_COMMUNICATION mode with zero resampling crackle or CPU jank.
      return stream;
    } catch {
      // If video fails (e.g., no camera attached), fallback gracefully to audio-only
      if (mode === 'video') {
        try {
          const audioOnlyStream = await navigator.mediaDevices.getUserMedia({
            audio: buildVoiceIsolationAudioConstraints(isNoiseCut),
            video: false,
          });
          localStreamRef.current = audioOnlyStream;
          setHasLocalVideoStream(false);
          setMediaNotice('Camera unavailable — using HD Microphone audio.');
          return audioOnlyStream;
        } catch {
          // Fallback if mic permission denied
        }
      }
      setMediaNotice('Please allow Microphone/Camera permission in your browser for live audio/video.');
      return null;
    }
  };

  // Write a single ICE candidate to Firestore
  const writeIceCandidateToFirestore = async (
    callId: string,
    callerUid: string,
    calleeUid: string,
    senderUid: string,
    cand: { candidate: string; sdpMid: string; sdpMLineIndex: number }
  ) => {
    const candId = `cand_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const candPath = `calls/${callId}/candidates/${candId}`;
    try {
      await setDoc(doc(db, 'calls', callId, 'candidates', candId), {
        callerUid,
        calleeUid,
        senderUid,
        candidate: cand.candidate,
        sdpMid: cand.sdpMid,
        sdpMLineIndex: cand.sdpMLineIndex,
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      console.warn(`ICE candidate write skipped (${candPath}):`, err);
    }
  };

  // Flush any remote ICE candidates that arrived before pc.setRemoteDescription completed
  const flushPendingRemoteCandidates = async (pc: RTCPeerConnection) => {
    const queued = [...pendingRemoteCandidatesRef.current];
    pendingRemoteCandidatesRef.current = [];
    for (const candInit of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candInit));
      } catch {
        // Ignore invalid/duplicate ICE candidate
      }
    }
  };

  // Setup WebRTC PeerConnection and remote track handling + 200% Web Audio Gain boost
  const createWebRTCPeerConnection = (
    callId: string,
    callerUid: string,
    calleeUid: string,
    localStream: MediaStream | null,
    mode: 'audio' | 'video'
  ): RTCPeerConnection => {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    peerConnectionRef.current = pc;

    const remoteAudioMedia = new MediaStream();
    const remoteVideoMedia = new MediaStream();
    remoteStreamRef.current = remoteAudioMedia;
    remoteVideoStreamRef.current = remoteVideoMedia;

    if (localStream && localStream.getTracks().length > 0) {
      localStream.getTracks().forEach((track) => {
        pc.addTrack(track, localStream);
      });
      if (mode === 'video' && localStream.getVideoTracks().length === 0) {
        try {
          pc.addTransceiver('video', { direction: 'recvonly' });
        } catch {
          // Ignore transceiver error
        }
      }
    } else {
      // Ensure valid SDP m-lines even if browser mic/camera permission was denied
      try {
        pc.addTransceiver('audio', { direction: 'recvonly' });
        if (mode === 'video') {
          pc.addTransceiver('video', { direction: 'recvonly' });
        }
      } catch {
        // Ignore transceiver error
      }
    }

    if (qosStatsTimerRef.current) {
      window.clearInterval(qosStatsTimerRef.current);
      qosStatsTimerRef.current = null;
    }
    if (adaptiveMonitorCleanupRef.current) {
      adaptiveMonitorCleanupRef.current();
      adaptiveMonitorCleanupRef.current = null;
    }
    adaptiveMonitorCleanupRef.current = attachAdaptiveNetworkMonitor(pc, (profile) => {
      if (peerConnectionRef.current === pc) {
        setAdaptiveCallProfile(profile);
      }
    });

    pc.oniceconnectionstatechange = () => {
      if (peerConnectionRef.current !== pc) return;
      const state = pc.iceConnectionState;
      if (state === 'connected' || state === 'completed') {
        stopAllCallTones();
        if (audioCtxRef.current && audioCtxRef.current.state === 'running') {
          audioCtxRef.current.suspend().catch(() => {});
        }
        if (callStatusRef.current === 'ringing') {
          setCallStatus('connected');
        }
        if (iceRestartTimerRef.current) {
          window.clearTimeout(iceRestartTimerRef.current);
          iceRestartTimerRef.current = null;
        }
        setMediaNotice(null);
        // Ensure remote audio sink resumes immediately once ICE media path opens
        if (remoteAudioRef.current && remoteStreamRef.current) {
          remoteAudioRef.current.muted = false;
          remoteAudioRef.current.volume = isSpeakerOnRef.current ? 1.0 : 0.5;
          remoteAudioRef.current.play().catch(() => {});
        }
      } else if (state === 'disconnected') {
        setMediaNotice('Weak network detected — reconnecting audio...');
      } else if (state === 'failed') {
        setMediaNotice(
          'Direct P2P connection blocked by mobile carrier NAT/firewall. Try switching Wi-Fi or reconnecting.'
        );
      }
    };

    pc.ontrack = (event) => {
      stopAllCallTones();
      if (callStatusRef.current === 'ringing') {
        setCallStatus('connected');
      }
      if (event.track.kind === 'audio') {
        configureReceiverJitterBuffer(event.receiver);
        if (!remoteAudioMedia.getTracks().some((t) => t.id === event.track.id)) {
          remoteAudioMedia.addTrack(event.track);
        }
        const attachAndPlayRemoteAudio = () => {
          if (!remoteAudioRef.current) return;
          if (remoteAudioRef.current.srcObject !== remoteAudioMedia) {
            remoteAudioRef.current.srcObject = remoteAudioMedia;
          }
          remoteAudioRef.current.muted = false;
          remoteAudioRef.current.volume = isSpeakerOnRef.current ? 1.0 : 0.5;
          remoteAudioRef.current.play().catch(() => {});
        };
        attachAndPlayRemoteAudio();
        // Re-trigger playback the millisecond first real RTP voice packet unmutes the track
        event.track.onunmute = () => {
          stopAllCallTones();
          if (audioCtxRef.current && audioCtxRef.current.state === 'running') {
            audioCtxRef.current.suspend().catch(() => {});
          }
          attachAndPlayRemoteAudio();
        };
      } else if (event.track.kind === 'video') {
        if (!remoteVideoMedia.getTracks().some((t) => t.id === event.track.id)) {
          remoteVideoMedia.addTrack(event.track);
        }
        setHasRemoteVideoStream(true);
        if (remoteVideoRef.current) {
          if (remoteVideoRef.current.srcObject !== remoteVideoMedia) {
            remoteVideoRef.current.srcObject = remoteVideoMedia;
          }
          remoteVideoRef.current.muted = true;
          remoteVideoRef.current.play().catch(() => {});
        }
      }
    };

    if (firebaseUser) {
      const senderUid = firebaseUser.uid;
      pc.onicecandidate = (event) => {
        if (event.candidate && event.candidate.candidate) {
          const candObj = {
            candidate: event.candidate.candidate,
            sdpMid: event.candidate.sdpMid || '',
            sdpMLineIndex: event.candidate.sdpMLineIndex ?? 0,
          };
          if (isCallDocReadyRef.current) {
            void writeIceCandidateToFirestore(callId, callerUid, calleeUid, senderUid, candObj);
          } else {
            outgoingIceQueueRef.current.push(candObj);
          }
        }
      };
    }

    return pc;
  };

  // Start an outgoing Audio or Video Call (100% real P2P WebRTC signaling via Firestore — NO fake auto-pickup!)
  const initiateWebRTCCall = async (target: ContactItem, mode: 'audio' | 'video') => {
    stopAllCallTones();
    if (audioCtxRef.current && audioCtxRef.current.state === 'running') {
      audioCtxRef.current.suspend().catch(() => {});
    }
    cleanupCallResources();
    setSelectedContact(target);
    setActiveCallMode(mode);
    recordCallHistoryEntry(target, mode);
    setRingingElapsedSeconds(0);
    setCallStatus('ringing');
    setCallSeconds(0);
    setActiveScreen(mode === 'video' ? 'video-call' : 'audio-call');
    startOutgoingDialTone();

    if (!firebaseUser) {
      setCallStatus('failed');
      setMediaNotice('Please sign in with Google in the Profile tab first to make live calls.');
      return;
    }

    const targetUsername = sanitizeUsername(target.username);
    if (targetUsername.length < 3) {
      setCallStatus('failed');
      setMediaNotice('Invalid contact @username.');
      return;
    }

    try {
      const calleeUid = await resolveTargetUserUid(targetUsername);

      if (!calleeUid) {
        setCallStatus('failed');
        setMediaNotice(`@${targetUsername} is not registered on LetsTalk.`);
        return;
      }

      if (calleeUid === firebaseUser.uid) {
        setCallStatus('failed');
        setMediaNotice(
          `@${targetUsername} belongs to your own Google account! Please sign in with a different Google account on the 2nd device to call.`
        );
        return;
      }

      const localStream = await acquireMediaStream(mode);

      // Resume outgoing dialing tune immediately after getUserMedia() audio focus transition on Android/iOS
      if (callStatusRef.current === 'ringing' && activeScreenRef.current !== 'incoming') {
        if (outgoingDialToneAudioRef.current) {
          outgoingDialToneAudioRef.current.volume = isSpeakerOnRef.current ? 1.0 : 0.5;
          if (outgoingDialToneAudioRef.current.paused) {
            outgoingDialToneAudioRef.current.play().catch(() => {});
          }
        } else {
          startOutgoingDialTone();
        }
      }

      const callId = `call_${Date.now()}_${firebaseUser.uid.slice(0, 6)}`;
      handledCallIdsRef.current.add(callId);
      setActiveCallId(callId);
      isCallDocReadyRef.current = false;
      outgoingIceQueueRef.current = [];
      pendingRemoteCandidatesRef.current = [];

      const pc = createWebRTCPeerConnection(
        callId,
        firebaseUser.uid,
        calleeUid,
        localStream,
        mode
      );

      const offer = await pc.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: mode === 'video',
      });
      const tunedOfferSdp = optimizeOpusSdp(offer.sdp || '', getDeviceNetworkProfile());
      try {
        await pc.setLocalDescription({ type: offer.type, sdp: tunedOfferSdp });
      } catch {
        await pc.setLocalDescription(offer);
      }

      // Bundle initial host/STUN ICE candidates directly into offerSdp (wait up to 350ms)
      // so the call connects in ~2 Firestore reads instead of 25+ separate candidate documents
      if (pc.iceGatheringState !== 'complete') {
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(() => {
            pc.removeEventListener('icegatheringstatechange', check);
            resolve();
          }, 350);
          const check = () => {
            if (pc.iceGatheringState === 'complete') {
              window.clearTimeout(timer);
              pc.removeEventListener('icegatheringstatechange', check);
              resolve();
            }
          };
          pc.addEventListener('icegatheringstatechange', check);
        });
      }

      const finalOfferSdp = pc.localDescription?.sdp || offer.sdp || '';
      // Any candidates gathered during the 350ms window are already inside finalOfferSdp
      outgoingIceQueueRef.current = [];

      const safeCallerUsername =
        sanitizeUsername(myUsername).length >= 3
          ? sanitizeUsername(myUsername)
          : sanitizeUsername(firebaseUser.email?.split('@')[0] || '') ||
            sanitizeUsername(`user_${firebaseUser.uid.slice(0, 6).toLowerCase()}`);

      await setDoc(doc(db, 'calls', callId), {
        callerUid: firebaseUser.uid,
        callerUsername: safeCallerUsername,
        callerName: (
          myName ||
          firebaseUser.displayName ||
          formatDisplayNameFromUsername(safeCallerUsername) ||
          'LetsTalk User'
        ).slice(0, 60),
        calleeUid,
        calleeUsername: targetUsername,
        callType: mode,
        status: 'ringing',
        offerSdp: finalOfferSdp.slice(0, 65536),
        answerSdp: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      // Now that /calls/{callId} exists in Firestore, flush any late trickle ICE candidates
      isCallDocReadyRef.current = true;
      const queuedOutgoing = [...outgoingIceQueueRef.current];
      outgoingIceQueueRef.current = [];
      for (const cand of queuedOutgoing) {
        void writeIceCandidateToFirestore(
          callId,
          firebaseUser.uid,
          calleeUid,
          firebaseUser.uid,
          cand
        );
      }

      // Listen for Callee's SDP Answer or call status updates
      callDocUnsubRef.current = onSnapshot(
        doc(db, 'calls', callId),
        async (snap) => {
          if (!snap.exists()) return;
          const data = snap.data();
          if (data.status === 'connected') {
            stopAllCallTones();
            if (audioCtxRef.current && audioCtxRef.current.state === 'running') {
              audioCtxRef.current.suspend().catch(() => {});
            }
            if (data.answerSdp && !isRemoteDescSetRef.current && pc.signalingState !== 'stable') {
              try {
                await pc.setRemoteDescription(
                  new RTCSessionDescription({ type: 'answer', sdp: data.answerSdp })
                );
                isRemoteDescSetRef.current = true;
                await flushPendingRemoteCandidates(pc);
              } catch {
                // Ignore duplicate remote description
              }
            }
            if (callStatusRef.current !== 'connected') {
              setCallSeconds(0);
              setCallStatus('connected');
            }
            if (remoteAudioRef.current && remoteAudioRef.current.paused) {
              remoteAudioRef.current.play().catch(() => {});
            }
          } else if (data.status === 'ended' || data.status === 'declined') {
            cleanupCallResources();
            setActiveScreen('main');
          }
        },
        (err) => {
          if (!isFirestoreQuotaError(err)) {
            console.warn('Outgoing call status listener warning:', err);
          }
          setMediaNotice('Call connection interrupted. Please try again.');
        }
      );

      // Listen for Callee's ICE candidates
      const candsQuery = query(
        collection(db, 'calls', callId, 'candidates'),
        where('callerUid', '==', firebaseUser.uid)
      );
      candidatesUnsubRef.current = onSnapshot(
        candsQuery,
        (snap) => {
          snap.docChanges().forEach((change) => {
            if (change.type === 'added') {
              const cData = change.doc.data();
              if (cData.senderUid !== firebaseUser.uid && cData.candidate) {
                const candInit: RTCIceCandidateInit = {
                  candidate: cData.candidate,
                  sdpMid: cData.sdpMid || null,
                  sdpMLineIndex: cData.sdpMLineIndex ?? 0,
                };
                if (isRemoteDescSetRef.current && pc.remoteDescription && pc.remoteDescription.type) {
                  pc.addIceCandidate(new RTCIceCandidate(candInit)).catch(() => {});
                } else {
                  pendingRemoteCandidatesRef.current.push(candInit);
                }
              }
            }
          });
        },
        () => {}
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to send call signal';
      if (!isFirestoreQuotaError(err)) {
        console.warn('initiateWebRTCCall warning:', err);
      }
      setCallStatus('failed');
      setMediaNotice(
        isFirestoreQuotaError(err)
          ? 'Daily free Firebase read quota reached for today. Quota resets automatically at daily reset, or upgrade your Firebase plan.'
          : `Call failed: ${msg}`
      );
    }
  };

  // Answer an incoming call (real Firestore WebRTC SDP Answer + ICE Candidate exchange)
  const answerIncomingCall = async () => {
    stopAllCallTones();
    if (audioCtxRef.current && audioCtxRef.current.state === 'running') {
      audioCtxRef.current.suspend().catch(() => {});
    }
    if (!incomingCallPayload || !firebaseUser) {
      setActiveScreen('main');
      return;
    }

    const payload = incomingCallPayload;
    handledCallIdsRef.current.add(payload.callId);
    setIncomingCallPayload(null);
    cleanupCallResources();
    setActiveCallId(payload.callId);
    setActiveCallMode(payload.callType === 'video' ? 'video' : 'audio');
    setCallStatus('connected');
    setCallSeconds(0);
    setActiveScreen(payload.callType === 'video' ? 'video-call' : 'audio-call');

    isCallDocReadyRef.current = false;
    isRemoteDescSetRef.current = false;
    outgoingIceQueueRef.current = [];
    pendingRemoteCandidatesRef.current = [];

    // Listen for call termination by caller immediately (even during mic permission prompt)
    callDocUnsubRef.current = onSnapshot(
      doc(db, 'calls', payload.callId),
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        if (data.status === 'ended' || data.status === 'declined') {
          cleanupCallResources();
          setActiveScreen('main');
        }
      },
      () => {}
    );

    // Subscribe to Caller's ICE candidates in parallel with mic acquisition so zero candidates wait!
    const candsQuery = query(
      collection(db, 'calls', payload.callId, 'candidates'),
      where('calleeUid', '==', firebaseUser.uid)
    );
    candidatesUnsubRef.current = onSnapshot(
      candsQuery,
      (snap) => {
        snap.docChanges().forEach((change) => {
          if (change.type === 'added') {
            const cData = change.doc.data();
            if (cData.senderUid !== firebaseUser.uid && cData.candidate) {
              const candInit: RTCIceCandidateInit = {
                candidate: cData.candidate,
                sdpMid: cData.sdpMid || null,
                sdpMLineIndex: cData.sdpMLineIndex ?? 0,
              };
              const activePc = peerConnectionRef.current;
              if (
                isRemoteDescSetRef.current &&
                activePc &&
                activePc.remoteDescription &&
                activePc.remoteDescription.type
              ) {
                activePc.addIceCandidate(new RTCIceCandidate(candInit)).catch(() => {});
              } else {
                pendingRemoteCandidatesRef.current.push(candInit);
              }
            }
          }
        });
      },
      () => {}
    );

    const localStream = await acquireMediaStream(payload.callType);

    const pc = createWebRTCPeerConnection(
      payload.callId,
      payload.callerUid,
      payload.calleeUid,
      localStream,
      payload.callType
    );

    try {
      await pc.setRemoteDescription(
        new RTCSessionDescription({ type: 'offer', sdp: payload.offerSdp })
      );
      isRemoteDescSetRef.current = true;
      await flushPendingRemoteCandidates(pc);

      const answer = await pc.createAnswer();
      const tunedAnswerSdp = optimizeOpusSdp(answer.sdp || '', getDeviceNetworkProfile());
      try {
        await pc.setLocalDescription({ type: answer.type, sdp: tunedAnswerSdp });
      } catch {
        await pc.setLocalDescription(answer);
      }

      // Bundle initial host/STUN ICE candidates directly into answerSdp (wait up to 350ms)
      if (pc.iceGatheringState !== 'complete') {
        await new Promise<void>((resolve) => {
          const timer = window.setTimeout(() => {
            pc.removeEventListener('icegatheringstatechange', check);
            resolve();
          }, 350);
          const check = () => {
            if (pc.iceGatheringState === 'complete') {
              window.clearTimeout(timer);
              pc.removeEventListener('icegatheringstatechange', check);
              resolve();
            }
          };
          pc.addEventListener('icegatheringstatechange', check);
        });
      }

      const finalAnswerSdp = pc.localDescription?.sdp || answer.sdp || '';
      outgoingIceQueueRef.current = [];
      isCallDocReadyRef.current = true;

      await updateDoc(doc(db, 'calls', payload.callId), {
        status: 'connected',
        answerSdp: finalAnswerSdp.slice(0, 65536),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to answer call';
      if (!isFirestoreQuotaError(err)) {
        console.warn('answerIncomingCall warning:', err);
      }
      setMediaNotice(`Answer failed: ${msg}`);
    }
  };

  // Decline an incoming call
  const declineIncomingCall = async () => {
    stopAllCallTones();
    if (incomingCallPayload && firebaseUser) {
      const callId = incomingCallPayload.callId;
      handledCallIdsRef.current.add(callId);
      setIncomingCallPayload(null);
      try {
        await updateDoc(doc(db, 'calls', callId), {
          status: 'declined',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore decline update error
      }
    }
    cleanupCallResources();
    setActiveScreen('main');
  };

  // End an active audio or video call
  const endActiveCall = async () => {
    stopAllCallTones();
    const callIdToClose = activeCallId;
    if (callIdToClose) {
      handledCallIdsRef.current.add(callIdToClose);
    }
    cleanupCallResources();
    setActiveScreen('main');
    if (callIdToClose && firebaseUser) {
      try {
        await updateDoc(doc(db, 'calls', callIdToClose), {
          status: 'ended',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore end update error
      }
    }
  };

  endActiveCallRef.current = endActiveCall;

  // Lock viewport scroll & support hardware Back button cleanly during full-screen Audio / Video Call:
  // Pressing mobile Back button hides the call screen and returns to the normal website while keeping the call active!
  useEffect(() => {
    if (activeScreen !== 'video-call' && activeScreen !== 'audio-call') return;

    const prevHtmlOverflow = document.documentElement.style.overflow;
    const prevBodyOverflow = document.body.style.overflow;
    const prevBodyOverscroll = document.body.style.overscrollBehavior;
    const prevBodyTouchAction = document.body.style.touchAction;

    document.documentElement.style.overflow = 'hidden';
    document.body.style.overflow = 'hidden';
    document.body.style.overscrollBehavior = 'none';
    if (activeScreen === 'video-call') {
      document.body.style.touchAction = 'none';
    }

    let pushedHistory = false;
    let exitedViaBack = false;
    try {
      window.history.pushState({ letstalkCallOverlay: activeScreen }, '');
      pushedHistory = true;
    } catch {
      // Ignore history restrictions in sandboxed iframes
    }

    const handlePopState = () => {
      exitedViaBack = true;
      setShowAudioCallMoreMenu(false);
      setActiveScreen('main');
    };
    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('popstate', handlePopState);
      document.documentElement.style.overflow = prevHtmlOverflow;
      document.body.style.overflow = prevBodyOverflow;
      document.body.style.overscrollBehavior = prevBodyOverscroll;
      document.body.style.touchAction = prevBodyTouchAction;

      if (pushedHistory && !exitedViaBack && window.history.state?.letstalkCallOverlay) {
        try {
          window.history.back();
        } catch {
          // Ignore history pop errors
        }
      }
    };
  }, [activeScreen]);

  // Smooth touch/mouse drag handlers for the Video Call self-camera PiP box (snaps strictly to the 4 corners)
  const handlePipPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('button')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors
    }
    pipDragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      boxLeft: rect.left,
      boxTop: rect.top,
      boxW: rect.width,
      boxH: rect.height,
      lastDx: 0,
      lastDy: 0,
    };
    setPipDragOffset({ x: 0, y: 0 });
  };

  const handlePipPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = pipDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;

    const rawDx = e.clientX - drag.startX;
    const rawDy = e.clientY - drag.startY;
    const minLeft = 8;
    const maxLeft = Math.max(minLeft, window.innerWidth - drag.boxW - 8);
    const minTop = 76;
    const maxTop = Math.max(minTop, window.innerHeight - drag.boxH - 120);

    const clampedLeft = Math.max(minLeft, Math.min(maxLeft, drag.boxLeft + rawDx));
    const clampedTop = Math.max(minTop, Math.min(maxTop, drag.boxTop + rawDy));
    const dx = clampedLeft - drag.boxLeft;
    const dy = clampedTop - drag.boxTop;

    drag.lastDx = dx;
    drag.lastDy = dy;
    setPipDragOffset({ x: dx, y: dy });
  };

  const handlePipPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = pipDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    pipDragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // Ignore capture release errors
    }

    const finalCenterX = drag.boxLeft + drag.lastDx + drag.boxW / 2;
    const finalCenterY = drag.boxTop + drag.lastDy + drag.boxH / 2;
    const isLeft = finalCenterX < window.innerWidth / 2;
    const isTop = finalCenterY < window.innerHeight / 2;
    const targetCorner = isTop
      ? isLeft
        ? 'top-left'
        : 'top-right'
      : isLeft
      ? 'bottom-left'
      : 'bottom-right';

    setPipDragOffset(null);
    setPipCorner(targetCorner);
  };

  // Real Hardware Microphone Mute Toggle
  const toggleMuteCall = () => {
    playTapSound();
    const nextMuted = !isMuted;
    setIsMuted(nextMuted);
    if (localStreamRef.current) {
      localStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = !nextMuted;
      });
    }
  };

  // Real Hardware Camera On/Off Toggle
  const toggleCameraCall = () => {
    playTapSound();
    const nextCameraOff = !isCameraOff;
    setIsCameraOff(nextCameraOff);
    if (localStreamRef.current) {
      localStreamRef.current.getVideoTracks().forEach((track) => {
        track.enabled = !nextCameraOff;
      });
    }
  };

  // Real Front / Back Camera Flip during Video Call
  const flipCameraCall = async () => {
    playTapSound();
    const nextFacing = cameraFacingMode === 'user' ? 'environment' : 'user';
    setCameraFacingMode(nextFacing);
    if (!navigator.mediaDevices?.getUserMedia) return;

    try {
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: nextFacing,
          width: { ideal: 640, max: 960 },
          height: { ideal: 480, max: 540 },
          frameRate: { ideal: 24, max: 24 },
        },
        audio: false,
      });
      const newVideoTrack = newStream.getVideoTracks()[0];
      if (newVideoTrack && localStreamRef.current) {
        try {
          newVideoTrack.contentHint = 'motion';
        } catch {
          // Ignore unsupported contentHint
        }
        const oldVideoTracks = localStreamRef.current.getVideoTracks();
        oldVideoTracks.forEach((t) => {
          localStreamRef.current?.removeTrack(t);
          t.stop();
        });
        localStreamRef.current.addTrack(newVideoTrack);
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = localStreamRef.current;
        }
        if (peerConnectionRef.current) {
          const videoSender = peerConnectionRef.current
            .getSenders()
            .find((s) => s.track?.kind === 'video');
          if (videoSender) {
            await videoSender.replaceTrack(newVideoTrack);
            void applyAdaptiveCallProfile(
              peerConnectionRef.current,
              adaptiveCallProfile
            );
          }
        }
      }
    } catch {
      // Keep current camera if device only has one camera
    }
  };

  const startAudioCall = (contact?: ContactItem) => {
    setExpandedContactId(null);
    setShowDetailMenu(false);
    setIsSearchSheetOpen(false);
    const cleanQuery = sanitizeUsername(searchUsernameQuery);
    let target: ContactItem;

    if (contact) {
      target = contact;
    } else if (cleanQuery) {
      const existingContact = contacts.find((c) => sanitizeUsername(c.username) === cleanQuery);
      target = existingContact || {
        id: cleanQuery,
        name: formatDisplayNameFromUsername(cleanQuery),
        username: cleanQuery,
        initial: cleanQuery.charAt(0).toUpperCase(),
        avatarColor: 'bg-[#0284C7]',
      };
    } else if (contacts.length > 0) {
      target = contacts[0];
    } else {
      target = {
        id: 'direct',
        name: 'Audio Call',
        username: myUsername,
        initial: 'A',
        avatarColor: 'bg-[#0066FF]',
      };
    }

    void initiateWebRTCCall(target, 'audio');
  };

  const startVideoCall = (contact?: ContactItem) => {
    setExpandedContactId(null);
    setShowDetailMenu(false);
    setIsSearchSheetOpen(false);
    const cleanQuery = sanitizeUsername(searchUsernameQuery);
    let target: ContactItem;

    if (contact) {
      target = contact;
    } else if (cleanQuery) {
      const existingContact = contacts.find((c) => sanitizeUsername(c.username) === cleanQuery);
      target = existingContact || {
        id: cleanQuery,
        name: formatDisplayNameFromUsername(cleanQuery),
        username: cleanQuery,
        initial: cleanQuery.charAt(0).toUpperCase(),
        avatarColor: 'bg-[#0066FF]',
      };
    } else if (contacts.length > 0) {
      target = contacts[0];
    } else {
      target = {
        id: 'direct',
        name: 'Video Call',
        username: myUsername,
        initial: 'V',
        avatarColor: 'bg-[#0055D4]',
      };
    }

    void initiateWebRTCCall(target, 'video');
  };

  const clearUnreadChatForUsername = (username: string) => {
    const clean = sanitizeUsername(username);
    if (!clean) return;
    setUnreadChatUsernames((prev) => {
      if (!prev[clean]) return prev;
      const next = { ...prev };
      delete next[clean];
      saveUnreadChats(next);
      return next;
    });
  };

  const markUnreadChatForUsername = (username: string) => {
    const clean = sanitizeUsername(username);
    if (!clean || clean === sanitizeUsername(myUsername)) return;
    const isCurrentlyOpenChat =
      activeScreenRef.current === 'main' &&
      activeTabRef.current === 'chat' &&
      sanitizeUsername(activeChatContactRef.current?.username || '') === clean;
    if (isCurrentlyOpenChat) return;
    setUnreadChatUsernames((prev) => {
      if (prev[clean]) return prev;
      const next = { ...prev, [clean]: true };
      saveUnreadChats(next);
      return next;
    });
  };

  const openChatWithContact = (contact: ContactItem) => {
    playTapSound();
    clearUnreadChatForUsername(contact.username);
    setExpandedContactId(null);
    setShowDetailMenu(false);
    setIsSearchSheetOpen(false);
    setReplyingToMessage(null);
    setActiveActionMessage(null);
    setActiveChatContact(contact);
    setSelectedContact(contact);
    setActiveScreen('main');
    setActiveTab('chat');
  };

  const currentChatPartner: ContactItem = activeChatContact ||
    contacts[0] ||
    (callHistory[0]
      ? {
          id: callHistory[0].username,
          name: callHistory[0].contactName,
          username: callHistory[0].username,
          initial: callHistory[0].initial,
          avatarColor: callHistory[0].avatarColor,
        }
      : {
          id: 'no_contact',
          name: 'No Contact Selected',
          username: 'add_contact_first',
          initial: '?',
          avatarColor: 'bg-[#0066FF]',
        });

  // Persist permanent chat threads to localStorage whenever updated
  useEffect(() => {
    saveChatThreads(chatThreads);
  }, [chatThreads]);

  // Decode relayed chat payload (supports normal messages, replies, emoji reactions, and both-side unsend)
  const decodeRelayedChatPayload = (
    rawText: string
  ):
    | { kind: 'message'; text: string; replyTo?: ChatMessageReply }
    | { kind: 'react'; targetId: string; emoji: string }
    | { kind: 'unsend'; targetId: string } => {
    if (rawText.startsWith('__LT_CTRL__:')) {
      try {
        const parsed = JSON.parse(rawText.slice('__LT_CTRL__:'.length));
        if (parsed && parsed.ctrl === 'unsend' && parsed.targetId) {
          return { kind: 'unsend', targetId: String(parsed.targetId) };
        }
        if (parsed && parsed.ctrl === 'react' && parsed.targetId) {
          return {
            kind: 'react',
            targetId: String(parsed.targetId),
            emoji: String(parsed.emoji || ''),
          };
        }
      } catch {
        // Fallback if malformed
      }
    }
    if (rawText.startsWith('__LT_REPLY__:')) {
      const nlIdx = rawText.indexOf('\n');
      if (nlIdx !== -1) {
        try {
          const headerJson = rawText.slice('__LT_REPLY__:'.length, nlIdx);
          const replyParsed = JSON.parse(headerJson);
          const bodyText = rawText.slice(nlIdx + 1);
          if (replyParsed && replyParsed.id && typeof replyParsed.text === 'string') {
            return {
              kind: 'message',
              text: bodyText,
              replyTo: {
                id: String(replyParsed.id),
                sender: replyParsed.sender === 'me' ? 'them' : 'me',
                senderName: String(replyParsed.senderName || 'Message'),
                text: String(replyParsed.text),
              },
            };
          }
        } catch {
          // Fallback to normal message
        }
      }
    }
    return { kind: 'message', text: rawText };
  };

  // Global WebRTC P2P Chat DataChannel state across the entire app (works regardless of which tab/screen the user is viewing)
  const chatP2PPeersRef = useRef<
    Map<
      string,
      {
        pc: RTCPeerConnection;
        dc: RTCDataChannel | null;
        roomId: string;
        partnerUsername: string;
        nonce: string;
        createdAtMs: number;
      }
    >
  >(new Map());
  const chatP2PPendingAcksRef = useRef<Map<string, () => void>>(new Map());
  const chatP2PHandledNoncesRef = useRef<Set<string>>(new Set());
  const knownChatRoomIdsRef = useRef<Set<string>>(new Set());

  // Compact a DataChannel-only SDP with bundled ICE candidates so it always fits well under the 4000-char Firestore rule limit (< 2KB = 1 Read Unit)
  const compactDataChannelSdp = (rawSdp: string): string => {
    const lines = rawSdp.split(/\r?\n/);
    const out: string[] = [];
    let candCount = 0;
    for (const line of lines) {
      if (!line) continue;
      if (line.startsWith('a=candidate:')) {
        if (candCount < 10) {
          out.push(line);
          candCount += 1;
        }
      } else {
        out.push(line);
      }
    }
    return `${out.join('\r\n')}\r\n`;
  };

  const waitBriefIceGathering = (pc: RTCPeerConnection, timeoutMs = 320): Promise<void> => {
    if (pc.iceGatheringState === 'complete') return Promise.resolve();
    return new Promise((resolve) => {
      const timer = window.setTimeout(() => {
        pc.removeEventListener('icegatheringstatechange', check);
        resolve();
      }, timeoutMs);
      const check = () => {
        if (pc.iceGatheringState === 'complete') {
          window.clearTimeout(timer);
          pc.removeEventListener('icegatheringstatechange', check);
          resolve();
        }
      };
      pc.addEventListener('icegatheringstatechange', check);
    });
  };

  // WhatsApp-style Relay-and-Delete helper (also used directly by P2P DataChannel with skipFirestoreDelete = true):
  // Saves incoming messages (or applies reactions / both-sides unsend) permanently to this device's localStorage,
  // then immediately deletes delivered Firestore relay envelopes so server storage stays near zero.
  const ingestAndPurgeRelayedMessages = (
    roomId: string,
    partnerUsername: string,
    relayedDocs: Array<{
      id: string;
      sender: 'me' | 'them';
      senderUid: string;
      text: string;
      time: string;
    }>,
    skipFirestoreDelete = false
  ) => {
    if (!firebaseUser || !partnerUsername || relayedDocs.length === 0) return;

    const cleanPartner = sanitizeUsername(partnerUsername);
    if (!cleanPartner) return;

    const normalMessagesToMerge: ChatMessage[] = [];
    const unsendTargetIds = new Set<string>();
    const reactUpdates: Array<{ targetId: string; emoji: string }> = [];

    relayedDocs.forEach((docItem) => {
      const decoded = decodeRelayedChatPayload(docItem.text);
      if (decoded.kind === 'unsend') {
        if (docItem.senderUid !== firebaseUser.uid) {
          unsendTargetIds.add(decoded.targetId);
        }
      } else if (decoded.kind === 'react') {
        if (docItem.senderUid !== firebaseUser.uid) {
          reactUpdates.push({ targetId: decoded.targetId, emoji: decoded.emoji });
        }
      } else {
        normalMessagesToMerge.push({
          id: docItem.id,
          sender: docItem.sender,
          text: decoded.text,
          time: formatTimeWithAmPm(docItem.time),
          ...(decoded.replyTo ? { replyTo: decoded.replyTo } : {}),
        });
      }
    });

    if (
      normalMessagesToMerge.length > 0 ||
      unsendTargetIds.size > 0 ||
      reactUpdates.length > 0
    ) {
      setChatThreads((prev) => {
        let thread = [...(prev[cleanPartner] || [])];
        let changed = false;

        if (unsendTargetIds.size > 0) {
          const filtered = thread.filter((m) => !unsendTargetIds.has(m.id));
          if (filtered.length !== thread.length) {
            thread = filtered;
            changed = true;
          }
        }

        if (reactUpdates.length > 0) {
          thread = thread.map((m) => {
            const match = reactUpdates.find((r) => r.targetId === m.id);
            if (!match) return m;
            changed = true;
            return {
              ...m,
              theirReaction: match.emoji || undefined,
            };
          });
        }

        if (normalMessagesToMerge.length > 0) {
          const existingIds = new Set(thread.map((m) => m.id));
          const newlyAdded = normalMessagesToMerge.filter(
            (m) => !existingIds.has(m.id) && !unsendTargetIds.has(m.id)
          );
          if (newlyAdded.length > 0) {
            if (newlyAdded.some((m) => m.sender === 'them')) {
              markUnreadChatForUsername(cleanPartner);
            }
            thread = [...thread, ...newlyAdded];
            changed = true;
          }
        }

        if (!changed) return prev;
        const next = {
          ...prev,
          [cleanPartner]: thread,
        };
        saveChatThreads(next);
        return next;
      });
    }

    if (unsendTargetIds.size > 0 || reactUpdates.length > 0) {
      setVanishMessages((prev) => {
        let next = prev.filter((m) => !unsendTargetIds.has(m.id));
        if (reactUpdates.length > 0) {
          next = next.map((m) => {
            const match = reactUpdates.find((r) => r.targetId === m.id);
            return match ? { ...m, theirReaction: match.emoji || undefined } : m;
          });
        }
        return next;
      });
    }

    if (skipFirestoreDelete) return;

    // Only the recipient deletes delivered relay messages from Firestore
    const incomingToPurge = relayedDocs.filter(
      (m) => m.senderUid !== firebaseUser.uid && !deliveredRelayIdsRef.current.has(m.id)
    );
    if (incomingToPurge.length > 0) {
      incomingToPurge.forEach((m) => deliveredRelayIdsRef.current.add(m.id));
      window.setTimeout(() => {
        incomingToPurge.forEach((m) => {
          deleteDoc(doc(db, 'chats', roomId, 'messages', m.id)).catch(() => {
            deliveredRelayIdsRef.current.delete(m.id);
          });
        });
      }, 250);
    }
  };

  // Bind incoming/outgoing handlers on a Chat WebRTC P2P DataChannel
  const bindChatP2PDataChannel = (
    dc: RTCDataChannel,
    roomId: string,
    partnerUsername: string
  ) => {
    const cleanPartner = sanitizeUsername(partnerUsername);
    const existingEntry = chatP2PPeersRef.current.get(cleanPartner);
    if (existingEntry) {
      existingEntry.dc = dc;
    }

    dc.onmessage = (event) => {
      try {
        const parsed = JSON.parse(String(event.data || '{}'));
        if (!parsed || typeof parsed !== 'object') return;

        if (parsed.type === 'chat_ack' && typeof parsed.id === 'string') {
          const resolveAck = chatP2PPendingAcksRef.current.get(parsed.id);
          if (resolveAck) {
            chatP2PPendingAcksRef.current.delete(parsed.id);
            resolveAck();
          }
          return;
        }

        if (parsed.type === 'chat_profile_sync' && parsed.profile && typeof parsed.profile === 'object') {
          const prof = parsed.profile as {
            u?: string;
            n?: string;
            b?: string;
            p?: string;
            uid?: string;
          };
          const targetUname = sanitizeUsername(prof.u || cleanPartner);
          if (targetUname) {
            applyAndCacheContactProfile(targetUname, {
              uid: prof.uid,
              displayName: prof.n,
              bio: prof.b,
              photoUrl: prof.p,
            });
          }
          return;
        }

        if (parsed.type === 'chat_vanish_toggle' && typeof parsed.id === 'string') {
          try {
            dc.send(JSON.stringify({ type: 'chat_ack', id: parsed.id }));
          } catch {
            // Ignore ACK send error
          }
          if (activeChatRoomMetaRef.current?.roomId === roomId) {
            const nextVanish = Boolean(parsed.vanishMode);
            setIsVanishMode((prev) => {
              if (prev && !nextVanish) {
                setVanishMessages([]);
                vanishMessageIdsRef.current = [];
              }
              return nextVanish;
            });
          }
          return;
        }

        if (parsed.type === 'chat_packet' && typeof parsed.id === 'string') {
          try {
            dc.send(JSON.stringify({ type: 'chat_ack', id: parsed.id }));
          } catch {
            // Ignore ACK send error
          }

          const packetId = String(parsed.id);
          const senderUid = String(parsed.senderUid || '');
          const rawText = String(parsed.text || '');
          const formattedTime = formatTimeWithAmPm(String(parsed.time || ''));
          const packetVanish = parsed.isVanish === true;

          if (packetVanish) {
            const decoded = decodeRelayedChatPayload(rawText);
            if (decoded.kind === 'message') {
              setVanishMessages((prev) => {
                if (prev.some((m) => m.id === packetId)) return prev;
                return [
                  ...prev,
                  {
                    id: packetId,
                    sender: 'them',
                    text: decoded.text,
                    time: formattedTime,
                    ...(decoded.replyTo ? { replyTo: decoded.replyTo } : {}),
                  },
                ];
              });
            } else {
              ingestAndPurgeRelayedMessages(
                roomId,
                cleanPartner,
                [
                  {
                    id: packetId,
                    sender: 'them',
                    senderUid,
                    text: rawText,
                    time: formattedTime,
                  },
                ],
                true
              );
            }
          } else {
            ingestAndPurgeRelayedMessages(
              roomId,
              cleanPartner,
              [
                {
                  id: packetId,
                  sender: 'them',
                  senderUid,
                  text: rawText,
                  time: formattedTime,
                },
              ],
              true
            );
            setChatRoomPreviews((prev) => ({
              ...prev,
              [cleanPartner]: {
                text: prev[cleanPartner]?.text || '',
                time: formattedTime,
              },
            }));
          }
        }
      } catch {
        // Ignore malformed P2P data channel frame
      }
    };
  };

  // Start a background WebRTC P2P DataChannel offer to a chat partner
  const ensureChatP2PConnected = async (meta: {
    roomId: string;
    user1Uid: string;
    user2Uid: string;
    user1Username: string;
    user2Username: string;
    partnerUsername: string;
  }) => {
    if (!firebaseUser) return;
    const cleanPartner = sanitizeUsername(meta.partnerUsername);
    if (!cleanPartner) return;

    const existing = chatP2PPeersRef.current.get(cleanPartner);
    if (existing) {
      if (existing.dc && existing.dc.readyState === 'open') {
        return;
      }
      if (
        existing.pc.connectionState !== 'failed' &&
        existing.pc.connectionState !== 'closed' &&
        Date.now() - existing.createdAtMs < 10000
      ) {
        return;
      }
      try {
        existing.dc?.close();
        existing.pc.close();
      } catch {
        // Ignore cleanup errors
      }
      chatP2PPeersRef.current.delete(cleanPartner);
    }

    try {
      const pc = new RTCPeerConnection(RTC_CONFIG);
      const dc = pc.createDataChannel('letstalk_chat_p2p', { ordered: true });
      const nonce = `cp2p_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

      chatP2PPeersRef.current.set(cleanPartner, {
        pc,
        dc,
        roomId: meta.roomId,
        partnerUsername: cleanPartner,
        nonce,
        createdAtMs: Date.now(),
      });

      bindChatP2PDataChannel(dc, meta.roomId, cleanPartner);

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      await waitBriefIceGathering(pc, 320);

      const compactSdp = compactDataChannelSdp(pc.localDescription?.sdp || offer.sdp || '');
      if (!compactSdp) return;

      await ensureChatRoomCreated(meta);
      const sigDocId = `p2p_offer_${firebaseUser.uid.slice(0, 12)}`;
      const signalPayload = `__LT_P2P_SIGNAL__:${JSON.stringify({
        signal: 'offer',
        nonce,
        sdp: compactSdp,
      })}`.slice(0, 4000);

      await setDoc(doc(db, 'chats', meta.roomId, 'messages', sigDocId), {
        user1Uid: meta.user1Uid,
        user2Uid: meta.user2Uid,
        senderUid: firebaseUser.uid,
        text: signalPayload,
        timeLabel: 'P2P',
        isVanish: true,
        createdAt: serverTimestamp(),
      });
    } catch {
      // If P2P offer fails (e.g. offline/quota), chat seamlessly falls back to Firestore/cache
    }
  };

  // Handle incoming P2P DataChannel offer or answer from any screen/tab on the website
  const handleIncomingChatP2PSignal = async (
    roomId: string,
    partnerUsername: string,
    docId: string,
    rawSignalText: string
  ) => {
    if (!firebaseUser) return;
    const cleanPartner = sanitizeUsername(partnerUsername);
    const cleanMyUname = sanitizeUsername(myUsername);
    if (!cleanPartner || !cleanMyUname) return;

    // Immediately purge the temporary signaling packet from Firestore so storage stays clean
    deleteDoc(doc(db, 'chats', roomId, 'messages', docId)).catch(() => {});

    try {
      const parsed = JSON.parse(rawSignalText.slice('__LT_P2P_SIGNAL__:'.length));
      if (!parsed || typeof parsed.nonce !== 'string' || typeof parsed.sdp !== 'string') return;

      const signalType = parsed.signal;
      const nonce = parsed.nonce;
      const remoteSdp = parsed.sdp;

      if (signalType === 'offer') {
        if (chatP2PHandledNoncesRef.current.has(nonce)) return;
        chatP2PHandledNoncesRef.current.add(nonce);

        const parts = roomId.split('_');
        if (parts.length !== 2) return;
        const [user1Uid, user2Uid] = parts;

        const prevPeer = chatP2PPeersRef.current.get(cleanPartner);
        if (prevPeer) {
          try {
            prevPeer.dc?.close();
            prevPeer.pc.close();
          } catch {
            // Ignore close error
          }
        }

        const pc = new RTCPeerConnection(RTC_CONFIG);
        chatP2PPeersRef.current.set(cleanPartner, {
          pc,
          dc: null,
          roomId,
          partnerUsername: cleanPartner,
          nonce,
          createdAtMs: Date.now(),
        });

        pc.ondatachannel = (ev) => {
          bindChatP2PDataChannel(ev.channel, roomId, cleanPartner);
        };

        await pc.setRemoteDescription(new RTCSessionDescription({ type: 'offer', sdp: remoteSdp }));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        await waitBriefIceGathering(pc, 320);

        const compactAnswerSdp = compactDataChannelSdp(
          pc.localDescription?.sdp || answer.sdp || ''
        );
        if (!compactAnswerSdp) return;

        const ansDocId = `p2p_ans_${firebaseUser.uid.slice(0, 12)}`;
        const answerPayload = `__LT_P2P_SIGNAL__:${JSON.stringify({
          signal: 'answer',
          nonce,
          sdp: compactAnswerSdp,
        })}`.slice(0, 4000);

        await setDoc(doc(db, 'chats', roomId, 'messages', ansDocId), {
          user1Uid,
          user2Uid,
          senderUid: firebaseUser.uid,
          text: answerPayload,
          timeLabel: 'P2P',
          isVanish: true,
          createdAt: serverTimestamp(),
        });
      } else if (signalType === 'answer') {
        const peer = chatP2PPeersRef.current.get(cleanPartner);
        if (peer && peer.nonce === nonce && peer.pc.signalingState === 'have-local-offer') {
          await peer.pc.setRemoteDescription(
            new RTCSessionDescription({ type: 'answer', sdp: remoteSdp })
          );
        }
      }
    } catch {
      // Ignore malformed P2P signaling envelope
    }
  };

  // Send a chat packet (normal message, reply, emoji reaction, unsend, or vanish message) via P2P DataChannel first (0 Firestore reads/writes when online!) with automatic Firestore fallback if partner is offline
  const sendChatPacketHybrid = async (
    meta: {
      roomId: string;
      user1Uid: string;
      user2Uid: string;
      user1Username: string;
      user2Username: string;
      partnerUsername: string;
    },
    packetId: string,
    relayText: string,
    nowTime: string,
    isVanish: boolean,
    touchRoomTimestamp: boolean
  ) => {
    if (!firebaseUser) return;
    const cleanPartner = sanitizeUsername(meta.partnerUsername);
    const peer = chatP2PPeersRef.current.get(cleanPartner);

    // 1. Try instant WebRTC P2P DataChannel delivery if open (~20ms, 0 Firestore reads/writes!)
    if (peer && peer.dc && peer.dc.readyState === 'open') {
      const ackReceived = await new Promise<boolean>((resolve) => {
        const timer = window.setTimeout(() => {
          chatP2PPendingAcksRef.current.delete(packetId);
          resolve(false);
        }, 900);
        chatP2PPendingAcksRef.current.set(packetId, () => {
          window.clearTimeout(timer);
          resolve(true);
        });
        try {
          peer.dc!.send(
            JSON.stringify({
              type: 'chat_packet',
              id: packetId,
              senderUid: firebaseUser.uid,
              text: relayText,
              time: nowTime,
              isVanish,
            })
          );
        } catch {
          window.clearTimeout(timer);
          chatP2PPendingAcksRef.current.delete(packetId);
          resolve(false);
        }
      });

      if (ackReceived) {
        return;
      }
    }

    // 2. Fallback to Firestore Relay-and-Delete if partner is offline or P2P is not yet open,
    // and trigger background P2P handshake in case partner is online on another tab/screen
    void ensureChatP2PConnected(meta);

    try {
      const roomRef = await ensureChatRoomCreated(meta);
      if (isVanish) {
        vanishMessageIdsRef.current = [...vanishMessageIdsRef.current, packetId];
      }
      await setDoc(doc(db, 'chats', meta.roomId, 'messages', packetId), {
        user1Uid: meta.user1Uid,
        user2Uid: meta.user2Uid,
        senderUid: firebaseUser.uid,
        text: relayText,
        timeLabel: nowTime,
        isVanish,
        createdAt: serverTimestamp(),
      });
      if (touchRoomTimestamp && !isVanish) {
        await updateDoc(roomRef, {
          lastMessageText: '',
          lastMessageTime: nowTime,
          updatedAt: serverTimestamp(),
        });
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, `chats/${meta.roomId}/messages/${packetId}`);
    }
  };

  // Clean up all P2P Chat DataChannels on unmount
  useEffect(() => {
    const peersMap = chatP2PPeersRef.current;
    return () => {
      peersMap.forEach((p) => {
        try {
          p.dc?.close();
          p.pc.close();
        } catch {
          // Ignore close errors
        }
      });
      peersMap.clear();
    };
  }, []);

  // Background WhatsApp-style inbox drainer + Global P2P Chat Signaling Listener for ALL rooms (contacts + unsaved strangers):
  // Runs globally across the entire website so P2P chat & incoming messages work no matter which screen/tab the user is on!
  useEffect(() => {
    if (!firebaseUser) {
      setChatRoomPreviews({});
      return;
    }

    const previews1: Record<string, { text: string; time: string }> = {};
    const previews2: Record<string, { text: string; time: string }> = {};
    const roomMsgUnsubs = new Map<string, () => void>();
    const mergePreviews = () => setChatRoomPreviews({ ...previews1, ...previews2 });

    const ensureRoomMessagesListener = (
      roomId: string,
      roleField: 'user1Uid' | 'user2Uid',
      partnerUsername: string
    ) => {
      const key = `${roomId}_${roleField}`;
      if (roomMsgUnsubs.has(key)) return;

      const msgsQuery = query(
        collection(db, 'chats', roomId, 'messages'),
        where(roleField, '==', firebaseUser.uid)
      );

      const unsub = onSnapshot(
        msgsQuery,
        (msgsSnap) => {
          const allDocs = msgsSnap.docs
            .map((d) => {
              const data = d.data();
              const ts =
                data.createdAt && typeof data.createdAt.toMillis === 'function'
                  ? data.createdAt.toMillis()
                  : Date.now();
              return {
                id: d.id,
                sender: (data.senderUid === firebaseUser.uid ? 'me' : 'them') as 'me' | 'them',
                senderUid: String(data.senderUid || ''),
                text: String(data.text || ''),
                time: formatTimeWithAmPm(String(data.timeLabel || '')),
                isVanish: data.isVanish === true,
                ts,
              };
            })
            .sort((a, b) => a.ts - b.ts);

          // 1. Intercept any incoming WebRTC P2P DataChannel handshake signals
          const p2pSignalDocs = allDocs.filter(
            (m) => m.senderUid !== firebaseUser.uid && m.text.startsWith('__LT_P2P_SIGNAL__:')
          );
          p2pSignalDocs.forEach((sigDoc) => {
            void handleIncomingChatP2PSignal(roomId, partnerUsername, sigDoc.id, sigDoc.text);
          });

          // 2. Process non-signal documents
          const chatDocs = allDocs.filter((m) => !m.text.startsWith('__LT_P2P_SIGNAL__:'));
          const normalIncoming = chatDocs.filter(
            (m) => !m.isVanish && m.senderUid !== firebaseUser.uid
          );
          if (normalIncoming.length > 0) {
            ingestAndPurgeRelayedMessages(roomId, partnerUsername, normalIncoming);
          }

          // 3. If this room is the currently open chat, sync any cloud Vanish Mode messages too
          if (activeChatRoomMetaRef.current?.roomId === roomId) {
            const tempVanishDocs = chatDocs.filter((m) => m.isVanish);
            vanishMessageIdsRef.current = tempVanishDocs.map((m) => m.id);
            if (tempVanishDocs.length > 0) {
              setVanishMessages((prev) => {
                const existingIds = new Set(prev.map((m) => m.id));
                const next = [...prev];
                tempVanishDocs.forEach(({ id, sender, text, time }) => {
                  if (existingIds.has(id)) return;
                  const decoded = decodeRelayedChatPayload(text);
                  if (decoded.kind === 'message') {
                    next.push({
                      id,
                      sender,
                      text: decoded.text,
                      time,
                      ...(decoded.replyTo ? { replyTo: decoded.replyTo } : {}),
                    });
                  }
                });
                return next;
              });
            }
          }
        },
        () => {}
      );

      roomMsgUnsubs.set(key, unsub);
    };

    const q1 = query(collection(db, 'chats'), where('user1Uid', '==', firebaseUser.uid));
    const q2 = query(collection(db, 'chats'), where('user2Uid', '==', firebaseUser.uid));

    const applyIncomingRoomProfileSync = (partner: string, rawLastText: string): string => {
      if (!rawLastText.startsWith('__LT_PROFILE__:')) return rawLastText;
      try {
        const parsed = JSON.parse(rawLastText.slice('__LT_PROFILE__:'.length)) as {
          u?: string;
          n?: string;
          b?: string;
          p?: string;
          uid?: string;
        };
        const targetUname = sanitizeUsername(parsed.u || partner);
        if (targetUname) {
          applyAndCacheContactProfile(targetUname, {
            uid: parsed.uid,
            displayName: parsed.n,
            bio: parsed.b,
            photoUrl: parsed.p,
          });
        }
      } catch {
        // Ignore malformed profile sync payload
      }
      return '';
    };

    const unsub1 = onSnapshot(
      q1,
      (snap) => {
        Object.keys(previews1).forEach((k) => delete previews1[k]);
        snap.docs.forEach((d) => {
          knownChatRoomIdsRef.current.add(d.id);
          const data = d.data();
          const partner = sanitizeUsername(String(data.user2Username || ''));
          if (partner) {
            if (data.user2Uid) {
              rememberUsernameUid(partner, String(data.user2Uid));
            }
            const cleanPreviewText = applyIncomingRoomProfileSync(
              partner,
              String(data.lastMessageText || '')
            );
            previews1[partner] = {
              text: cleanPreviewText,
              time: formatTimeWithAmPm(String(data.lastMessageTime || '')),
            };
            ensureRoomMessagesListener(d.id, 'user1Uid', partner);
          }
        });
        mergePreviews();
      },
      () => {}
    );

    const unsub2 = onSnapshot(
      q2,
      (snap) => {
        Object.keys(previews2).forEach((k) => delete previews2[k]);
        snap.docs.forEach((d) => {
          knownChatRoomIdsRef.current.add(d.id);
          const data = d.data();
          const partner = sanitizeUsername(String(data.user1Username || ''));
          if (partner) {
            if (data.user1Uid) {
              rememberUsernameUid(partner, String(data.user1Uid));
            }
            const cleanPreviewText = applyIncomingRoomProfileSync(
              partner,
              String(data.lastMessageText || '')
            );
            previews2[partner] = {
              text: cleanPreviewText,
              time: formatTimeWithAmPm(String(data.lastMessageTime || '')),
            };
            ensureRoomMessagesListener(d.id, 'user2Uid', partner);
          }
        });
        mergePreviews();
      },
      () => {}
    );

    return () => {
      unsub1();
      unsub2();
      roomMsgUnsubs.forEach((unsub) => unsub());
      roomMsgUnsubs.clear();
    };
  }, [firebaseUser]);

  const purgeVanishMessages = (disableCloudFlag: boolean) => {
    setVanishMessages([]);
    const meta = activeChatRoomMetaRef.current;
    const idsToDelete = [...vanishMessageIdsRef.current];
    vanishMessageIdsRef.current = [];

    if (meta && firebaseUser) {
      idsToDelete.forEach((msgId) => {
        deleteDoc(doc(db, 'chats', meta.roomId, 'messages', msgId)).catch(() => {});
      });
      if (disableCloudFlag) {
        const peer = chatP2PPeersRef.current.get(sanitizeUsername(meta.partnerUsername));
        if (peer?.dc?.readyState === 'open') {
          try {
            peer.dc.send(
              JSON.stringify({
                type: 'chat_vanish_toggle',
                id: `vt_${Date.now()}`,
                vanishMode: false,
              })
            );
            return;
          } catch {
            // Fallback to Firestore below
          }
        }
        updateDoc(doc(db, 'chats', meta.roomId), {
          vanishMode: false,
          updatedAt: serverTimestamp(),
        }).catch(() => {});
      }
    }
  };

  const ensureChatRoomCreated = async (meta: {
    roomId: string;
    user1Uid: string;
    user2Uid: string;
    user1Username: string;
    user2Username: string;
  }) => {
    const roomRef = doc(db, 'chats', meta.roomId);
    if (knownChatRoomIdsRef.current.has(meta.roomId)) {
      return roomRef;
    }
    const snap = await getDoc(roomRef);
    if (!snap.exists()) {
      await setDoc(roomRef, {
        user1Uid: meta.user1Uid,
        user2Uid: meta.user2Uid,
        user1Username: meta.user1Username,
        user2Username: meta.user2Username,
        vanishMode: false,
        lastMessageText: '',
        lastMessageTime: '',
        updatedAt: serverTimestamp(),
      });
    }
    knownChatRoomIdsRef.current.add(meta.roomId);
    return roomRef;
  };

  const getOrResolveChatRoomMeta = async (partnerUsername: string) => {
    const cleanPartnerUname = sanitizeUsername(partnerUsername);
    const cleanMyUname = sanitizeUsername(myUsername);
    if (!firebaseUser || cleanMyUname.length < 3 || cleanPartnerUname.length < 3) return null;

    if (
      activeChatRoomMetaRef.current &&
      activeChatRoomMetaRef.current.partnerUsername === cleanPartnerUname
    ) {
      return activeChatRoomMetaRef.current;
    }

    try {
      const partnerUid = await resolveTargetUserUid(cleanPartnerUname);
      if (!partnerUid || partnerUid === firebaseUser.uid) return null;

      const isUser1 = firebaseUser.uid < partnerUid;
      const user1Uid = isUser1 ? firebaseUser.uid : partnerUid;
      const user2Uid = isUser1 ? partnerUid : firebaseUser.uid;
      const user1Username = isUser1 ? cleanMyUname : cleanPartnerUname;
      const user2Username = isUser1 ? cleanPartnerUname : cleanMyUname;
      const roomId = `${user1Uid}_${user2Uid}`;

      const meta = {
        roomId,
        user1Uid,
        user2Uid,
        user1Username,
        user2Username,
        partnerUsername: cleanPartnerUname,
      };
      activeChatRoomMetaRef.current = meta;
      return meta;
    } catch {
      return null;
    }
  };

  const toggleVanishMode = async (nextState: boolean) => {
    playTapSound(nextState ? 620 : 880, nextState ? 980 : 660);
    setVanishPullPx(0);
    setIsVanishMode(nextState);

    if (!nextState) {
      purgeVanishMessages(true);
      return;
    }

    const meta = activeChatRoomMetaRef.current;
    if (meta && firebaseUser) {
      const peer = chatP2PPeersRef.current.get(sanitizeUsername(meta.partnerUsername));
      if (peer?.dc?.readyState === 'open') {
        try {
          peer.dc.send(
            JSON.stringify({
              type: 'chat_vanish_toggle',
              id: `vt_${Date.now()}`,
              vanishMode: true,
            })
          );
          return;
        } catch {
          // Fallback to Firestore below
        }
      }
      try {
        const roomRef = await ensureChatRoomCreated(meta);
        await updateDoc(roomRef, {
          vanishMode: true,
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Vanish mode still operates locally if cloud update fails
      }
    }
  };

  // Resolve active chat room metadata & automatically establish direct WebRTC P2P DataChannel when opening a chat
  useEffect(() => {
    if (!activeChatContact) {
      purgeVanishMessages(true);
      activeChatRoomMetaRef.current = null;
      setIsVanishMode(false);
      setVanishPullPx(0);
      setReplyingToMessage(null);
      setActiveActionMessage(null);
      return;
    }

    setIsVanishMode(false);
    setVanishMessages([]);
    setVanishPullPx(0);
    setReplyingToMessage(null);
    setActiveActionMessage(null);
    vanishMessageIdsRef.current = [];
    clearUnreadChatForUsername(activeChatContact.username);

    if (!firebaseUser) return;

    const cleanMyUname = sanitizeUsername(myUsername);
    const cleanPartnerUname = sanitizeUsername(activeChatContact.username);
    if (cleanMyUname.length < 3 || cleanPartnerUname.length < 3) return;

    let cancelled = false;
    let unsubRoom: (() => void) | null = null;

    (async () => {
      try {
        const partnerUid = await resolveTargetUserUid(cleanPartnerUname);
        if (cancelled || !partnerUid) return;
        if (partnerUid === firebaseUser.uid) return;

        const isUser1 = firebaseUser.uid < partnerUid;
        const user1Uid = isUser1 ? firebaseUser.uid : partnerUid;
        const user2Uid = isUser1 ? partnerUid : firebaseUser.uid;
        const user1Username = isUser1 ? cleanMyUname : cleanPartnerUname;
        const user2Username = isUser1 ? cleanPartnerUname : cleanMyUname;
        const roomId = `${user1Uid}_${user2Uid}`;

        const meta = {
          roomId,
          user1Uid,
          user2Uid,
          user1Username,
          user2Username,
          partnerUsername: cleanPartnerUname,
        };
        activeChatRoomMetaRef.current = meta;

        // Immediately connect WebRTC P2P DataChannel in the background if partner is online anywhere on the website
        void ensureChatP2PConnected(meta);

        const roomRef = doc(db, 'chats', roomId);
        unsubRoom = onSnapshot(
          roomRef,
          (snap) => {
            if (cancelled || !snap.exists()) return;
            const remoteVanish = snap.data()?.vanishMode === true;
            setIsVanishMode((prev) => {
              if (prev && !remoteVanish) {
                setVanishMessages([]);
                vanishMessageIdsRef.current = [];
              }
              return remoteVanish;
            });
          },
          () => {}
        );
      } catch {
        // Fallback smoothly to local saved threads
      }
    })();

    return () => {
      cancelled = true;
      if (unsubRoom) unsubRoom();
      purgeVanishMessages(true);
      activeChatRoomMetaRef.current = null;
    };
  }, [activeChatContact, firebaseUser, myUsername]);

  // Auto-scroll chat conversation to newest message
  useEffect(() => {
    if (!activeChatContact || !chatScrollRef.current) return;
    chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
  }, [activeChatContact, chatThreads, vanishMessages, isVanishMode]);

  const handleSendChatMessage = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const trimmed = chatInputText.trim().slice(0, 3600);
    if (!trimmed) return;

    playTapSound();
    const uname = sanitizeUsername(currentChatPartner.username);
    const nowTime = new Date().toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    const msgId = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

    const replyObj: ChatMessageReply | undefined = replyingToMessage
      ? {
          id: replyingToMessage.id,
          sender: replyingToMessage.sender,
          senderName:
            replyingToMessage.sender === 'me'
              ? myName || 'You'
              : currentChatPartner.name,
          text: (
            replyingToMessage.text ||
            `Shared ${replyingToMessage.attachmentType || 'attachment'}`
          ).slice(0, 140),
        }
      : undefined;

    const myMsg: ChatMessage = {
      id: msgId,
      sender: 'me',
      text: trimmed,
      time: nowTime,
      ...(replyObj ? { replyTo: replyObj } : {}),
    };

    const relayText = replyObj
      ? `__LT_REPLY__:${JSON.stringify(replyObj)}\n${trimmed}`.slice(0, 4000)
      : trimmed;

    setChatInputText('');
    setReplyingToMessage(null);
    if (chatTextareaRef.current) {
      chatTextareaRef.current.style.height = 'auto';
    }

    if (isVanishMode) {
      // Temporary Vanish Mode message: NEVER written to permanent chatThreads or localStorage
      setVanishMessages((prev) => [...prev, myMsg]);
      const meta = await getOrResolveChatRoomMeta(uname);
      if (meta && firebaseUser) {
        await sendChatPacketHybrid(meta, msgId, relayText, nowTime, true, false);
      }
      return;
    }

    // Save immediately to this device's localStorage; deliver via direct P2P DataChannel if partner is online (0 Firestore reads/writes!), or fall back to Firestore relay if partner is offline
    setChatThreads((prev) => {
      const next = {
        ...prev,
        [uname]: [...(prev[uname] || []), myMsg],
      };
      saveChatThreads(next);
      return next;
    });

    const meta = await getOrResolveChatRoomMeta(uname);
    if (meta && firebaseUser) {
      await sendChatPacketHybrid(meta, msgId, relayText, nowTime, false, true);
    }
  };

  const handleReactToChatMessage = async (msg: ChatMessage, emoji: string) => {
    const uname = sanitizeUsername(currentChatPartner.username);
    const nextEmoji = msg.myReaction === emoji ? '' : emoji;
    setActiveActionMessage(null);

    if (isVanishMode) {
      setVanishMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, myReaction: nextEmoji || undefined } : m))
      );
    } else {
      setChatThreads((prev) => {
        const next = {
          ...prev,
          [uname]: (prev[uname] || []).map((m) =>
            m.id === msg.id ? { ...m, myReaction: nextEmoji || undefined } : m
          ),
        };
        saveChatThreads(next);
        return next;
      });
    }

    const meta = await getOrResolveChatRoomMeta(uname);
    if (meta && firebaseUser) {
      const ctrlId = `ctrl_react_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const nowTime = new Date().toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      });
      const ctrlText = `__LT_CTRL__:${JSON.stringify({
        ctrl: 'react',
        targetId: msg.id,
        emoji: nextEmoji,
      })}`;
      await sendChatPacketHybrid(meta, ctrlId, ctrlText, nowTime, false, false);
    }
  };

  const handleDeleteChatMessageForMe = (msg: ChatMessage) => {
    const uname = sanitizeUsername(currentChatPartner.username);
    setActiveActionMessage(null);
    if (replyingToMessage?.id === msg.id) {
      setReplyingToMessage(null);
    }
    if (isVanishMode) {
      setVanishMessages((prev) => prev.filter((m) => m.id !== msg.id));
    } else {
      setChatThreads((prev) => {
        const next = {
          ...prev,
          [uname]: (prev[uname] || []).filter((m) => m.id !== msg.id),
        };
        saveChatThreads(next);
        return next;
      });
    }
  };

  const handleDeleteChatMessageBothSides = async (msg: ChatMessage) => {
    const uname = sanitizeUsername(currentChatPartner.username);
    handleDeleteChatMessageForMe(msg);

    const meta = await getOrResolveChatRoomMeta(uname);
    if (meta && firebaseUser) {
      const peer = chatP2PPeersRef.current.get(uname);
      if (!peer || !peer.dc || peer.dc.readyState !== 'open') {
        // Also delete the original relay document if it was queued in Firestore while partner was offline
        deleteDoc(doc(db, 'chats', meta.roomId, 'messages', msg.id)).catch(() => {});
      }

      const ctrlId = `ctrl_unsend_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const nowTime = new Date().toLocaleTimeString('en-US', {
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      });
      const ctrlText = `__LT_CTRL__:${JSON.stringify({ ctrl: 'unsend', targetId: msg.id })}`;
      await sendChatPacketHybrid(meta, ctrlId, ctrlText, nowTime, false, false);
    }
  };

  const handleClearChatThread = (username: string) => {
    const clean = sanitizeUsername(username);
    if (!clean) return;
    setChatThreads((prev) => {
      const next = { ...prev };
      delete next[clean];
      saveChatThreads(next);
      return next;
    });
    setShowDetailMenu(false);
  };

  const handleFileShareChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    playTapSound();
    const uname = sanitizeUsername(currentChatPartner.username);
    const nowTime = new Date().toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });
    const isImage = file.type.startsWith('image/');
    const isVideo = file.type.startsWith('video/');
    const objectUrl = URL.createObjectURL(file);

    const fileMsg: ChatMessage = {
      id: `${Date.now()}_file`,
      sender: 'me',
      text: isImage || isVideo ? '' : `Shared file: ${file.name}`,
      time: nowTime,
      attachmentUrl: objectUrl,
      attachmentName: file.name,
      attachmentType: isImage ? 'image' : isVideo ? 'video' : 'file',
    };

    if (isVanishMode) {
      setVanishMessages((prev) => [...prev, fileMsg]);
    } else {
      setChatThreads((prev) => ({
        ...prev,
        [uname]: [...(prev[uname] || []), fileMsg],
      }));
    }
    e.target.value = '';
  };

  const handleAddContactFromSearch = async (userToAdd: DirectoryUser) => {
    playTapSound(852, 1477);
    const cleanUser = sanitizeUsername(userToAdd.username);
    if (cleanUser.length < 3) return;

    const finalName = (customDisplayNameInput.trim() || userToAdd.name).slice(0, 60);
    const chosenColor =
      userToAdd.avatarColor || AVATAR_COLORS[contacts.length % AVATAR_COLORS.length];

    const newItem: ContactItem = {
      id: cleanUser,
      name: finalName,
      username: cleanUser,
      initial: finalName.charAt(0).toUpperCase() || cleanUser.charAt(0).toUpperCase(),
      avatarColor: chosenColor,
    };

    // Optimistically reflect newly added contact immediately across Contacts, Chat, and Talkie and persist in localStorage
    setContacts((prev) => {
      const next = [
        newItem,
        ...prev.filter((c) => sanitizeUsername(c.username) !== cleanUser),
      ];
      saveCachedContacts(next, firebaseUser?.uid);
      return next;
    });
    setContactsSearchQuery('');
    setChatSearchQuery('');
    setTalkieSearchQuery('');

    if (firebaseUser) {
      const contactPath = `users/${firebaseUser.uid}/contacts/${cleanUser}`;
      try {
        await setDoc(doc(db, 'users', firebaseUser.uid, 'contacts', cleanUser), {
          ownerId: firebaseUser.uid,
          name: finalName,
          username: cleanUser,
          avatarColor: chosenColor,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, contactPath);
      }
    }

    setSelectedContact(newItem);
    setRecentlyAddedUsername(cleanUser);
    setCustomDisplayNameInput('');
    pushAppNotification(
      'New Contact Added',
      `${finalName} (@${cleanUser}) was added to your contacts.`,
      'app'
    );
  };

  const handleDeleteContact = async (id: string, contactUsername?: string) => {
    setExpandedContactId((prev) => (prev === id ? null : prev));
    setShowDetailMenu(false);
    setContacts((prev) => {
      const next = prev.filter((c) => c.id !== id);
      saveCachedContacts(next, firebaseUser?.uid);
      return next;
    });
    if (firebaseUser) {
      const contactPath = `users/${firebaseUser.uid}/contacts/${id}`;
      try {
        await deleteDoc(doc(db, 'users', firebaseUser.uid, 'contacts', id));
      } catch (err) {
        handleFirestoreError(err, OperationType.DELETE, contactPath);
      }
    }
    const cleanRemoved = sanitizeUsername(contactUsername || id);
    if (cleanRemoved) {
      setPinnedUsernames((prev) => {
        const next = prev.filter((u) => u !== cleanRemoved);
        savePinnedContacts(next);
        return next;
      });
    }
    if (activeScreen === 'contact-detail') {
      setDetailContactUsername(null);
      setIsEditingContactName(false);
      setActiveScreen('main');
      setActiveTab(contactDetailReturnTab);
    }
  };

  const togglePinContact = (username: string) => {
    playTapSound();
    const clean = sanitizeUsername(username);
    if (!clean) return;
    setPinnedUsernames((prev) => {
      const exists = prev.includes(clean);
      const next = exists ? prev.filter((u) => u !== clean) : [clean, ...prev];
      savePinnedContacts(next);
      return next;
    });
  };

  const toggleBlockContact = (username: string) => {
    playTapSound();
    const clean = sanitizeUsername(username);
    if (!clean) return;
    setBlockedUsernames((prev) => {
      const exists = prev.includes(clean);
      const next = exists ? prev.filter((u) => u !== clean) : [clean, ...prev];
      saveBlockedContacts(next);
      return next;
    });
    setShowDetailMenu(false);
  };

  const openContactDetail = (
    contact: ContactItem,
    returnTab: 'home' | 'contacts' | 'chat' = 'contacts'
  ) => {
    playTapSound();
    const clean = sanitizeUsername(contact.username);
    setDetailContactUsername(clean);
    setContactDetailReturnTab(returnTab);
    setSelectedContact(contact);
    setIsEditingContactName(false);
    setContactNameDraft(contact.name);
    setShowDetailMenu(false);
    setCopiedDetailUsername(false);
    setActiveScreen('contact-detail');
  };

  const handleSaveCustomContactName = async (contact: ContactItem) => {
    const trimmed = contactNameDraft.trim().slice(0, 60);
    if (!trimmed || isSavingContactName) return;
    playTapSound(852, 1477);
    setIsSavingContactName(true);

    const newInitial =
      trimmed.charAt(0).toUpperCase() || sanitizeUsername(contact.username).charAt(0).toUpperCase() || 'U';
    const cleanUname = sanitizeUsername(contact.username);
    const savedContact = contacts.find(
      (c) => c.id === contact.id || sanitizeUsername(c.username) === cleanUname
    );

    try {
      if (firebaseUser && savedContact) {
        const contactPath = `users/${firebaseUser.uid}/contacts/${savedContact.id}`;
        try {
          await updateDoc(doc(db, 'users', firebaseUser.uid, 'contacts', savedContact.id), {
            name: trimmed,
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, contactPath);
          setIsSavingContactName(false);
          return;
        }
      }

      if (savedContact) {
        setContacts((prev) => {
          const next = prev.map((c) =>
            c.id === savedContact.id ? { ...c, name: trimmed, initial: newInitial } : c
          );
          saveCachedContacts(next, firebaseUser?.uid);
          return next;
        });
      }
      setSelectedContact((prev) =>
        sanitizeUsername(prev.username) === cleanUname
          ? { ...prev, name: trimmed, initial: newInitial }
          : prev
      );
      setCallHistory((prev) => {
        const updated = prev.map((item) =>
          sanitizeUsername(item.username) === cleanUname
            ? { ...item, contactName: trimmed, initial: newInitial }
            : item
        );
        saveCallHistory(updated);
        return updated;
      });
      setIsEditingContactName(false);
    } finally {
      setIsSavingContactName(false);
    }
  };

  const handleClearContactHistory = (username: string) => {
    playTapSound();
    const clean = sanitizeUsername(username);
    setCallHistory((prev) => {
      const next = prev.filter((item) => sanitizeUsername(item.username) !== clean);
      saveCallHistory(next);
      return next;
    });
    setShowDetailMenu(false);
  };

  const copyTextToClipboard = async (text: string) => {
    if (!text) return;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        return;
      }
    } catch {
      // Fall through to legacy textarea copy fallback for mobile browsers / webviews
    }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      ta.style.left = '-9999px';
      document.body.appendChild(ta);
      ta.focus();
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    } catch {
      // Ignore if clipboard access is strictly blocked
    }
  };

  const handleCopyDetailUsername = async (username: string) => {
    playTapSound();
    await copyTextToClipboard(formatUsername(username));
    setCopiedDetailUsername(true);
    setTimeout(() => setCopiedDetailUsername(false), 1600);
    setShowDetailMenu(false);
  };

  const handleCopyMyUsername = async () => {
    if (!myUsername) return;
    playTapSound();
    await copyTextToClipboard(formatUsername(myUsername));
    setCopiedMyUsername(true);
    setTimeout(() => setCopiedMyUsername(false), 1600);
  };

  const sortedContacts = [...contacts].sort((a, b) => {
    const aPinnedIdx = pinnedUsernames.indexOf(sanitizeUsername(a.username));
    const bPinnedIdx = pinnedUsernames.indexOf(sanitizeUsername(b.username));
    const aPinned = aPinnedIdx !== -1;
    const bPinned = bPinnedIdx !== -1;
    if (aPinned && !bPinned) return -1;
    if (!aPinned && bPinned) return 1;
    if (aPinned && bPinned) return aPinnedIdx - bPinnedIdx;
    return 0;
  });

  // Listen to active Walkie-Talkie rooms so Talkie tab green dot lights up ONLY when someone is actively pressing the mic to talk to us
  useEffect(() => {
    if (!firebaseUser) {
      setActiveWalkiePeers({});
      return;
    }

    const talkingPeersAsUser1: Record<string, number> = {};
    const talkingPeersAsUser2: Record<string, number> = {};
    const TALKIE_HOLD_MAX_AGE_MS = 45000;

    const syncCombinedPeers = () => {
      const now = Date.now();
      const nextActive: Record<string, boolean> = {};
      Object.entries(talkingPeersAsUser1).forEach(([uname, updatedMs]) => {
        if (now - updatedMs < TALKIE_HOLD_MAX_AGE_MS) {
          nextActive[uname] = true;
        }
      });
      Object.entries(talkingPeersAsUser2).forEach(([uname, updatedMs]) => {
        if (now - updatedMs < TALKIE_HOLD_MAX_AGE_MS) {
          nextActive[uname] = true;
        }
      });
      setActiveWalkiePeers(nextActive);
    };

    const q1 = query(collection(db, 'walkie'), where('user1Uid', '==', firebaseUser.uid));
    const q2 = query(collection(db, 'walkie'), where('user2Uid', '==', firebaseUser.uid));

    const unsub1 = onSnapshot(
      q1,
      (snap) => {
        Object.keys(talkingPeersAsUser1).forEach((k) => delete talkingPeersAsUser1[k]);
        snap.docs.forEach((d) => {
          const data = d.data();
          const partnerUname = sanitizeUsername(String(data.user2Username || ''));
          const updatedMs =
            data.updatedAt && typeof data.updatedAt.toMillis === 'function'
              ? data.updatedAt.toMillis()
              : 0;
          if (
            partnerUname &&
            data.user2Active === true &&
            data.user2Talking === true &&
            updatedMs > 0
          ) {
            talkingPeersAsUser1[partnerUname] = updatedMs;
          }
        });
        syncCombinedPeers();
      },
      () => {
        // Ignore transient presence errors
      }
    );

    const unsub2 = onSnapshot(
      q2,
      (snap) => {
        Object.keys(talkingPeersAsUser2).forEach((k) => delete talkingPeersAsUser2[k]);
        snap.docs.forEach((d) => {
          const data = d.data();
          const partnerUname = sanitizeUsername(String(data.user1Username || ''));
          const updatedMs =
            data.updatedAt && typeof data.updatedAt.toMillis === 'function'
              ? data.updatedAt.toMillis()
              : 0;
          if (
            partnerUname &&
            data.user1Active === true &&
            data.user1Talking === true &&
            updatedMs > 0
          ) {
            talkingPeersAsUser2[partnerUname] = updatedMs;
          }
        });
        syncCombinedPeers();
      },
      () => {
        // Ignore transient presence errors
      }
    );

    const expiryTimer = window.setInterval(syncCombinedPeers, 4000);

    return () => {
      window.clearInterval(expiryTimer);
      unsub1();
      unsub2();
    };
  }, [firebaseUser]);

  // Keep Walkie-Talkie speaker state synchronized with hidden audio element
  useEffect(() => {
    walkieSpeakerOnRef.current = isWalkieSpeakerOn;
    if (walkieAudioRef.current) {
      walkieAudioRef.current.muted = !isWalkieSpeakerOn;
      walkieAudioRef.current.volume = 1.0;
    }
  }, [isWalkieSpeakerOn]);

  // Cleanly tear down active Walkie-Talkie room, release microphone, and mark inactive in Firestore
  const leaveWalkieRoom = () => {
    walkieSelfHoldingRef.current = false;
    setIsSelfHoldingPtt(false);
    setIsPartnerHoldingPtt(false);

    const meta = walkieRoomMetaRef.current;
    walkieRoomMetaRef.current = null;

    if (meta && firebaseUser) {
      const inactivePayload = meta.isUser1
        ? { user1Active: false, user1Talking: false, updatedAt: serverTimestamp() }
        : { user2Active: false, user2Talking: false, updatedAt: serverTimestamp() };
      updateDoc(doc(db, 'walkie', meta.roomId), inactivePayload).catch(() => {});
    }

    if (walkieRoomUnsubRef.current) {
      walkieRoomUnsubRef.current();
      walkieRoomUnsubRef.current = null;
    }
    if (walkieCandidatesUnsubRef.current) {
      walkieCandidatesUnsubRef.current();
      walkieCandidatesUnsubRef.current = null;
    }
    if (walkieDataChannelRef.current) {
      try {
        walkieDataChannelRef.current.close();
      } catch {
        // Ignore close error
      }
      walkieDataChannelRef.current = null;
    }
    if (walkiePcRef.current) {
      try {
        walkiePcRef.current.onicecandidate = null;
        walkiePcRef.current.ontrack = null;
        walkiePcRef.current.close();
      } catch {
        // Ignore close error
      }
      walkiePcRef.current = null;
    }
    if (walkieAdaptiveCleanupRef.current) {
      walkieAdaptiveCleanupRef.current();
      walkieAdaptiveCleanupRef.current = null;
    }
    if (walkieLocalStreamRef.current) {
      walkieLocalStreamRef.current.getTracks().forEach((t) => t.stop());
      walkieLocalStreamRef.current = null;
    }
    walkieRemoteStreamRef.current = null;
    walkiePendingRemoteIceRef.current = [];
    walkieActiveOfferNonceRef.current = '';
    walkieLastAnsweredNonceRef.current = '';
    walkieLastSeenUser2SessionRef.current = '';

    if (walkieAudioRef.current) {
      walkieAudioRef.current.srcObject = null;
    }
    setWalkieStatus('idle');
    setWalkieError(null);
  };

  leaveWalkieRoomRef.current = leaveWalkieRoom;

  // Ensure Walkie-Talkie hardware mic is released on unmount or screen leave
  useEffect(() => {
    return () => {
      leaveWalkieRoomRef.current();
    };
  }, []);

  const setupWalkiePeerConnection = (
    nonce: string,
    meta: {
      roomId: string;
      isUser1: boolean;
      user1Uid: string;
      user2Uid: string;
      user1Username: string;
      user2Username: string;
      sessionId: string;
    }
  ): RTCPeerConnection => {
    if (walkieCandidatesUnsubRef.current) {
      walkieCandidatesUnsubRef.current();
      walkieCandidatesUnsubRef.current = null;
    }
    if (walkieDataChannelRef.current) {
      try {
        walkieDataChannelRef.current.close();
      } catch {
        // Ignore close error
      }
      walkieDataChannelRef.current = null;
    }
    if (walkieAdaptiveCleanupRef.current) {
      walkieAdaptiveCleanupRef.current();
      walkieAdaptiveCleanupRef.current = null;
    }
    if (walkiePcRef.current) {
      try {
        walkiePcRef.current.onicecandidate = null;
        walkiePcRef.current.ontrack = null;
        walkiePcRef.current.close();
      } catch {
        // Ignore close error
      }
      walkiePcRef.current = null;
    }

    walkiePendingRemoteIceRef.current = [];
    const pc = new RTCPeerConnection(RTC_CONFIG);
    walkiePcRef.current = pc;

    if (walkieLocalStreamRef.current) {
      walkieLocalStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = walkieSelfHoldingRef.current;
        pc.addTrack(track, walkieLocalStreamRef.current!);
      });
    }
    walkieAdaptiveCleanupRef.current = attachAdaptiveNetworkMonitor(pc);

    const bindDataChannel = (dc: RTCDataChannel) => {
      walkieDataChannelRef.current = dc;
      dc.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data || '{}'));
          if (parsed && parsed.type === 'ptt' && typeof parsed.talking === 'boolean') {
            setIsPartnerHoldingPtt(parsed.talking);
          }
        } catch {
          // Ignore malformed data channel messages
        }
      };
    };

    if (meta.isUser1) {
      const dc = pc.createDataChannel('ptt', { ordered: true });
      bindDataChannel(dc);
    } else {
      pc.ondatachannel = (event) => {
        bindDataChannel(event.channel);
      };
    }

    const remoteMedia = new MediaStream();
    walkieRemoteStreamRef.current = remoteMedia;

    pc.ontrack = (event) => {
      configureReceiverJitterBuffer(event.receiver);

      const incomingStream = event.streams && event.streams[0];
      if (incomingStream) {
        incomingStream.getAudioTracks().forEach((track) => {
          if (!remoteMedia.getTracks().some((t) => t.id === track.id)) {
            remoteMedia.addTrack(track);
          }
        });
      } else if (event.track.kind === 'audio') {
        if (!remoteMedia.getTracks().some((t) => t.id === event.track.id)) {
          remoteMedia.addTrack(event.track);
        }
      }

      if (walkieAudioRef.current) {
        if (walkieAudioRef.current.srcObject !== remoteMedia) {
          walkieAudioRef.current.srcObject = remoteMedia;
        }
        walkieAudioRef.current.volume = 1.0;
        walkieAudioRef.current.muted = !walkieSpeakerOnRef.current;
        walkieAudioRef.current.play().catch(() => {});
      }
    };

    pc.onconnectionstatechange = () => {
      if (walkiePcRef.current !== pc) return;
      if (pc.connectionState === 'connected') {
        setWalkieStatus('connected');
      } else if (pc.connectionState === 'failed') {
        setWalkieStatus('connecting');
      }
    };

    pc.oniceconnectionstatechange = () => {
      if (walkiePcRef.current !== pc) return;
      if (pc.iceConnectionState === 'connected' || pc.iceConnectionState === 'completed') {
        setWalkieStatus('connected');
      }
    };

    pc.onicecandidate = (event) => {
      if (!event.candidate || !firebaseUser) return;
      if (walkieRoomMetaRef.current?.roomId !== meta.roomId) return;
      const candStr = event.candidate.candidate || '';
      if (!candStr) return;
      const candId = `wkc_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
      setDoc(doc(db, 'walkie', meta.roomId, 'candidates', candId), {
        user1Uid: meta.user1Uid,
        user2Uid: meta.user2Uid,
        senderUid: firebaseUser.uid,
        sessionNonce: nonce,
        candidate: candStr.slice(0, 2000),
        sdpMid: String(event.candidate.sdpMid ?? '').slice(0, 64),
        sdpMLineIndex:
          typeof event.candidate.sdpMLineIndex === 'number' ? event.candidate.sdpMLineIndex : 0,
        createdAt: serverTimestamp(),
      }).catch(() => {});
    };

    if (firebaseUser) {
      const roleField = meta.isUser1 ? 'user1Uid' : 'user2Uid';
      const candQuery = query(
        collection(db, 'walkie', meta.roomId, 'candidates'),
        where(roleField, '==', firebaseUser.uid),
        where('sessionNonce', '==', nonce)
      );
      const seenCandIds = new Set<string>();
      walkieCandidatesUnsubRef.current = onSnapshot(
        candQuery,
        (snapshot) => {
          snapshot.docChanges().forEach((change) => {
            if (change.type !== 'added') return;
            if (seenCandIds.has(change.doc.id)) return;
            seenCandIds.add(change.doc.id);
            const d = change.doc.data();
            if (d.senderUid === firebaseUser.uid) return;
            const iceInit: RTCIceCandidateInit = {
              candidate: String(d.candidate || ''),
              sdpMid: d.sdpMid ? String(d.sdpMid) : undefined,
              sdpMLineIndex: typeof d.sdpMLineIndex === 'number' ? d.sdpMLineIndex : 0,
            };
            if (pc.remoteDescription && pc.remoteDescription.type) {
              pc.addIceCandidate(new RTCIceCandidate(iceInit)).catch(() => {});
            } else {
              walkiePendingRemoteIceRef.current.push(iceInit);
            }
          });
        },
        () => {
          // Ignore transient candidate listener errors
        }
      );
    }

    return pc;
  };

  const openWalkieTalkie = async (contact: ContactItem) => {
    playTapSound();
    ensureAudioContext();
    leaveWalkieRoom();

    setWalkiePartner(contact);
    setSelectedContact(contact);
    setIsWalkieSpeakerOn(true);
    walkieSpeakerOnRef.current = true;
    setWalkieError(null);
    setWalkieStatus('connecting');
    setActiveScreen('walkie-talkie');

    if (!firebaseUser) {
      setWalkieStatus('error');
      setWalkieError('Please sign in with Google in Profile to use live Walkie-Talkie.');
      return;
    }

    const cleanMyUsername = sanitizeUsername(myUsername);
    const cleanPartnerUsername = sanitizeUsername(contact.username);
    if (cleanMyUsername.length < 3 || cleanPartnerUsername.length < 3) {
      setWalkieStatus('error');
      setWalkieError('Valid @usernames are required for Walkie-Talkie.');
      return;
    }

    try {
      const partnerUid = await resolveTargetUserUid(cleanPartnerUsername);
      if (!partnerUid) {
        setWalkieStatus('error');
        setWalkieError(`@${cleanPartnerUsername} is not registered on LetsTalk yet.`);
        return;
      }
      if (partnerUid === firebaseUser.uid) {
        setWalkieStatus('error');
        setWalkieError('Select another user to open a live Walkie-Talkie channel.');
        return;
      }

      // Acquire hardware mic immediately but keep track muted until user holds the PTT button
      let micStream: MediaStream;
      try {
        micStream = await navigator.mediaDevices.getUserMedia({
          audio: buildVoiceIsolationAudioConstraints(true),
          video: false,
        });
      } catch {
        setWalkieStatus('error');
        setWalkieError('Microphone permission is required for Push-to-Talk voice.');
        return;
      }

      micStream.getAudioTracks().forEach((track) => {
        track.enabled = false;
      });
      walkieLocalStreamRef.current = micStream;

      const isUser1 = firebaseUser.uid < partnerUid;
      const user1Uid = isUser1 ? firebaseUser.uid : partnerUid;
      const user2Uid = isUser1 ? partnerUid : firebaseUser.uid;
      const user1Username = isUser1 ? cleanMyUsername : cleanPartnerUsername;
      const user2Username = isUser1 ? cleanPartnerUsername : cleanMyUsername;
      const roomId = `${user1Uid}_${user2Uid}`;
      const mySessionId = `ws_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      const meta = {
        roomId,
        isUser1,
        user1Uid,
        user2Uid,
        user1Username,
        user2Username,
        sessionId: mySessionId,
      };
      walkieRoomMetaRef.current = meta;

      const roomRef = doc(db, 'walkie', roomId);
      const existingSnap = await getDoc(roomRef);

      if (walkieRoomMetaRef.current?.roomId !== roomId) {
        micStream.getTracks().forEach((t) => t.stop());
        return;
      }

      const publishUser1Offer = async (docExists: boolean) => {
        const nonce = `wko_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
        walkieActiveOfferNonceRef.current = nonce;
        const pc = setupWalkiePeerConnection(nonce, meta);
        const offer = await pc.createOffer({ offerToReceiveAudio: true, offerToReceiveVideo: false });
        const tunedOfferSdp = optimizeOpusSdp(offer.sdp || '', getDeviceNetworkProfile());
        await pc.setLocalDescription({ type: 'offer', sdp: tunedOfferSdp });

        if (!docExists) {
          await setDoc(roomRef, {
            user1Uid,
            user2Uid,
            user1Username,
            user2Username,
            user1Active: true,
            user2Active: false,
            user1Talking: walkieSelfHoldingRef.current,
            user2Talking: false,
            offerNonce: nonce,
            answerNonce: '',
            user2SessionId: '',
            offerSdp: tunedOfferSdp,
            answerSdp: '',
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(roomRef, {
            user1Active: true,
            user1Talking: walkieSelfHoldingRef.current,
            offerNonce: nonce,
            answerNonce: '',
            offerSdp: tunedOfferSdp,
            answerSdp: '',
            updatedAt: serverTimestamp(),
          });
        }
      };

      if (isUser1) {
        if (existingSnap.exists()) {
          walkieLastSeenUser2SessionRef.current = String(existingSnap.data()?.user2SessionId || '');
        }
        await publishUser1Offer(existingSnap.exists());
      } else {
        if (!existingSnap.exists()) {
          await setDoc(roomRef, {
            user1Uid,
            user2Uid,
            user1Username,
            user2Username,
            user1Active: false,
            user2Active: true,
            user1Talking: false,
            user2Talking: walkieSelfHoldingRef.current,
            offerNonce: '',
            answerNonce: '',
            user2SessionId: mySessionId,
            offerSdp: '',
            answerSdp: '',
            updatedAt: serverTimestamp(),
          });
        } else {
          await updateDoc(roomRef, {
            user2Active: true,
            user2Talking: walkieSelfHoldingRef.current,
            user2SessionId: mySessionId,
            updatedAt: serverTimestamp(),
          });
        }
      }

      walkieRoomUnsubRef.current = onSnapshot(
        roomRef,
        async (snap) => {
          if (!snap.exists()) return;
          if (walkieRoomMetaRef.current?.roomId !== roomId) return;
          const data = snap.data();

          const partnerActive = isUser1 ? data.user2Active === true : data.user1Active === true;
          const partnerTalking = isUser1 ? data.user2Talking === true : data.user1Talking === true;
          setIsPartnerHoldingPtt(partnerTalking);

          if (!partnerActive) {
            setWalkieStatus('waiting');
            return;
          }

          if (isUser1) {
            const incomingU2Session = String(data.user2SessionId || '');
            const pc = walkiePcRef.current;
            const currentNonce = walkieActiveOfferNonceRef.current;

            // If User 2 rejoined with a new session after an earlier completed handshake, issue fresh offer
            if (
              incomingU2Session &&
              incomingU2Session !== walkieLastSeenUser2SessionRef.current
            ) {
              walkieLastSeenUser2SessionRef.current = incomingU2Session;
              if (!pc || pc.signalingState === 'stable' || data.answerNonce === currentNonce) {
                setWalkieStatus('connecting');
                publishUser1Offer(true).catch(() => {});
                return;
              }
            }

            // Apply User 2's SDP answer when it matches our active offer nonce
            if (
              data.answerSdp &&
              data.answerNonce === currentNonce &&
              pc &&
              pc.signalingState === 'have-local-offer'
            ) {
              try {
                await pc.setRemoteDescription(
                  new RTCSessionDescription({ type: 'answer', sdp: String(data.answerSdp) })
                );
                const queued = [...walkiePendingRemoteIceRef.current];
                walkiePendingRemoteIceRef.current = [];
                for (const ice of queued) {
                  await pc.addIceCandidate(new RTCIceCandidate(ice)).catch(() => {});
                }
              } catch {
                // Ignore duplicate answer races
              }
            }
          } else {
            // User 2 answers any new offerNonce published by User 1
            const incomingOfferNonce = String(data.offerNonce || '');
            const incomingOfferSdp = String(data.offerSdp || '');
            if (
              incomingOfferSdp &&
              incomingOfferNonce &&
              incomingOfferNonce !== walkieLastAnsweredNonceRef.current
            ) {
              walkieLastAnsweredNonceRef.current = incomingOfferNonce;
              walkieActiveOfferNonceRef.current = incomingOfferNonce;
              setWalkieStatus('connecting');
              try {
                const pc = setupWalkiePeerConnection(incomingOfferNonce, meta);
                await pc.setRemoteDescription(
                  new RTCSessionDescription({ type: 'offer', sdp: incomingOfferSdp })
                );
                const queued = [...walkiePendingRemoteIceRef.current];
                walkiePendingRemoteIceRef.current = [];
                for (const ice of queued) {
                  await pc.addIceCandidate(new RTCIceCandidate(ice)).catch(() => {});
                }
                const answer = await pc.createAnswer();
                const tunedAnswerSdp = optimizeOpusSdp(answer.sdp || '', getDeviceNetworkProfile());
                await pc.setLocalDescription({ type: 'answer', sdp: tunedAnswerSdp });
                await updateDoc(roomRef, {
                  answerSdp: tunedAnswerSdp,
                  answerNonce: incomingOfferNonce,
                  user2Active: true,
                  user2SessionId: mySessionId,
                  updatedAt: serverTimestamp(),
                });
              } catch {
                walkieLastAnsweredNonceRef.current = '';
              }
            }
          }
        },
        (err) => {
          handleFirestoreError(err, OperationType.GET, `walkie/${roomId}`);
        }
      );
    } catch (err) {
      setWalkieStatus('error');
      setWalkieError('Could not connect Walkie-Talkie channel. Please try again.');
      handleFirestoreError(err, OperationType.WRITE, 'walkie');
    }
  };

  const setWalkiePushToTalkActive = (holding: boolean) => {
    if (walkieSelfHoldingRef.current === holding) return;
    walkieSelfHoldingRef.current = holding;
    setIsSelfHoldingPtt(holding);

    // Ensure mobile audio playback is unlocked on press gesture
    if (holding) {
      ensureAudioContext();
      if (walkieAudioRef.current && walkieAudioRef.current.srcObject) {
        walkieAudioRef.current.muted = !walkieSpeakerOnRef.current;
        walkieAudioRef.current.play().catch(() => {});
      }
      playWalkieBeep('start');
    } else {
      playWalkieBeep('stop');
    }

    // Enable or mute outgoing WebRTC microphone track immediately
    if (walkieLocalStreamRef.current) {
      walkieLocalStreamRef.current.getAudioTracks().forEach((track) => {
        track.enabled = holding;
      });
    }

    // Instant sub-20ms visual notification over P2P DataChannel
    if (walkieDataChannelRef.current && walkieDataChannelRef.current.readyState === 'open') {
      try {
        walkieDataChannelRef.current.send(JSON.stringify({ type: 'ptt', talking: holding }));
      } catch {
        // Ignore data channel send error
      }
    }

    // Also mirror talking state in Firestore so partner sees live status even before DC opens
    const meta = walkieRoomMetaRef.current;
    if (meta && firebaseUser) {
      const talkPayload = meta.isUser1
        ? { user1Talking: holding, updatedAt: serverTimestamp() }
        : { user2Talking: holding, updatedAt: serverTimestamp() };
      updateDoc(doc(db, 'walkie', meta.roomId), talkPayload).catch(() => {});
    }
  };

  // Release Push-to-Talk on blur/hide and auto-leave Walkie room if navigating to any other screen
  useEffect(() => {
    if (activeScreen !== 'walkie-talkie') {
      if (walkieRoomMetaRef.current || walkieLocalStreamRef.current) {
        leaveWalkieRoomRef.current();
      }
      return;
    }
    const handleRelease = () => {
      if (walkieSelfHoldingRef.current) {
        setWalkiePushToTalkActive(false);
      }
    };
    const handleVis = () => {
      if (document.visibilityState === 'hidden') {
        handleRelease();
      }
    };
    window.addEventListener('blur', handleRelease);
    window.addEventListener('pagehide', handleRelease);
    document.addEventListener('visibilitychange', handleVis);
    return () => {
      window.removeEventListener('blur', handleRelease);
      window.removeEventListener('pagehide', handleRelease);
      document.removeEventListener('visibilitychange', handleVis);
    };
  }, [activeScreen]);

  // Keep Firestore updatedAt fresh while user continuously holds the Push-to-Talk mic button
  useEffect(() => {
    if (!isSelfHoldingPtt || !firebaseUser) return;
    const holdRefreshId = window.setInterval(() => {
      const meta = walkieRoomMetaRef.current;
      if (!meta || !walkieSelfHoldingRef.current) return;
      const payload = meta.isUser1
        ? { user1Talking: true, updatedAt: serverTimestamp() }
        : { user2Talking: true, updatedAt: serverTimestamp() };
      updateDoc(doc(db, 'walkie', meta.roomId), payload).catch(() => {});
    }, 15000);
    return () => window.clearInterval(holdRefreshId);
  }, [isSelfHoldingPtt, firebaseUser]);

  const liveWalkiePeerCount = Object.values(activeWalkiePeers).filter(Boolean).length;

  // Build unified Chat list: includes all saved Contacts PLUS any random/unsaved user who messaged us
  const allChatContactsList: ContactItem[] = (() => {
    const savedMap = new Map<string, ContactItem>();
    sortedContacts.forEach((c) => {
      const clean = sanitizeUsername(c.username);
      if (clean.length >= 3) {
        savedMap.set(clean, c);
      }
    });

    const cleanMyUname = sanitizeUsername(myUsername);
    const unsavedSet = new Set<string>();
    Object.keys(chatThreads).forEach((u) => {
      const clean = sanitizeUsername(u);
      if (
        clean.length >= 3 &&
        clean !== cleanMyUname &&
        !savedMap.has(clean) &&
        (chatThreads[u]?.length || 0) > 0
      ) {
        unsavedSet.add(clean);
      }
    });
    Object.keys(chatRoomPreviews).forEach((u) => {
      const clean = sanitizeUsername(u);
      if (clean.length >= 3 && clean !== cleanMyUname && !savedMap.has(clean)) {
        unsavedSet.add(clean);
      }
    });
    Object.keys(unreadChatUsernames).forEach((u) => {
      const clean = sanitizeUsername(u);
      if (
        clean.length >= 3 &&
        clean !== cleanMyUname &&
        !savedMap.has(clean) &&
        unreadChatUsernames[u]
      ) {
        unsavedSet.add(clean);
      }
    });

    const unsavedContacts: ContactItem[] = Array.from(unsavedSet).map((clean, idx) => {
      const displayName =
        contactDirectoryNames[clean] || formatDisplayNameFromUsername(clean) || `@${clean}`;
      return {
        id: clean,
        name: displayName,
        username: clean,
        initial: displayName.charAt(0).toUpperCase() || clean.charAt(0).toUpperCase() || 'U',
        avatarColor: AVATAR_COLORS[idx % AVATAR_COLORS.length],
      };
    });

    const combined = [...unsavedContacts, ...sortedContacts];
    return combined.sort((a, b) => {
      const aClean = sanitizeUsername(a.username);
      const bClean = sanitizeUsername(b.username);
      const aUnread = !!unreadChatUsernames[aClean];
      const bUnread = !!unreadChatUsernames[bClean];
      if (aUnread && !bUnread) return -1;
      if (!aUnread && bUnread) return 1;
      return 0;
    });
  })();

  const unreadChatCount = allChatContactsList.filter(
    (c) => !!unreadChatUsernames[sanitizeUsername(c.username)]
  ).length;

  const isLiveCallOngoing =
    (callStatus === 'ringing' || callStatus === 'connected') && !!activeCallId;
  const activeCallTargetUsername = isLiveCallOngoing
    ? sanitizeUsername(selectedContact.username)
    : '';

  const returnToOngoingCallScreen = (contact?: ContactItem) => {
    if (contact) {
      setSelectedContact(contact);
    }
    setExpandedContactId(null);
    setActiveScreen(activeCallMode === 'video' ? 'video-call' : 'audio-call');
  };

  // Filter Contacts & Call History on the Home screen based on the Home Search Bar
  const normalizedHomeSearch = homeHistorySearchQuery.trim().toLowerCase().replace(/^@+/, '');

  const filteredContacts = contacts.filter((c) => {
    if (!normalizedHomeSearch) return true;
    return (
      c.name.toLowerCase().includes(normalizedHomeSearch) ||
      c.username.toLowerCase().includes(normalizedHomeSearch)
    );
  });

  const filteredCallHistory = (() => {
    const baseHistory = [...callHistory];
    if (isLiveCallOngoing && activeCallTargetUsername.length >= 3) {
      const alreadyInHistory = baseHistory.some(
        (h) => sanitizeUsername(h.username) === activeCallTargetUsername
      );
      if (!alreadyInHistory) {
        baseHistory.unshift({
          id: `live_${activeCallId || activeCallTargetUsername}`,
          contactName: selectedContact.name,
          username: activeCallTargetUsername,
          initial: selectedContact.initial,
          avatarColor: selectedContact.avatarColor,
          callType: activeCallMode,
          timeLabel: 'Live Now',
        });
      }
    }

    // Deduplicate strictly for the Home section: show only 1 latest call history row per contact
    const seenUsernames = new Set<string>();
    const uniqueHomeHistory = baseHistory.filter((item) => {
      const cleanUname = sanitizeUsername(item.username);
      const dedupeKey = cleanUname || item.id;
      if (seenUsernames.has(dedupeKey)) return false;
      seenUsernames.add(dedupeKey);
      return true;
    });

    return uniqueHomeHistory.filter((item) => {
      if (!normalizedHomeSearch) return true;
      return (
        item.contactName.toLowerCase().includes(normalizedHomeSearch) ||
        item.username.toLowerCase().includes(normalizedHomeSearch)
      );
    });
  })();

  const filterContactsByQuery = (list: ContactItem[], rawQuery: string): ContactItem[] => {
    const q = rawQuery.trim().toLowerCase().replace(/^@+/, '');
    if (!q) return list;
    return list.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        sanitizeUsername(c.username).toLowerCase().includes(q)
    );
  };

  const filteredContactsTabList = filterContactsByQuery(sortedContacts, contactsSearchQuery);
  const filteredTalkieContactsList = filterContactsByQuery(sortedContacts, talkieSearchQuery);
  const filteredChatContactsList = filterContactsByQuery(allChatContactsList, chatSearchQuery);

  // Always start main tabs (especially Profile) cleanly from top without disturbing background scroll when opening Contact Detail overlay
  useEffect(() => {
    if (activeScreen === 'main') {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
    }
  }, [activeTab]);

  // Always open Contact Detail overlay scrolled to the very top so DP & @username are immediately visible
  useEffect(() => {
    if (activeScreen === 'contact-detail') {
      requestAnimationFrame(() => {
        if (contactDetailScrollRef.current) {
          contactDetailScrollRef.current.scrollTop = 0;
        }
      });
    }
  }, [activeScreen, detailContactUsername]);

  // Keep underlying main tab frozen & still while Contact Detail slides over it from the right
  const isMainTabVisible = activeScreen === 'main' || activeScreen === 'contact-detail';

  // Compute Search Results for the Dedicated "Add Contact by @username" Screen:
  // Strictly ONLY real usernames manually created by users in Firebase (no fake pre-made list!)
  const existingContactUsernamesSet = new Set(
    contacts.map((c) => sanitizeUsername(c.username))
  );

  const directoryMatches: DirectoryUser[] = (() => {
    if (!cleanAddQuery || cleanAddQuery.length < 3) {
      return [];
    }
    if (cloudSearchedUser && cloudSearchedUser.username !== myUsername) {
      return [
        {
          ...cloudSearchedUser,
          name: customDisplayNameInput.trim() || cloudSearchedUser.name,
        },
      ];
    }
    return [];
  })();

  // Dynamic network bar styling based on connection state (Green = Excellent, Blue = Medium, Red = Weak)
  const networkBarConfig =
    networkQuality === 'excellent'
      ? {
          containerClass:
            'from-[#ECFDF5] via-[#F0FDF4] to-[#ECFDF5] border-[#A7F3D0]',
          textClass: 'text-[#059669]',
          dividerClass: 'bg-[#A7F3D0]',
          shieldClass: 'text-[#10B981] fill-[#10B981]/15',
          badgeClass: 'bg-[#10B981] text-white',
          label: 'Connected • Excellent',
          badgeText: 'HD',
        }
      : networkQuality === 'medium'
      ? {
          containerClass:
            'from-[#EBF3FF] via-[#F5F9FF] to-[#EBF3FF] border-[#BFDBFE]',
          textClass: 'text-[#0066FF]',
          dividerClass: 'bg-[#BFDBFE]',
          shieldClass: 'text-[#0066FF] fill-[#0066FF]/15',
          badgeClass: 'bg-[#0066FF] text-white',
          label: 'Connected • Good',
          badgeText: 'SD',
        }
      : {
          containerClass:
            'from-[#FEF2F2] via-[#FFF5F5] to-[#FEF2F2] border-[#FECACA]',
          textClass: 'text-[#DC2626]',
          dividerClass: 'bg-[#FECACA]',
          shieldClass: 'text-[#EF4444] fill-[#EF4444]/15',
          badgeClass: 'bg-[#EF4444] text-white',
          label: 'Weak Signal • Low Data',
          badgeText: 'LOW',
        };

  return (
    <div className="min-h-screen bg-white text-[#111827] flex flex-col overflow-x-hidden">
      {/* Persistent Non-Hidden WebRTC Remote Call Audio Element (never throttled or unmounted mid-call) */}
      <audio ref={remoteAudioRef} autoPlay playsInline className="sr-only" />

      {/* Main Header: Visible across Home, Contacts, Chat, and Profile */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-blue-100">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-3.5 pb-3 flex items-center justify-between gap-3">
          {/* Left: LetsTalk Logo & Subtitle (Non-clickable brand identity) */}
          <div className="flex items-center gap-3 text-left shrink-0 min-w-0 select-none">
            <LetsTalkLogo />
            <div className="min-w-0">
              <div className="text-[21px] sm:text-[22px] leading-tight font-extrabold tracking-tight truncate">
                <span className="text-[#111827]">Lets</span>
                <span className="text-[#0066FF]">Talk</span>
              </div>
              <div className="text-[11px] font-medium text-[#4B5563] leading-tight mt-0.5 truncate">
                Talk Freely, Stay Connected
              </div>
            </div>
          </div>

          {/* Desktop Navigation Links: Home | Contacts | Talkie | Chat | Profile */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-slate-600">
            <button
              type="button"
              onClick={() => {
                if (activeScreen === 'walkie-talkie') leaveWalkieRoom();
                setActiveScreen('main');
                setActiveTab('home');
              }}
              className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeScreen === 'main' && activeTab === 'home'
                  ? 'text-[#0066FF]'
                  : 'hover:text-slate-900'
              }`}
            >
              Home
            </button>
            <button
              type="button"
              onClick={() => {
                if (activeScreen === 'walkie-talkie') leaveWalkieRoom();
                setActiveScreen('main');
                setActiveTab('contacts');
              }}
              className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeScreen === 'main' && activeTab === 'contacts'
                  ? 'text-[#0066FF]'
                  : 'hover:text-slate-900'
              }`}
            >
              Contacts
            </button>
            <button
              type="button"
              onClick={() => {
                if (activeScreen === 'walkie-talkie') leaveWalkieRoom();
                setActiveScreen('main');
                setActiveTab('talkie');
              }}
              className={`relative whitespace-nowrap shrink-0 cursor-pointer transition-colors flex items-center gap-1.5 ${
                (activeScreen === 'main' && activeTab === 'talkie') ||
                activeScreen === 'walkie-talkie'
                  ? 'text-[#0066FF]'
                  : 'hover:text-slate-900'
              }`}
            >
              <span>Talkie</span>
              {liveWalkiePeerCount > 0 && (
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                if (activeScreen === 'walkie-talkie') leaveWalkieRoom();
                setActiveChatContact(null);
                setActiveScreen('main');
                setActiveTab('chat');
              }}
              className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors flex items-center gap-1.5 ${
                activeScreen === 'main' && activeTab === 'chat'
                  ? 'text-[#0066FF]'
                  : 'hover:text-slate-900'
              }`}
            >
              <span>Chat</span>
              {unreadChatCount > 0 && (
                <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                if (activeScreen === 'walkie-talkie') leaveWalkieRoom();
                setActiveScreen('main');
                setActiveTab('profile');
                window.scrollTo(0, 0);
              }}
              className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeScreen === 'main' && activeTab === 'profile'
                  ? 'text-[#0066FF]'
                  : 'hover:text-slate-900'
              }`}
            >
              Profile
            </button>
          </nav>

          {/* Right: Clean Unboxed Unclickable Live Network Speed Indicator */}
          <div
            aria-label={`Network status: ${networkBarConfig.label}`}
            className="flex items-center gap-1.5 shrink-0 select-none pointer-events-none"
          >
            <DynamicSignalBarsIcon quality={networkQuality} />
            <span className={`text-xs font-bold tracking-tight ${networkBarConfig.textClass}`}>
              {networkQuality === 'excellent'
                ? 'Fast'
                : networkQuality === 'medium'
                ? 'Good'
                : 'Slow'}
            </span>
          </div>
        </div>
      </header>

      {/* Main Content Area with Smooth Section-to-Section Transitions */}
      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 pt-3 pb-36 md:pb-24">
        <AnimatePresence mode="wait">
          {/* ======================================================
              1ST TAB: HOME SCREEN
             ====================================================== */}
          {isMainTabVisible && activeTab === 'home' && (
            <motion.div
              key="tab-home"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-4"
            >
              {/* Call History Search Bar */}
              <div className="w-full rounded-2xl bg-[#F8FAFF] border border-blue-100 focus-within:border-[#0066FF] focus-within:bg-white px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2.5 transition-colors">
                <Search className="w-4 h-4 text-[#0066FF] shrink-0" />
                <input
                  type="text"
                  value={homeHistorySearchQuery}
                  onChange={(e) => setHomeHistorySearchQuery(e.target.value)}
                  placeholder="Search call history..."
                  className="flex-1 min-w-0 bg-transparent text-sm font-semibold text-[#111827] placeholder:text-[#64748B] focus:outline-none"
                />
                {homeHistorySearchQuery && (
                  <button
                    type="button"
                    onClick={() => setHomeHistorySearchQuery('')}
                    aria-label="Clear search"
                    className="w-6 h-6 rounded-full bg-blue-50 hover:bg-blue-100 text-[#0066FF] flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Call History Section on Home Screen (No outer curved border box) */}
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between px-0.5">
                  <h2 className="text-[19px] sm:text-[20px] font-extrabold text-[#111827] flex items-center gap-2">
                    <Clock className="w-5 h-5 text-[#0066FF]" />
                    <span>Call History</span>
                  </h2>
                  {callHistory.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setCallHistory([]);
                        saveCallHistory([]);
                      }}
                      className="text-xs font-bold text-[#64748B] hover:text-rose-600 cursor-pointer"
                    >
                      Clear History
                    </button>
                  )}
                </div>

                {callHistory.length === 0 && !isLiveCallOngoing ? (
                  <div className="bg-white min-h-[54vh] flex flex-col items-center justify-center px-4 text-center">
                    <div className="w-14 h-14 mx-auto rounded-full bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center">
                      <Clock className="w-7 h-7" />
                    </div>
                    <h3 className="mt-3.5 text-base font-extrabold text-[#111827]">
                      No call history yet
                    </h3>
                    <p className="mt-1 text-xs font-medium text-[#526074]">
                      Your recent audio and video calls will appear here
                    </p>
                  </div>
                ) : filteredCallHistory.length === 0 ? (
                  <div className="bg-white py-6 px-4 text-center text-xs font-semibold text-[#526074]">
                    No call history matching &ldquo;{homeHistorySearchQuery}&rdquo;
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {filteredCallHistory.map((item) => {
                      const cleanItemUname = sanitizeUsername(item.username);
                      const matchedSavedContact = contacts.find(
                        (c) => sanitizeUsername(c.username) === cleanItemUname
                      );
                      const historyContact: ContactItem = matchedSavedContact || {
                        id: item.username,
                        name: item.contactName,
                        username: item.username,
                        initial: item.initial,
                        avatarColor: item.avatarColor,
                      };
                      const historyPhotoUrl = contactPhotos[cleanItemUname];
                      const isThisContactInActiveCall =
                        isLiveCallOngoing && cleanItemUname === activeCallTargetUsername;

                      return (
                        <motion.div
                          key={item.id}
                          onClick={
                            isThisContactInActiveCall
                              ? () => returnToOngoingCallScreen(historyContact)
                              : undefined
                          }
                          animate={
                            isThisContactInActiveCall
                              ? {
                                  boxShadow: [
                                    '0 0 0 0px rgba(0, 102, 255, 0.28), 0 4px 16px rgba(0, 102, 255, 0.14)',
                                    '0 0 0 5px rgba(0, 102, 255, 0.16), 0 8px 24px rgba(0, 102, 255, 0.26)',
                                    '0 0 0 0px rgba(0, 102, 255, 0.28), 0 4px 16px rgba(0, 102, 255, 0.14)',
                                  ],
                                  scale: [1, 1.008, 1],
                                }
                              : { boxShadow: '0 0 0 0px rgba(0,0,0,0)', scale: 1 }
                          }
                          transition={
                            isThisContactInActiveCall
                              ? { duration: 2.1, repeat: Infinity, ease: 'easeInOut' }
                              : { duration: 0.2 }
                          }
                          className={`px-3 py-2.5 flex items-center justify-between gap-3 transition-colors ${
                            isThisContactInActiveCall
                              ? 'rounded-[20px] border-2 border-[#0066FF] bg-gradient-to-r from-[#EBF3FF]/90 via-[#F5F9FF] to-[#EBF3FF]/90 cursor-pointer'
                              : 'bg-white'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (isThisContactInActiveCall) {
                                returnToOngoingCallScreen(historyContact);
                              } else {
                                openContactDetail(historyContact, 'home');
                              }
                            }}
                            className="flex items-center gap-3.5 min-w-0 flex-1 text-left rounded-2xl py-0.5 -ml-1 pl-1 hover:bg-slate-50/60 active:bg-blue-50/60 transition-colors cursor-pointer"
                          >
                            <div className="relative shrink-0">
                              {historyPhotoUrl ? (
                                <img
                                  src={historyPhotoUrl}
                                  alt={item.contactName}
                                  referrerPolicy="no-referrer"
                                  className={`w-11 h-11 rounded-full object-cover border ${
                                    isThisContactInActiveCall
                                      ? 'border-[#0066FF] ring-2 ring-[#0066FF]/30'
                                      : 'border-blue-100'
                                  }`}
                                />
                              ) : (
                                <div
                                  className={`w-11 h-11 rounded-full ${item.avatarColor} text-white font-bold text-lg flex items-center justify-center ${
                                    isThisContactInActiveCall ? 'ring-2 ring-[#0066FF]/30' : ''
                                  }`}
                                >
                                  {item.initial}
                                </div>
                              )}
                              {isUsernameOnline(cleanItemUname) && (
                                <span
                                  title="Online"
                                  className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#22C55E] border-2 border-white"
                                />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2 min-w-0">
                                <span className="text-[15px] font-bold text-[#111827] truncate">
                                  {item.contactName}
                                </span>
                                {isThisContactInActiveCall ? (
                                  <span className="px-2 py-0.5 rounded-full bg-[#0066FF] text-white text-[10px] font-extrabold tracking-wide whitespace-nowrap shrink-0 tabular-nums">
                                    {callStatus === 'connected'
                                      ? formatCallDuration(callSeconds)
                                      : 'Ringing...'}
                                  </span>
                                ) : (
                                  item.timeLabel && (
                                    <span className="text-[11px] font-semibold text-[#64748B] whitespace-nowrap shrink-0 tabular-nums">
                                      {formatTimeWithAmPm(item.timeLabel)}
                                    </span>
                                  )
                                )}
                              </div>
                              <div className="flex items-center gap-1.5 text-xs text-[#526074] truncate mt-0.5">
                                {isThisContactInActiveCall ? (
                                  <span className="text-[#0066FF] font-bold truncate">
                                    Tap to return to live {activeCallMode} call
                                  </span>
                                ) : (
                                  <>
                                    {item.callType === 'incoming' ? (
                                      <PhoneIncoming className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                                    ) : (
                                      <PhoneOutgoing className="w-3.5 h-3.5 text-[#0066FF] shrink-0" />
                                    )}
                                    <span className="font-mono text-[#0066FF] font-semibold truncate">
                                      {formatUsername(item.username)}
                                    </span>
                                    <span className="shrink-0">•</span>
                                    <span className="capitalize shrink-0">{item.callType}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </button>

                          {isThisContactInActiveCall ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                returnToOngoingCallScreen(historyContact);
                              }}
                              title="Return to active call"
                              aria-label="Return to active call"
                              className="px-3.5 h-10 rounded-full bg-[#0066FF] hover:bg-[#0055D4] text-white flex items-center justify-center gap-1.5 shadow-md shadow-blue-500/25 shrink-0 cursor-pointer"
                            >
                              <div className="flex items-end gap-[3px] h-4">
                                {[14, 22, 10, 24, 16].map((barPeak, idx) => (
                                  <motion.span
                                    key={idx}
                                    animate={{
                                      height: isMuted
                                        ? [4, 4, 4]
                                        : [5, barPeak, 7, Math.max(8, barPeak - 5), 5],
                                    }}
                                    transition={{
                                      duration: 0.55 + (idx % 3) * 0.12,
                                      repeat: Infinity,
                                      ease: 'easeInOut',
                                    }}
                                    className="w-[3px] rounded-full bg-white"
                                    style={{ height: 6 }}
                                  />
                                ))}
                              </div>
                            </button>
                          ) : (
                            <div className="flex items-center gap-1.5 shrink-0">
                              <button
                                type="button"
                                onClick={() => startAudioCall(historyContact)}
                                className="w-10 h-10 rounded-full bg-[#E0F2FE] hover:bg-[#BAE6FD] text-[#0284C7] flex items-center justify-center cursor-pointer"
                                title="Audio Call"
                              >
                                <Phone className="w-4 h-4 fill-[#0284C7]" />
                              </button>
                              <button
                                type="button"
                                onClick={() => startVideoCall(historyContact)}
                                className="w-10 h-10 rounded-full bg-[#EBF3FF] hover:bg-[#D7E8FF] text-[#0066FF] flex items-center justify-center cursor-pointer"
                                title="Video Call"
                              >
                                <Video className="w-4 h-4 fill-[#0066FF]" />
                              </button>
                            </div>
                          )}
                        </motion.div>
                      );
                    })}
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {/* ======================================================
              2ND TAB: PROFILE TAB (WHERE WALKIE TALKIE USED TO BE)
              Contains User's Unique @username + Google Login System
             ====================================================== */}
          {isMainTabVisible && activeTab === 'profile' && (
            <motion.div
              key="tab-profile"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="max-w-xl mx-auto space-y-4"
            >
              <div className="flex items-center justify-between px-1">
                <h2 className="text-xl font-extrabold text-[#111827]">Your Profile</h2>
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setActiveScreen('settings');
                  }}
                  title="Open Settings"
                  aria-label="Open Settings"
                  className="w-10 h-10 rounded-full bg-white hover:bg-blue-50 border border-blue-100 text-[#0066FF] flex items-center justify-center transition-colors cursor-pointer"
                >
                  <Settings className="w-5 h-5" />
                </button>
              </div>

              {/* Card 1: Profile, Bio & Edit Profile Card */}
              <section className="bg-white rounded-[24px] p-5 border border-blue-100 space-y-4">
                {!isGoogleConnected ? (
                  <>
                    <div className="flex items-center gap-3.5">
                      <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#3594FF] to-[#0055D4] flex items-center justify-center shrink-0">
                        <User className="w-8 h-8 text-white fill-white" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-[19px] font-extrabold text-[#111827] truncate leading-snug">
                          Sign in to LetsTalk
                        </h3>
                        <p className="text-xs font-medium text-[#526074] mt-0.5">
                          Sign in with Google to create and view your unique @username
                        </p>
                      </div>
                    </div>

                    {authError && (
                      <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3 text-left flex items-start gap-2">
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                        <div className="text-xs font-semibold text-rose-700">{authError}</div>
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={handleGoogleSignIn}
                      disabled={isSigningIn}
                      className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl bg-[#0066FF] hover:bg-[#0055D4] disabled:opacity-70 text-white font-bold text-sm flex items-center justify-center gap-2.5 transition-all cursor-pointer"
                    >
                      <div className="w-6 h-6 rounded-full bg-white flex items-center justify-center shrink-0">
                        {isSigningIn ? (
                          <RefreshCw className="w-3.5 h-3.5 text-[#0066FF] animate-spin" />
                        ) : (
                          <GoogleIcon className="w-3.5 h-3.5" />
                        )}
                      </div>
                      <span>
                        {isSigningIn ? 'Signing in...' : 'Sign in with Google / Gmail'}
                      </span>
                    </button>
                  </>
                ) : (
                  <>
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="relative shrink-0">
                        {userPhotoUrl ? (
                          <img
                            src={userPhotoUrl}
                            alt={myName}
                            referrerPolicy="no-referrer"
                            className="w-16 h-16 rounded-full object-cover border-2 border-[#0066FF]"
                          />
                        ) : (
                          <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#3594FF] to-[#0055D4] flex items-center justify-center">
                            <User className="w-8 h-8 text-white fill-white" />
                          </div>
                        )}
                        <span
                          title="Online"
                          className="absolute bottom-0.5 right-0.5 w-4 h-4 rounded-full bg-[#22C55E] border-2 border-white"
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <h3 className="text-[19px] font-extrabold text-[#111827] truncate leading-snug">
                          {myName || 'LetsTalk User'}
                        </h3>
                        <div className="mt-1 flex items-center gap-2 flex-wrap">
                          <span className="px-2.5 py-0.5 rounded-lg bg-[#EBF3FF] text-[#0055D4] font-extrabold font-mono text-sm truncate max-w-full">
                            {formatUsername(myUsername)}
                          </span>
                          <button
                            type="button"
                            onClick={handleCopyMyUsername}
                            title="Copy your @username"
                            aria-label="Copy your @username"
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold transition-colors cursor-pointer shrink-0 ${
                              copiedMyUsername
                                ? 'bg-emerald-50 border-emerald-200 text-emerald-600'
                                : 'bg-white border-blue-100 hover:bg-[#EBF3FF] text-[#0066FF]'
                            }`}
                          >
                            {copiedMyUsername ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>Copied</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>Copy</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Instagram-style Bio section */}
                    <div className="pt-3 border-t border-blue-50 space-y-3">
                      {myBio ? (
                        <p className="text-sm font-medium text-[#1E293B] whitespace-pre-line break-words leading-relaxed">
                          {myBio}
                        </p>
                      ) : (
                        <p className="text-xs font-medium text-[#64748B]">
                          No bio added yet. Tap Edit Profile to write your bio, name &amp; @username.
                        </p>
                      )}

                      <button
                        type="button"
                        onClick={openClaimUsernameModal}
                        className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0055D4] text-white text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        <span>Edit Profile</span>
                      </button>
                    </div>
                  </>
                )}
              </section>

              {/* Open, Unboxed Notifications & Blocked Contacts Rows inside Profile Section */}
              <div className="pt-2 divide-y divide-slate-100">
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setAppNotifications((prev) => {
                      const marked = prev.map((n) => ({ ...n, unread: false }));
                      saveAppNotifications(marked);
                      return marked;
                    });
                    setActiveScreen('notifications');
                  }}
                  className="w-full px-1 py-3.5 hover:bg-slate-50/70 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0 text-left">
                    <div className="relative w-9 h-9 text-[#0066FF] flex items-center justify-center shrink-0">
                      <Bell className="w-5 h-5" />
                      {appNotifications.some((n) => n.unread) && (
                        <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-[#0066FF]" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-[15px] font-bold text-[#111827] truncate">
                        Notifications
                      </div>
                      <div className="text-xs font-medium text-[#526074] truncate">
                        App updates &amp; account alerts
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setActiveScreen('blocked-contacts');
                  }}
                  className="w-full px-1 py-3.5 hover:bg-slate-50/70 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5 min-w-0 text-left">
                    <div className="w-9 h-9 text-rose-600 flex items-center justify-center shrink-0">
                      <Ban className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="text-[15px] font-bold text-[#111827] truncate">
                        Blocked Contacts
                      </div>
                      <div className="text-xs font-medium text-[#526074] truncate">
                        {blockedUsernames.length === 0
                          ? 'No blocked contacts'
                          : `${blockedUsernames.length} blocked ${
                              blockedUsernames.length === 1 ? 'contact' : 'contacts'
                            }`}
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
                </button>
              </div>
            </motion.div>
          )}

          {/* ======================================================
              3RD TAB: CONTACTS TAB
             ====================================================== */}
          {isMainTabVisible && activeTab === 'contacts' && (
            <motion.div
              key="tab-contacts"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="max-w-2xl mx-auto space-y-4"
            >
              <div className="flex items-center justify-between px-1">
                <h2 className="text-xl font-extrabold text-[#111827]">Contacts</h2>
                <button
                  type="button"
                  onClick={openAddContactSearchScreen}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0055D4] text-white text-sm font-bold flex items-center gap-2 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Add Contact</span>
                </button>
              </div>

              {contacts.length > 0 && (
                <div className="w-full rounded-2xl bg-[#F8FAFF] border border-blue-100 focus-within:border-[#0066FF] focus-within:bg-white px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2.5 transition-colors">
                  <Search className="w-4 h-4 text-[#0066FF] shrink-0" />
                  <input
                    type="text"
                    value={contactsSearchQuery}
                    onChange={(e) => setContactsSearchQuery(e.target.value)}
                    placeholder="Search contacts..."
                    className="flex-1 min-w-0 bg-transparent text-sm font-semibold text-[#111827] placeholder:text-[#64748B] focus:outline-none"
                  />
                  {contactsSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setContactsSearchQuery('')}
                      aria-label="Clear contacts search"
                      className="w-6 h-6 rounded-full bg-blue-50 hover:bg-blue-100 text-[#0066FF] flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {contacts.length === 0 ? (
                <div className="bg-white rounded-[24px] p-10 border border-blue-100 text-center">
                  <div className="w-16 h-16 mx-auto rounded-full bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center">
                    <Users className="w-8 h-8" />
                  </div>
                  <h3 className="mt-4 text-lg font-extrabold text-[#111827]">
                    Your contact list is empty
                  </h3>
                  <p className="mt-1 text-sm text-[#526074]">
                    Search any @username to add them to your contacts for calling, messaging, and video calling.
                  </p>
                  <button
                    type="button"
                    onClick={openAddContactSearchScreen}
                    className="mt-4 min-h-[40px] px-4 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0055D4] text-white font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Add Contact</span>
                  </button>
                </div>
              ) : filteredContactsTabList.length === 0 ? (
                <div className="bg-white rounded-[20px] py-8 px-4 border border-blue-100 text-center text-xs font-semibold text-[#526074]">
                  No contacts matching &ldquo;{contactsSearchQuery}&rdquo;
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredContactsTabList.map((contact) => {
                    const cleanUname = sanitizeUsername(contact.username);
                    const isPinned = pinnedUsernames.includes(cleanUname);
                    const isBlocked = blockedUsernames.includes(cleanUname);
                    const isThisContactInActiveCall =
                      isLiveCallOngoing && cleanUname === activeCallTargetUsername;
                    const isExpanded = !isThisContactInActiveCall && expandedContactId === contact.id;
                    const photoUrl = contactPhotos[cleanUname];

                    return (
                      <motion.div
                        key={contact.id}
                        animate={
                          isThisContactInActiveCall
                            ? {
                                boxShadow: [
                                  '0 0 0 0px rgba(0, 102, 255, 0.28), 0 4px 16px rgba(0, 102, 255, 0.14)',
                                  '0 0 0 5px rgba(0, 102, 255, 0.16), 0 8px 24px rgba(0, 102, 255, 0.26)',
                                  '0 0 0 0px rgba(0, 102, 255, 0.28), 0 4px 16px rgba(0, 102, 255, 0.14)',
                                ],
                                scale: [1, 1.008, 1],
                              }
                            : { boxShadow: '0 0 0 0px rgba(0,0,0,0)', scale: 1 }
                        }
                        transition={
                          isThisContactInActiveCall
                            ? { duration: 2.1, repeat: Infinity, ease: 'easeInOut' }
                            : { duration: 0.2 }
                        }
                        className={`rounded-[20px] overflow-hidden transition-colors ${
                          isThisContactInActiveCall
                            ? 'border-2 border-[#0066FF] bg-gradient-to-r from-[#EBF3FF]/90 via-[#F5F9FF] to-[#EBF3FF]/90'
                            : 'bg-white border border-blue-100'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 px-4 py-3">
                          <button
                            type="button"
                            onClick={() => {
                              if (isThisContactInActiveCall) {
                                returnToOngoingCallScreen(contact);
                                return;
                              }
                              playTapSound();
                              setExpandedContactId((prev) =>
                                prev === contact.id ? null : contact.id
                              );
                            }}
                            className="flex-1 flex items-center gap-3.5 min-w-0 text-left cursor-pointer py-0.5"
                          >
                            <div className="relative shrink-0">
                              {photoUrl ? (
                                <img
                                  src={photoUrl}
                                  alt={contact.name}
                                  referrerPolicy="no-referrer"
                                  onError={() => {
                                    setContactPhotos((prev) => {
                                      const next = { ...prev };
                                      delete next[cleanUname];
                                      return next;
                                    });
                                  }}
                                  className={`w-12 h-12 rounded-full object-cover border ${
                                    isThisContactInActiveCall
                                      ? 'border-[#0066FF] ring-2 ring-[#0066FF]/30'
                                      : 'border-blue-100'
                                  }`}
                                />
                              ) : (
                                <div
                                  className={`w-12 h-12 rounded-full ${contact.avatarColor} text-white font-bold text-xl flex items-center justify-center ${
                                    isThisContactInActiveCall ? 'ring-2 ring-[#0066FF]/30' : ''
                                  }`}
                                >
                                  {contact.initial}
                                </div>
                              )}
                              {isUsernameOnline(cleanUname) && (
                                <span
                                  title="Online"
                                  className="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-[#22C55E] border-2 border-white"
                                />
                              )}
                            </div>
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="text-base font-bold text-[#111827] truncate">
                                  {contact.name}
                                </span>
                                {isThisContactInActiveCall && (
                                  <span className="px-2 py-0.5 rounded-full bg-[#0066FF] text-white text-[10px] font-extrabold tracking-wide whitespace-nowrap shrink-0 tabular-nums">
                                    {callStatus === 'connected'
                                      ? formatCallDuration(callSeconds)
                                      : 'Ringing...'}
                                  </span>
                                )}
                                {isPinned && (
                                  <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-400 shrink-0" />
                                )}
                                {isBlocked && (
                                  <span className="text-[10px] font-extrabold text-rose-600 bg-rose-50 border border-rose-200 px-1.5 py-0.5 rounded-md shrink-0">
                                    Blocked
                                  </span>
                                )}
                              </div>
                              <div className="text-xs font-semibold truncate">
                                {isThisContactInActiveCall ? (
                                  <span className="text-[#0066FF] font-bold">
                                    Tap to return to live {activeCallMode} call
                                  </span>
                                ) : (
                                  <span className="font-mono text-[#0066FF]">
                                    {formatUsername(contact.username)}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>

                          {isThisContactInActiveCall ? (
                            <button
                              type="button"
                              onClick={() => returnToOngoingCallScreen(contact)}
                              title="Return to active call"
                              aria-label="Return to active call"
                              className="px-3.5 h-10 rounded-full bg-[#0066FF] hover:bg-[#0055D4] text-white flex items-center justify-center gap-1.5 shadow-md shadow-blue-500/25 shrink-0 cursor-pointer"
                            >
                              <div className="flex items-end gap-[3px] h-4">
                                {[14, 22, 10, 24, 16].map((barPeak, idx) => (
                                  <motion.span
                                    key={idx}
                                    animate={{
                                      height: isMuted
                                        ? [4, 4, 4]
                                        : [5, barPeak, 7, Math.max(8, barPeak - 5), 5],
                                    }}
                                    transition={{
                                      duration: 0.55 + (idx % 3) * 0.12,
                                      repeat: Infinity,
                                      ease: 'easeInOut',
                                    }}
                                    className="w-[3px] rounded-full bg-white"
                                    style={{ height: 6 }}
                                  />
                                ))}
                              </div>
                            </button>
                          ) : (
                            <button
                              type="button"
                              onClick={() => openContactDetail(contact, 'contacts')}
                              aria-label={`View details for ${contact.name}`}
                              className="w-10 h-10 rounded-full hover:bg-[#EBF3FF] text-[#64748B] hover:text-[#0066FF] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                            >
                              <ChevronRight className="w-5 h-5" />
                            </button>
                          )}
                        </div>

                        <AnimatePresence initial={false}>
                          {isExpanded && (
                            <motion.div
                              initial={{ height: 0, opacity: 0 }}
                              animate={{ height: 'auto', opacity: 1 }}
                              exit={{ height: 0, opacity: 0 }}
                              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
                              className="overflow-hidden border-t border-blue-50 bg-[#F8FBFF]"
                            >
                              <div className="grid grid-cols-3 gap-2 px-3.5 py-3">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setExpandedContactId(null);
                                    startAudioCall(contact);
                                  }}
                                  className="min-h-[44px] rounded-xl bg-[#E0F2FE] hover:bg-[#BAE6FD] text-[#0369A1] font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                                >
                                  <Phone className="w-4 h-4 fill-[#0369A1]" />
                                  <span>Call</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setExpandedContactId(null);
                                    startVideoCall(contact);
                                  }}
                                  className="min-h-[44px] rounded-xl bg-[#EBF3FF] hover:bg-[#D7E8FF] text-[#0066FF] font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                                >
                                  <Video className="w-4 h-4 fill-[#0066FF]" />
                                  <span>Video</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setExpandedContactId(null);
                                    openChatWithContact(contact);
                                  }}
                                  className="min-h-[44px] rounded-xl bg-white hover:bg-blue-50 border border-blue-100 text-[#111827] font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                                >
                                  <MessageSquare className="w-4 h-4 text-[#0066FF]" />
                                  <span>Chat</span>
                                </button>
                              </div>
                            </motion.div>
                          )}
                        </AnimatePresence>
                      </motion.div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}

          {/* ======================================================
              3RD TAB: WALKIE-TALKIE (PUSH-TO-TALK) TAB
              Positioned between Contacts and Chat
             ====================================================== */}
          {isMainTabVisible && activeTab === 'talkie' && (
            <motion.div
              key="tab-talkie"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="max-w-2xl mx-auto space-y-4"
            >
              <div className="flex items-center justify-between px-1">
                <div>
                  <h2 className="text-xl font-extrabold text-[#111827]">Talkie</h2>
                  <p className="text-xs font-medium text-[#526074]">
                    Tap a contact, press &amp; hold the mic to speak live
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openAddContactSearchScreen}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0055D4] text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Add Contact</span>
                </button>
              </div>

              {contacts.length > 0 && (
                <div className="w-full rounded-2xl bg-[#F8FAFF] border border-blue-100 focus-within:border-[#0066FF] focus-within:bg-white px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2.5 transition-colors">
                  <Search className="w-4 h-4 text-[#0066FF] shrink-0" />
                  <input
                    type="text"
                    value={talkieSearchQuery}
                    onChange={(e) => setTalkieSearchQuery(e.target.value)}
                    placeholder="Search talkie contacts..."
                    className="flex-1 min-w-0 bg-transparent text-sm font-semibold text-[#111827] placeholder:text-[#64748B] focus:outline-none"
                  />
                  {talkieSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setTalkieSearchQuery('')}
                      aria-label="Clear talkie search"
                      className="w-6 h-6 rounded-full bg-blue-50 hover:bg-blue-100 text-[#0066FF] flex items-center justify-center shrink-0 cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              )}

              {contacts.length === 0 ? (
                <div className="bg-white rounded-[24px] p-10 border border-blue-100 text-center">
                  <div className="w-16 h-16 mx-auto rounded-full bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center">
                    <Radio className="w-8 h-8" />
                  </div>
                  <h3 className="mt-4 text-lg font-extrabold text-[#111827]">
                    No contacts for Talkie yet
                  </h3>
                  <p className="mt-1 text-sm text-[#526074]">
                    Add a friend first, then tap their name here for instant press-and-hold live voice chat.
                  </p>
                  <button
                    type="button"
                    onClick={openAddContactSearchScreen}
                    className="mt-4 min-h-[40px] px-4 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0055D4] text-white font-bold text-xs sm:text-sm inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Add Contact</span>
                  </button>
                </div>
              ) : filteredTalkieContactsList.length === 0 ? (
                <div className="bg-white rounded-[20px] py-8 px-4 border border-blue-100 text-center text-xs font-semibold text-[#526074]">
                  No contacts matching &ldquo;{talkieSearchQuery}&rdquo;
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredTalkieContactsList.map((contact) => {
                    const cleanUname = sanitizeUsername(contact.username);
                    const photoUrl = contactPhotos[cleanUname];
                    const isPeerLive = !!activeWalkiePeers[cleanUname];

                    return (
                      <button
                        key={contact.id}
                        type="button"
                        onClick={() => openWalkieTalkie(contact)}
                        className={`w-full bg-white rounded-[20px] px-4 py-3.5 border transition-colors flex items-center justify-between gap-3 text-left cursor-pointer ${
                          isPeerLive
                            ? 'border-emerald-300 bg-emerald-50/30 hover:bg-emerald-50/60'
                            : 'border-blue-100 hover:bg-[#F8FBFF]'
                        }`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="relative shrink-0">
                            {photoUrl ? (
                              <img
                                src={photoUrl}
                                alt={contact.name}
                                referrerPolicy="no-referrer"
                                className="w-12 h-12 rounded-full object-cover border border-blue-100"
                              />
                            ) : (
                              <div
                                className={`w-12 h-12 rounded-full ${contact.avatarColor} text-white font-bold text-xl flex items-center justify-center`}
                              >
                                {contact.initial}
                              </div>
                            )}
                            {isPeerLive ? (
                              <span
                                title="Talking now"
                                className="absolute -bottom-0.5 -right-0.5 w-3.5 h-3.5 rounded-full bg-emerald-500 border-2 border-white animate-pulse"
                              />
                            ) : (
                              isUsernameOnline(cleanUname) && (
                                <span
                                  title="Online"
                                  className="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-[#22C55E] border-2 border-white"
                                />
                              )
                            )}
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-2 min-w-0">
                              <span className="text-base font-bold text-[#111827] truncate">
                                {contact.name}
                              </span>
                              {isPeerLive && (
                                <span className="text-[11px] font-extrabold text-emerald-600 shrink-0 animate-pulse">
                                  Talking now...
                                </span>
                              )}
                            </div>
                            <div className="text-xs font-mono font-semibold text-[#0066FF] truncate">
                              {formatUsername(contact.username)}
                            </div>
                          </div>
                        </div>

                        <div
                          className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${
                            isPeerLive
                              ? 'bg-emerald-500 text-white'
                              : 'bg-[#EBF3FF] text-[#0066FF]'
                          }`}
                        >
                          <Mic className="w-5 h-5" />
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}

          {/* ======================================================
              WALKIE-TALKIE PUSH-TO-TALK INTERFACE
             ====================================================== */}
          {activeScreen === 'walkie-talkie' && walkiePartner && (() => {
            const partnerCleanUname = sanitizeUsername(walkiePartner.username);
            const partnerPhotoUrl = contactPhotos[partnerCleanUname];
            const isConnected = walkieStatus === 'connected';
            const isActiveTalk = isSelfHoldingPtt || isPartnerHoldingPtt;

            return (
              <motion.div
                key="screen-walkie-talkie"
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                className="max-w-xl mx-auto flex flex-col justify-between min-h-[72vh] py-1 select-none"
              >
                <audio ref={walkieAudioRef} autoPlay playsInline className="sr-only" />

                {/* Top Partner Bar */}
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <button
                      type="button"
                      onClick={() => {
                        leaveWalkieRoom();
                        setActiveScreen('main');
                        setActiveTab('talkie');
                      }}
                      aria-label="Back to Walkie-Talkie contacts"
                      className="min-w-[44px] min-h-[44px] rounded-full bg-white border border-blue-100 hover:bg-blue-50 flex items-center justify-center text-[#0066FF] shrink-0 cursor-pointer"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>

                    <div className="relative shrink-0">
                      {partnerPhotoUrl ? (
                        <img
                          src={partnerPhotoUrl}
                          alt={walkiePartner.name}
                          referrerPolicy="no-referrer"
                          className="w-11 h-11 rounded-full object-cover border border-blue-100"
                        />
                      ) : (
                        <div
                          className={`w-11 h-11 rounded-full ${walkiePartner.avatarColor} text-white font-bold text-lg flex items-center justify-center`}
                        >
                          {walkiePartner.initial}
                        </div>
                      )}
                      {isUsernameOnline(partnerCleanUname) && (
                        <span
                          title="Online"
                          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#22C55E] border-2 border-white"
                        />
                      )}
                    </div>

                    <div className="min-w-0">
                      <h2 className="text-base sm:text-lg font-extrabold text-[#111827] truncate">
                        {walkiePartner.name}
                      </h2>
                      <div className="text-xs font-mono font-semibold text-[#0066FF] truncate">
                        {formatUsername(walkiePartner.username)}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setIsWalkieSpeakerOn((prev) => !prev);
                    }}
                    title={isWalkieSpeakerOn ? 'Mute incoming voice' : 'Unmute incoming voice'}
                    aria-label={isWalkieSpeakerOn ? 'Mute incoming voice' : 'Unmute incoming voice'}
                    className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                      isWalkieSpeakerOn
                        ? 'bg-[#EBF3FF] text-[#0066FF] border border-blue-200'
                        : 'bg-rose-50 text-rose-600 border border-rose-200'
                    }`}
                  >
                    {isWalkieSpeakerOn ? (
                      <Volume2 className="w-5 h-5" />
                    ) : (
                      <VolumeX className="w-5 h-5" />
                    )}
                  </button>
                </div>

                {/* Center Big Round Push-to-Talk Mic Interface */}
                <div className="flex-1 flex flex-col items-center justify-center py-8 text-center">
                  {/* Live Status Text */}
                  <div className="mb-8 min-h-[28px] flex items-center justify-center gap-2">
                    <span
                      className={`w-2.5 h-2.5 rounded-full ${
                        walkieStatus === 'error'
                          ? 'bg-rose-500'
                          : isSelfHoldingPtt
                          ? 'bg-[#0066FF] animate-ping'
                          : isPartnerHoldingPtt
                          ? 'bg-emerald-500 animate-ping'
                          : isConnected
                          ? 'bg-emerald-500'
                          : 'bg-amber-400 animate-pulse'
                      }`}
                    />
                    <span
                      className={`text-sm font-extrabold tracking-tight ${
                        walkieStatus === 'error'
                          ? 'text-rose-600'
                          : isSelfHoldingPtt
                          ? 'text-[#0066FF]'
                          : isPartnerHoldingPtt
                          ? 'text-emerald-600'
                          : isConnected
                          ? 'text-[#111827]'
                          : 'text-[#526074]'
                      }`}
                    >
                      {walkieStatus === 'error'
                        ? walkieError || 'Channel unavailable'
                        : isSelfHoldingPtt && isPartnerHoldingPtt
                        ? `Live voice active with ${walkiePartner.name}`
                        : isSelfHoldingPtt
                        ? isConnected
                          ? 'Speaking live...'
                          : `Mic on • Waiting for ${walkiePartner.name}`
                        : isPartnerHoldingPtt
                        ? `${walkiePartner.name} is talking...`
                        : isConnected
                        ? 'Connected • Hold mic to talk'
                        : walkieStatus === 'waiting'
                        ? `Waiting for ${walkiePartner.name} to open Talkie...`
                        : 'Connecting Walkie-Talkie...'}
                    </span>
                  </div>

                  {/* Huge Circular Press-and-Hold Mic Button */}
                  <div className="relative flex items-center justify-center">
                    {/* Outer Sonar Pulse Rings when either side is talking */}
                    {isActiveTalk && (
                      <>
                        <motion.span
                          initial={{ scale: 0.95, opacity: 0.55 }}
                          animate={{ scale: 1.42, opacity: 0 }}
                          transition={{ duration: 1.15, repeat: Infinity, ease: 'easeOut' }}
                          className={`absolute w-52 h-52 sm:w-56 sm:h-56 rounded-full pointer-events-none ${
                            isSelfHoldingPtt ? 'bg-[#0066FF]/25' : 'bg-emerald-500/25'
                          }`}
                        />
                        <motion.span
                          initial={{ scale: 0.95, opacity: 0.45 }}
                          animate={{ scale: 1.24, opacity: 0 }}
                          transition={{
                            duration: 1.15,
                            repeat: Infinity,
                            ease: 'easeOut',
                            delay: 0.35,
                          }}
                          className={`absolute w-52 h-52 sm:w-56 sm:h-56 rounded-full pointer-events-none ${
                            isSelfHoldingPtt ? 'bg-[#0066FF]/30' : 'bg-emerald-500/30'
                          }`}
                        />
                      </>
                    )}

                    <button
                      type="button"
                      disabled={walkieStatus === 'error'}
                      onContextMenu={(e) => e.preventDefault()}
                      onPointerDown={(e) => {
                        if (walkieStatus === 'error') return;
                        e.preventDefault();
                        try {
                          e.currentTarget.setPointerCapture(e.pointerId);
                        } catch {
                          // Ignore pointer capture errors
                        }
                        setWalkiePushToTalkActive(true);
                      }}
                      onPointerUp={(e) => {
                        e.preventDefault();
                        setWalkiePushToTalkActive(false);
                      }}
                      onPointerCancel={() => {
                        setWalkiePushToTalkActive(false);
                      }}
                      aria-label="Press and hold to talk"
                      className={`relative z-10 w-52 h-52 sm:w-56 sm:h-56 rounded-full flex flex-col items-center justify-center gap-3 touch-none select-none transition-all duration-150 focus:outline-none ${
                        walkieStatus === 'error'
                          ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                          : isSelfHoldingPtt
                          ? 'bg-[#0066FF] text-white scale-95 shadow-[0_0_0_12px_rgba(0,102,255,0.18),0_20px_45px_rgba(0,102,255,0.38)] cursor-grabbing'
                          : isPartnerHoldingPtt
                          ? 'bg-emerald-500 text-white shadow-[0_0_0_10px_rgba(16,185,129,0.18),0_18px_40px_rgba(16,185,129,0.3)] cursor-pointer'
                          : 'bg-gradient-to-b from-[#1A78FF] to-[#0055D4] hover:from-[#0066FF] hover:to-[#004CC2] text-white shadow-[0_18px_42px_rgba(0,102,255,0.28)] cursor-pointer'
                      }`}
                    >
                      <Mic className={`w-16 h-16 transition-transform ${isSelfHoldingPtt ? 'scale-110' : ''}`} />
                      <span className="text-sm font-extrabold tracking-wider uppercase">
                        {isSelfHoldingPtt
                          ? 'Talking...'
                          : isPartnerHoldingPtt
                          ? 'Listening'
                          : 'Hold to Talk'}
                      </span>
                    </button>
                  </div>

                  {/* Subtle Live Voice Bars */}
                  <div className="mt-9 h-8 flex items-center justify-center gap-1.5">
                    {[18, 30, 22, 34, 26, 32, 20, 28, 16].map((h, idx) => (
                      <motion.span
                        key={idx}
                        animate={
                          isActiveTalk
                            ? { height: [8, h, 10, Math.max(12, h - 6), 8] }
                            : { height: 6 }
                        }
                        transition={
                          isActiveTalk
                            ? {
                                duration: 0.65 + (idx % 3) * 0.14,
                                repeat: Infinity,
                                ease: 'easeInOut',
                              }
                            : { duration: 0.2 }
                        }
                        className={`w-1.5 rounded-full transition-colors ${
                          isSelfHoldingPtt
                            ? 'bg-[#0066FF]'
                            : isPartnerHoldingPtt
                            ? 'bg-emerald-500'
                            : 'bg-blue-200'
                        }`}
                        style={{ height: 6 }}
                      />
                    ))}
                  </div>
                </div>

                {/* Bottom Helper Note */}
                <p className="text-center text-xs font-medium text-[#64748B] px-4 pb-2">
                  Hold the mic button while speaking and release when done. Both users can press and hold for live voice.
                </p>
              </motion.div>
            );
          })()}

          {/* ======================================================
              4TH TAB: CHAT TAB
              First shows the Contacts list; clicking a contact slides in the chat from Right to Left
             ====================================================== */}
          {isMainTabVisible && activeTab === 'chat' && (
            <motion.div
              key="tab-chat-list"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="max-w-2xl mx-auto space-y-4"
            >
              <div className="flex items-center justify-between px-1">
                <div>
                  <h2 className="text-xl font-extrabold text-[#111827]">Chats</h2>
                  <p className="text-xs font-medium text-[#526074]">
                    Select a contact to start messaging
                  </p>
                </div>
                <button
                  type="button"
                  onClick={openAddContactSearchScreen}
                  className="min-h-[42px] px-3.5 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0055D4] text-white text-xs sm:text-sm font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>New Chat</span>
                </button>
              </div>

              <div className="w-full rounded-2xl bg-[#F8FAFF] border border-blue-100 focus-within:border-[#0066FF] focus-within:bg-white px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2.5 transition-colors">
                <Search className="w-4 h-4 text-[#0066FF] shrink-0" />
                <input
                  type="text"
                  value={chatSearchQuery}
                  onChange={(e) => setChatSearchQuery(e.target.value)}
                  placeholder="Search chats or type @username to message anyone..."
                  className="flex-1 min-w-0 bg-transparent text-sm font-semibold text-[#111827] placeholder:text-[#64748B] focus:outline-none"
                />
                {chatSearchQuery && (
                  <button
                    type="button"
                    onClick={() => setChatSearchQuery('')}
                    aria-label="Clear chat search"
                    className="w-6 h-6 rounded-full bg-blue-50 hover:bg-blue-100 text-[#0066FF] flex items-center justify-center shrink-0 cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* Direct Global @username Search Result in Chat Tab (Message anyone even if not saved in contacts!) */}
              {cleanChatSearchQuery.length >= 3 &&
                !filteredChatContactsList.some(
                  (c) => sanitizeUsername(c.username) === cleanChatSearchQuery
                ) && (
                  <div className="space-y-2">
                    {isSearchingChatCloudUser ? (
                      <div className="bg-white rounded-[20px] px-4 py-3.5 border border-blue-100 flex items-center gap-2.5 text-xs font-bold text-[#0066FF]">
                        <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
                        <span>Searching @{cleanChatSearchQuery} on LetsTalk...</span>
                      </div>
                    ) : (
                      chatCloudSearchedUser && (
                        <button
                          type="button"
                          onClick={() => {
                            const directContact: ContactItem = {
                              id: chatCloudSearchedUser.username,
                              name: chatCloudSearchedUser.name,
                              username: chatCloudSearchedUser.username,
                              initial:
                                chatCloudSearchedUser.name.charAt(0).toUpperCase() ||
                                chatCloudSearchedUser.username.charAt(0).toUpperCase() ||
                                'U',
                              avatarColor: chatCloudSearchedUser.avatarColor,
                            };
                            openChatWithContact(directContact);
                          }}
                          className="w-full text-left bg-white hover:bg-[#F8FAFF] rounded-[20px] px-4 py-3.5 border border-blue-200 flex items-center justify-between gap-3 transition-colors cursor-pointer"
                        >
                          <div className="flex items-center gap-3.5 min-w-0">
                            <div className="relative shrink-0">
                              {contactPhotos[chatCloudSearchedUser.username] ? (
                                <img
                                  src={contactPhotos[chatCloudSearchedUser.username]}
                                  alt={chatCloudSearchedUser.name}
                                  referrerPolicy="no-referrer"
                                  className="w-12 h-12 rounded-full object-cover border border-blue-100"
                                />
                              ) : (
                                <div className="w-12 h-12 rounded-full bg-[#0066FF] text-white font-bold text-xl flex items-center justify-center">
                                  {chatCloudSearchedUser.name.charAt(0).toUpperCase() || 'U'}
                                </div>
                              )}
                              {isUsernameOnline(chatCloudSearchedUser.username) && (
                                <span className="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-[#22C55E] border-2 border-white" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-base font-bold text-[#111827] truncate">
                                {chatCloudSearchedUser.name}
                              </div>
                              <div className="text-xs font-mono font-semibold text-[#0066FF] truncate">
                                @{chatCloudSearchedUser.username}
                              </div>
                              <div className="text-xs text-[#64748B] truncate mt-0.5">
                                Tap to start messaging directly
                              </div>
                            </div>
                          </div>
                          <span className="px-3.5 py-2 rounded-xl bg-[#0066FF] text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0">
                            <MessageSquare className="w-3.5 h-3.5" />
                            <span>Message</span>
                          </span>
                        </button>
                      )
                    )}
                  </div>
                )}

              {allChatContactsList.length === 0 && !chatCloudSearchedUser ? (
                <div className="bg-white rounded-[24px] p-10 border border-blue-100 text-center">
                  <div className="w-16 h-16 mx-auto rounded-full bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center">
                    <MessageSquare className="w-8 h-8" />
                  </div>
                  <h3 className="mt-4 text-lg font-extrabold text-[#111827]">
                    No chats yet
                  </h3>
                  <p className="mt-1 text-sm text-[#526074]">
                    Type any @username above to message them directly, or messages from anyone will appear right here.
                  </p>
                </div>
              ) : filteredChatContactsList.length === 0 && !chatCloudSearchedUser && !isSearchingChatCloudUser ? (
                <div className="bg-white rounded-[20px] py-8 px-4 border border-blue-100 text-center text-xs font-semibold text-[#526074]">
                  No chats or users matching &ldquo;{chatSearchQuery}&rdquo;
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredChatContactsList.map((contact) => {
                    const cleanUname = sanitizeUsername(contact.username);
                    const thread = chatThreads[cleanUname] || [];
                    const lastMsg = thread.length > 0 ? thread[thread.length - 1] : null;
                    const cloudPreview = chatRoomPreviews[cleanUname];
                    const previewText = lastMsg
                      ? lastMsg.text || `Shared ${lastMsg.attachmentType || 'attachment'}`
                      : cloudPreview?.text || 'Tap to open chat';
                    const previewTime = formatTimeWithAmPm(
                      lastMsg?.time || cloudPreview?.time || ''
                    );

                    const hasUnread = !!unreadChatUsernames[cleanUname];

                    return (
                      <button
                        key={contact.id}
                        type="button"
                        onClick={() => {
                          playTapSound();
                          clearUnreadChatForUsername(contact.username);
                          setActiveChatContact(contact);
                          setSelectedContact(contact);
                        }}
                        className={`w-full text-left bg-white hover:bg-[#F8FAFF] rounded-[20px] px-4 py-3.5 border flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                          hasUnread
                            ? 'border-red-200 bg-red-50/20'
                            : 'border-blue-100'
                        }`}
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div className="relative shrink-0">
                            {contactPhotos[cleanUname] ? (
                              <img
                                src={contactPhotos[cleanUname]}
                                alt={contact.name}
                                referrerPolicy="no-referrer"
                                className="w-12 h-12 rounded-full object-cover border border-blue-100"
                              />
                            ) : (
                              <div
                                className={`w-12 h-12 rounded-full ${contact.avatarColor} text-white font-bold text-xl flex items-center justify-center`}
                              >
                                {contact.initial}
                              </div>
                            )}
                            {isUsernameOnline(cleanUname) && (
                              <span
                                title="Online"
                                className="absolute bottom-0 right-0 w-3.5 h-3.5 rounded-full bg-[#22C55E] border-2 border-white"
                              />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="text-base font-bold text-[#111827] truncate">
                              {contact.name}
                            </div>
                            <div className="text-xs font-mono font-semibold text-[#0066FF] truncate">
                              {formatUsername(contact.username)}
                            </div>
                            <div
                              className={`text-xs truncate mt-0.5 ${
                                hasUnread
                                  ? 'font-bold text-[#111827]'
                                  : 'text-[#64748B]'
                              }`}
                            >
                              {previewText}
                            </div>
                          </div>
                        </div>

                        <div className="flex flex-col items-end gap-1 shrink-0">
                          {previewTime && (
                            <span
                              className={`text-[11px] font-semibold ${
                                hasUnread ? 'text-red-500' : 'text-[#64748B]'
                              }`}
                            >
                              {previewTime}
                            </span>
                          )}
                          <span className="relative w-9 h-9 rounded-full bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center">
                            <MessageSquare className="w-4 h-4" />
                            {hasUnread && (
                              <span
                                title="New message"
                                className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-red-500 border-2 border-white animate-pulse"
                              />
                            )}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}

              {/* Active Chat Conversation Overlay: Persistent Chat + Swipe-Up Vanish Mode */}
              <AnimatePresence>
                {activeChatContact && (() => {
                  const activeCleanUname = sanitizeUsername(activeChatContact.username);
                  const activePhotoUrl = contactPhotos[activeCleanUname];
                  const visibleMessages = isVanishMode
                    ? vanishMessages
                    : chatThreads[activeCleanUname] || [];
                  const pullRatio = Math.min(vanishPullPx / 62, 1);

                  return (
                    <motion.div
                      key={`chat-room-${activeChatContact.username}`}
                      initial={{ x: '100%' }}
                      animate={{ x: 0 }}
                      exit={{ x: '100%' }}
                      transition={{ type: 'tween', duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                      className={`fixed inset-0 z-50 h-[100dvh] flex flex-col shadow-2xl overflow-hidden transition-colors duration-300 ${
                        isVanishMode ? 'bg-[#0B1120] text-white' : 'bg-white text-[#202124]'
                      }`}
                    >
                      {/* Top App Bar */}
                      <div
                        className={`border-b px-3 py-2.5 flex items-center justify-between gap-2 shrink-0 transition-colors duration-300 ${
                          isVanishMode
                            ? 'bg-[#0F172A] border-slate-800'
                            : 'bg-white border-[#E5E7EB]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          <button
                            type="button"
                            onClick={() => {
                              if (isVanishMode) purgeVanishMessages(true);
                              setIsVanishMode(false);
                              setReplyingToMessage(null);
                              setActiveActionMessage(null);
                              setActiveChatContact(null);
                            }}
                            aria-label="Back to chat contacts"
                            className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                              isVanishMode
                                ? 'text-slate-300 hover:bg-slate-800'
                                : 'text-[#5F6368] hover:bg-slate-100'
                            }`}
                          >
                            <ArrowLeft className="w-6 h-6" strokeWidth={2} />
                          </button>

                          {/* Clickable Partner Profile Button (Telegram / Instagram / WhatsApp style) */}
                          <button
                            type="button"
                            onClick={() => openContactDetail(activeChatContact, 'chat')}
                            title="View profile & contact info"
                            className={`flex items-center gap-3 min-w-0 flex-1 text-left py-1 px-1.5 -ml-1 rounded-2xl transition-colors cursor-pointer ${
                              isVanishMode ? 'hover:bg-slate-800/70' : 'hover:bg-slate-100/80'
                            }`}
                          >
                            <div className="relative shrink-0">
                              {activePhotoUrl ? (
                                <img
                                  src={activePhotoUrl}
                                  alt={activeChatContact.name}
                                  referrerPolicy="no-referrer"
                                  className="w-10 h-10 rounded-full object-cover border border-blue-100"
                                />
                              ) : (
                                <div
                                  className={`w-10 h-10 rounded-full ${activeChatContact.avatarColor} text-white font-bold text-base flex items-center justify-center overflow-hidden`}
                                >
                                  {activeChatContact.initial}
                                </div>
                              )}
                              {isUsernameOnline(activeCleanUname) && (
                                <span
                                  title="Online"
                                  className={`absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#22C55E] border-2 ${
                                    isVanishMode ? 'border-[#0F172A]' : 'border-white'
                                  }`}
                                />
                              )}
                            </div>

                            <div className="min-w-0 flex-1">
                              <div
                                className={`text-[17px] font-bold truncate leading-tight ${
                                  isVanishMode ? 'text-white' : 'text-[#202124]'
                                }`}
                              >
                                {activeChatContact.name}
                              </div>
                              <div className="flex items-center gap-1.5 mt-0.5">
                                {isVanishMode ? (
                                  <>
                                    <EyeOff className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
                                    <span className="text-[12px] font-bold text-indigo-300 truncate">
                                      Vanish Mode • Tap for profile info
                                    </span>
                                  </>
                                ) : isUsernameOnline(activeCleanUname) ? (
                                  <>
                                    <span className="w-2 h-2 rounded-full bg-[#22C55E] shrink-0" />
                                    <span className="text-[12px] text-[#5F6368] truncate">
                                      Online • {formatUsername(activeChatContact.username)}
                                    </span>
                                  </>
                                ) : (
                                  <span className="text-[12px] font-mono text-[#0066FF] truncate">
                                    {formatUsername(activeChatContact.username)} • Tap for info
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {isVanishMode ? (
                            <button
                              type="button"
                              onClick={() => toggleVanishMode(false)}
                              className="px-3 py-1.5 rounded-full bg-indigo-500/20 hover:bg-indigo-500/30 border border-indigo-400/40 text-indigo-200 text-xs font-bold cursor-pointer transition-colors"
                            >
                              Turn off
                            </button>
                          ) : (
                            <>
                              <button
                                type="button"
                                onClick={() => startAudioCall(activeChatContact)}
                                aria-label="Call"
                                className="w-10 h-10 rounded-full hover:bg-slate-100 flex items-center justify-center text-[#5F6368] cursor-pointer"
                              >
                                <Phone className="w-5 h-5" strokeWidth={2} />
                              </button>

                              <button
                                type="button"
                                onClick={() => startVideoCall(activeChatContact)}
                                aria-label="Video Call"
                                className="relative w-10 h-10 rounded-full hover:bg-slate-100 flex items-center justify-center text-[#5F6368] cursor-pointer"
                              >
                                <Video className="w-5 h-5" strokeWidth={2} />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Messages Conversation Area (Swipe UP from bottom to toggle Vanish Mode) */}
                      <div
                        ref={chatScrollRef}
                        onTouchStart={(e) => {
                          const el = chatScrollRef.current;
                          if (!el) return;
                          const nearBottom =
                            el.scrollHeight - el.scrollTop - el.clientHeight <= 40;
                          if (nearBottom) {
                            chatSwipeStartYRef.current = e.touches[0].clientY;
                          } else {
                            chatSwipeStartYRef.current = null;
                          }
                        }}
                        onTouchMove={(e) => {
                          if (chatSwipeStartYRef.current === null) return;
                          const dy = chatSwipeStartYRef.current - e.touches[0].clientY;
                          if (dy > 8) {
                            setVanishPullPx(Math.min(dy, 100));
                          } else if (dy < 0) {
                            setVanishPullPx(0);
                          }
                        }}
                        onTouchEnd={() => {
                          if (vanishPullPx >= 62) {
                            void toggleVanishMode(!isVanishMode);
                          } else {
                            setVanishPullPx(0);
                          }
                          chatSwipeStartYRef.current = null;
                        }}
                        onTouchCancel={() => {
                          setVanishPullPx(0);
                          chatSwipeStartYRef.current = null;
                        }}
                        className={`flex-1 overflow-y-auto px-4 pt-5 pb-3 flex flex-col max-w-2xl w-full mx-auto transition-colors duration-300 ${
                          isVanishMode ? 'bg-[#0B1120]' : 'bg-white'
                        }`}
                      >
                        <div className="mt-auto space-y-3">
                          {/* Mode / Date Header Pill */}
                          <div className="flex justify-center my-1">
                            {isVanishMode ? (
                              <div className="text-center space-y-1.5 py-3 px-4 rounded-2xl bg-indigo-950/60 border border-indigo-500/30 max-w-xs">
                                <div className="inline-flex items-center gap-1.5 text-indigo-300 text-xs font-extrabold uppercase tracking-wider">
                                  <EyeOff className="w-4 h-4" />
                                  <span>Vanish Mode Active</span>
                                </div>
                                <p className="text-[11px] leading-relaxed text-slate-300">
                                  Temporary chat. Messages are never saved and auto-delete when you leave or swipe up again.
                                </p>
                              </div>
                            ) : (
                              <span className="px-3.5 py-1 rounded-full bg-[#7A8086] text-white text-[12px] font-semibold">
                                Encrypted Chat • Swipe right on a message to reply, hold for options
                              </span>
                            )}
                          </div>

                          {/* Dynamic Messages for Normal OR Vanish (Temporary) Mode */}
                          {visibleMessages.length === 0 ? (
                            <div className="py-6 text-center space-y-1">
                              <p
                                className={`text-sm font-semibold ${
                                  isVanishMode ? 'text-slate-200' : 'text-[#5F6368]'
                                }`}
                              >
                                {isVanishMode
                                  ? `Send a disappearing message to ${activeChatContact.name}`
                                  : `Start a conversation with ${activeChatContact.name}`}
                              </p>
                              <p
                                className={`text-xs ${
                                  isVanishMode ? 'text-slate-400' : 'text-[#80868B]'
                                }`}
                              >
                                {isVanishMode
                                  ? 'Everything sent here disappears automatically when closed'
                                  : 'Swipe right on any message to reply • Hold any message to react or delete'}
                              </p>
                            </div>
                          ) : (
                            visibleMessages.map((msg) => {
                              const isSwipingThis = swipingMsgId === msg.id && swipeOffsetPx > 0;
                              const hasReactions = !!(msg.myReaction || msg.theirReaction);
                              const displayTime = formatTimeWithAmPm(msg.time);

                              return (
                                <div
                                  key={msg.id}
                                  onContextMenu={(e) => {
                                    e.preventDefault();
                                    if (msgLongPressTimerRef.current) {
                                      window.clearTimeout(msgLongPressTimerRef.current);
                                      msgLongPressTimerRef.current = null;
                                    }
                                    setActiveActionMessage(msg);
                                  }}
                                  onTouchStart={(e) => {
                                    const touch = e.touches[0];
                                    if (!touch) return;
                                    msgTouchRef.current = {
                                      id: msg.id,
                                      msg,
                                      startX: touch.clientX,
                                      startY: touch.clientY,
                                      moved: false,
                                      swiping: false,
                                      lastDx: 0,
                                    };
                                    if (msgLongPressTimerRef.current) {
                                      window.clearTimeout(msgLongPressTimerRef.current);
                                    }
                                    msgLongPressTimerRef.current = window.setTimeout(() => {
                                      if (msgTouchRef.current && !msgTouchRef.current.moved) {
                                        setSwipingMsgId(null);
                                        setSwipeOffsetPx(0);
                                        setActiveActionMessage(msg);
                                        msgTouchRef.current = null;
                                      }
                                    }, 420);
                                  }}
                                  onTouchMove={(e) => {
                                    const st = msgTouchRef.current;
                                    if (!st || st.id !== msg.id) return;
                                    const touch = e.touches[0];
                                    if (!touch) return;
                                    const dx = touch.clientX - st.startX;
                                    const dy = touch.clientY - st.startY;
                                    if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
                                      st.moved = true;
                                      if (msgLongPressTimerRef.current) {
                                        window.clearTimeout(msgLongPressTimerRef.current);
                                        msgLongPressTimerRef.current = null;
                                      }
                                    }
                                    // Swipe right to reply (WhatsApp / Instagram gesture)
                                    if (dx > 12 && Math.abs(dx) > Math.abs(dy) * 1.2) {
                                      st.swiping = true;
                                      st.lastDx = Math.min(dx, 72);
                                      setSwipingMsgId(msg.id);
                                      setSwipeOffsetPx(st.lastDx);
                                    } else if (st.swiping && dx <= 6) {
                                      st.lastDx = 0;
                                      setSwipeOffsetPx(0);
                                    }
                                  }}
                                  onTouchEnd={() => {
                                    if (msgLongPressTimerRef.current) {
                                      window.clearTimeout(msgLongPressTimerRef.current);
                                      msgLongPressTimerRef.current = null;
                                    }
                                    const st = msgTouchRef.current;
                                    if (st && st.id === msg.id && st.swiping && st.lastDx >= 42) {
                                      setReplyingToMessage(msg);
                                      window.setTimeout(() => {
                                        chatTextareaRef.current?.focus();
                                      }, 60);
                                    }
                                    msgTouchRef.current = null;
                                    setSwipingMsgId(null);
                                    setSwipeOffsetPx(0);
                                  }}
                                  onTouchCancel={() => {
                                    if (msgLongPressTimerRef.current) {
                                      window.clearTimeout(msgLongPressTimerRef.current);
                                      msgLongPressTimerRef.current = null;
                                    }
                                    msgTouchRef.current = null;
                                    setSwipingMsgId(null);
                                    setSwipeOffsetPx(0);
                                  }}
                                  onMouseDown={() => {
                                    if (msgLongPressTimerRef.current) {
                                      window.clearTimeout(msgLongPressTimerRef.current);
                                    }
                                    msgLongPressTimerRef.current = window.setTimeout(() => {
                                      setActiveActionMessage(msg);
                                    }, 480);
                                  }}
                                  onMouseUp={() => {
                                    if (msgLongPressTimerRef.current) {
                                      window.clearTimeout(msgLongPressTimerRef.current);
                                      msgLongPressTimerRef.current = null;
                                    }
                                  }}
                                  onMouseLeave={() => {
                                    if (msgLongPressTimerRef.current) {
                                      window.clearTimeout(msgLongPressTimerRef.current);
                                      msgLongPressTimerRef.current = null;
                                    }
                                  }}
                                  className={`relative flex flex-col ${
                                    msg.sender === 'me' ? 'items-end' : 'items-start'
                                  } space-y-1 select-none`}
                                >
                                  {/* Swipe-Right Reply Indicator Icon */}
                                  {isSwipingThis && (
                                    <div
                                      className="absolute left-1 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center shadow-xs pointer-events-none"
                                      style={{
                                        opacity: Math.min(swipeOffsetPx / 42, 1),
                                        transform: `translateY(-50%) scale(${Math.min(
                                          0.75 + swipeOffsetPx / 120,
                                          1.08
                                        )})`,
                                      }}
                                    >
                                      <Reply className="w-4 h-4" />
                                    </div>
                                  )}

                                  <div
                                    className="flex items-center gap-1.5 max-w-[85%] relative"
                                    style={{
                                      transform: isSwipingThis
                                        ? `translateX(${swipeOffsetPx}px)`
                                        : 'translateX(0px)',
                                      transition: isSwipingThis
                                        ? 'none'
                                        : 'transform 0.18s cubic-bezier(0.2, 0.9, 0.3, 1)',
                                    }}
                                  >
                                    <div
                                      className={`relative px-4 py-2.5 rounded-[22px] text-[16px] leading-snug break-words cursor-pointer ${
                                        isVanishMode
                                          ? msg.sender === 'me'
                                            ? 'bg-indigo-600 text-white'
                                            : 'bg-slate-800 text-slate-100 border border-slate-700'
                                          : msg.sender === 'me'
                                          ? 'bg-[#E8F0FE] text-[#174EA6]'
                                          : 'bg-[#F1F3F4] text-[#202124]'
                                      }`}
                                    >
                                      {/* Quoted Reply Header inside Message Bubble */}
                                      {msg.replyTo && (
                                        <div
                                          className={`mb-2 px-3 py-1.5 rounded-xl border-l-[3.5px] text-xs ${
                                            isVanishMode
                                              ? 'bg-black/25 border-indigo-300 text-slate-200'
                                              : msg.sender === 'me'
                                              ? 'bg-white/75 border-[#0066FF] text-[#1E3A8A]'
                                              : 'bg-white/85 border-[#0066FF] text-[#334155]'
                                          }`}
                                        >
                                          <div className="font-extrabold text-[11px] text-[#0066FF] truncate">
                                            {msg.replyTo.senderName}
                                          </div>
                                          <div className="truncate opacity-85 mt-0.5">
                                            {msg.replyTo.text}
                                          </div>
                                        </div>
                                      )}

                                      {msg.attachmentUrl && msg.attachmentType === 'image' && (
                                        <img
                                          src={msg.attachmentUrl}
                                          alt={msg.attachmentName || 'Shared photo'}
                                          className="rounded-2xl max-h-60 w-auto object-cover mb-1.5"
                                        />
                                      )}
                                      {msg.attachmentUrl && msg.attachmentType === 'video' && (
                                        <video
                                          src={msg.attachmentUrl}
                                          controls
                                          className="rounded-2xl max-h-60 w-auto mb-1.5"
                                        />
                                      )}
                                      {msg.attachmentUrl && msg.attachmentType === 'file' && (
                                        <a
                                          href={msg.attachmentUrl}
                                          download={msg.attachmentName}
                                          className="flex items-center gap-2 font-semibold underline"
                                        >
                                          <Paperclip className="w-4 h-4 shrink-0" />
                                          <span className="truncate max-w-[200px]">
                                            {msg.attachmentName}
                                          </span>
                                        </a>
                                      )}
                                      {msg.text && <div>{msg.text}</div>}

                                      {/* Floating Emoji Reaction Pill Badge */}
                                      {hasReactions && (
                                        <button
                                          type="button"
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            setActiveActionMessage(msg);
                                          }}
                                          className={`mt-1.5 inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs shadow-xs border ${
                                            isVanishMode
                                              ? 'bg-slate-900 border-slate-700 text-white'
                                              : 'bg-white border-blue-100 text-[#111827]'
                                          }`}
                                        >
                                          {msg.myReaction && <span>{msg.myReaction}</span>}
                                          {msg.theirReaction && <span>{msg.theirReaction}</span>}
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  <div
                                    className={`flex items-center gap-1 text-[11px] px-1 ${
                                      isVanishMode ? 'text-slate-400' : 'text-[#5F6368]'
                                    }`}
                                  >
                                    {msg.sender === 'me' && (
                                      <CheckCheck
                                        className={`w-3.5 h-3.5 ${
                                          isVanishMode ? 'text-indigo-400' : 'text-[#0066FF]'
                                        }`}
                                        strokeWidth={2}
                                      />
                                    )}
                                    <span>
                                      {isVanishMode
                                        ? `Temporary • ${displayTime}`
                                        : msg.sender === 'me'
                                        ? `Sent • ${displayTime}`
                                        : displayTime}
                                    </span>
                                  </div>
                                </div>
                              );
                            })
                          )}

                          {/* Bottom Swipe-Up Pull Indicator for Vanish Mode */}
                          <div
                            className="pt-4 pb-1 flex flex-col items-center justify-center select-none"
                            style={{
                              transform: `translateY(${-Math.min(vanishPullPx * 0.35, 22)}px)`,
                              transition: vanishPullPx === 0 ? 'transform 0.2s ease' : 'none',
                            }}
                          >
                            <button
                              type="button"
                              onClick={() => toggleVanishMode(!isVanishMode)}
                              className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold transition-colors cursor-pointer ${
                                pullRatio >= 1
                                  ? 'bg-indigo-600 text-white'
                                  : isVanishMode
                                  ? 'text-indigo-300 hover:bg-slate-800/80'
                                  : 'text-[#80868B] hover:bg-slate-100'
                              }`}
                            >
                              <ChevronUp
                                className={`w-3.5 h-3.5 transition-transform ${
                                  pullRatio > 0.2 ? '-translate-y-0.5' : ''
                                }`}
                              />
                              <span>
                                {pullRatio >= 1
                                  ? isVanishMode
                                    ? 'Release to turn off Vanish Mode'
                                    : 'Release for Vanish Mode'
                                  : isVanishMode
                                  ? 'Swipe up to turn off Vanish Mode'
                                  : 'Swipe up for Vanish Mode'}
                              </span>
                            </button>
                            {vanishPullPx > 8 && (
                              <div className="mt-1.5 w-24 h-1 rounded-full bg-slate-200/30 overflow-hidden">
                                <div
                                  className="h-full bg-indigo-500 rounded-full transition-all"
                                  style={{ width: `${Math.round(pullRatio * 100)}%` }}
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      </div>

                      {/* Compact Single-Row Bottom Composer Area (with WhatsApp/Instagram Reply Preview Bar) */}
                      <div
                        className={`border-t px-2.5 py-2 shrink-0 max-w-2xl w-full mx-auto transition-colors duration-300 ${
                          isVanishMode
                            ? 'bg-[#0F172A] border-slate-800'
                            : 'bg-white border-[#E5E7EB]'
                        }`}
                      >
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept="image/*,video/*,*/*"
                          onChange={handleFileShareChange}
                          className="hidden"
                        />

                        {/* Active Reply Banner above Chat Input Box */}
                        {replyingToMessage && (
                          <div
                            className={`mb-2 px-3.5 py-2 rounded-2xl border-l-4 border-[#0066FF] flex items-center justify-between gap-2 ${
                              isVanishMode
                                ? 'bg-slate-800/90 text-slate-100'
                                : 'bg-[#F0F6FF] text-[#111827]'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#0066FF]">
                                <Reply className="w-3.5 h-3.5 shrink-0" />
                                <span className="truncate">
                                  Replying to{' '}
                                  {replyingToMessage.sender === 'me'
                                    ? 'Yourself'
                                    : activeChatContact.name}
                                </span>
                              </div>
                              <p
                                className={`text-xs truncate mt-0.5 ${
                                  isVanishMode ? 'text-slate-300' : 'text-[#475569]'
                                }`}
                              >
                                {replyingToMessage.text ||
                                  `Shared ${replyingToMessage.attachmentType || 'attachment'}`}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => setReplyingToMessage(null)}
                              aria-label="Cancel reply"
                              className="w-7 h-7 rounded-full hover:bg-black/10 flex items-center justify-center shrink-0 cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                            </button>
                          </div>
                        )}

                        <div className="flex items-end gap-2">
                          {/* Left: Attach File / Image / Video */}
                          <button
                            type="button"
                            onClick={() => fileInputRef.current?.click()}
                            aria-label="Share file, image, or video"
                            className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                              isVanishMode
                                ? 'text-slate-300 hover:bg-slate-800 hover:text-white'
                                : 'text-[#5F6368] hover:bg-slate-100 hover:text-[#202124]'
                            }`}
                          >
                            <Paperclip className="w-5 h-5" strokeWidth={2} />
                          </button>

                          {/* Middle: Single-row auto-growing message box between Attach and Send */}
                          <div
                            className={`flex-1 min-w-0 rounded-[22px] px-3.5 py-2 flex items-center transition-colors ${
                              isVanishMode
                                ? 'bg-slate-800/90 focus-within:bg-slate-800 border border-indigo-500/30'
                                : 'bg-[#F4F6F9] focus-within:bg-[#EEF2F7]'
                            }`}
                          >
                            <textarea
                              ref={chatTextareaRef}
                              rows={1}
                              value={chatInputText}
                              onChange={(e) => {
                                setChatInputText(e.target.value);
                                e.target.style.height = 'auto';
                                e.target.style.height = `${Math.min(e.target.scrollHeight, 108)}px`;
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter' && !e.shiftKey) {
                                  e.preventDefault();
                                  void handleSendChatMessage();
                                  e.currentTarget.style.height = 'auto';
                                }
                              }}
                              placeholder={
                                replyingToMessage
                                  ? 'Write a reply...'
                                  : isVanishMode
                                  ? 'Temporary message...'
                                  : 'Send message'
                              }
                              autoComplete="off"
                              autoCorrect="on"
                              spellCheck={true}
                              enterKeyHint="send"
                              inputMode="text"
                              data-lpignore="true"
                              data-1p-ignore="true"
                              data-form-type="other"
                              className={`w-full bg-transparent text-[16px] leading-[22px] focus:outline-none resize-none max-h-[108px] overflow-y-auto ${
                                isVanishMode
                                  ? 'text-white placeholder:text-slate-400'
                                  : 'text-[#202124] placeholder:text-[#80868B]'
                              }`}
                            />
                          </div>

                          {/* Right: Circular Send Button */}
                          <button
                            type="button"
                            onClick={() => void handleSendChatMessage()}
                            aria-label="Send message"
                            className={`w-10 h-10 rounded-full active:scale-95 text-white flex items-center justify-center shrink-0 shadow-xs transition-all cursor-pointer ${
                              isVanishMode
                                ? 'bg-indigo-600 hover:bg-indigo-500'
                                : 'bg-[#1E8E3E] hover:bg-[#188038]'
                            }`}
                          >
                            <svg
                              width="18"
                              height="18"
                              viewBox="0 0 24 24"
                              fill="currentColor"
                              aria-hidden="true"
                              className="translate-x-0.5"
                            >
                              <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
                            </svg>
                          </button>
                        </div>
                      </div>

                      {/* Instagram / WhatsApp Style Long-Press Message Action & Reaction Menu */}
                      <AnimatePresence>
                        {activeActionMessage && (
                          <motion.div
                            key="msg-action-sheet"
                            initial={{ opacity: 0 }}
                            animate={{ opacity: 1 }}
                            exit={{ opacity: 0 }}
                            onClick={() => setActiveActionMessage(null)}
                            className="fixed inset-0 z-[70] bg-slate-900/55 backdrop-blur-xs flex flex-col items-center justify-center p-4"
                          >
                            <motion.div
                              initial={{ scale: 0.92, y: 12 }}
                              animate={{ scale: 1, y: 0 }}
                              exit={{ scale: 0.92, y: 12 }}
                              transition={{ duration: 0.16 }}
                              onClick={(e) => e.stopPropagation()}
                              className="w-full max-w-xs space-y-3"
                            >
                              {/* 1. Emoji Reaction Bar */}
                              <div className="bg-white rounded-full px-3 py-2 shadow-xl border border-blue-100 flex items-center justify-around gap-1">
                                {['❤️', '😂', '😮', '😢', '😡', '👍'].map((emoji) => {
                                  const isSelected = activeActionMessage.myReaction === emoji;
                                  return (
                                    <button
                                      key={emoji}
                                      type="button"
                                      onClick={() =>
                                        void handleReactToChatMessage(activeActionMessage, emoji)
                                      }
                                      className={`w-10 h-10 rounded-full text-xl flex items-center justify-center transition-transform active:scale-125 cursor-pointer ${
                                        isSelected
                                          ? 'bg-[#EBF3FF] ring-2 ring-[#0066FF] scale-110'
                                          : 'hover:bg-slate-100'
                                      }`}
                                    >
                                      {emoji}
                                    </button>
                                  );
                                })}
                              </div>

                              {/* 2. Selected Message Preview */}
                              <div className="bg-white/95 rounded-2xl px-4 py-3 shadow-md border border-blue-100">
                                <div className="text-[11px] font-extrabold text-[#0066FF]">
                                  {activeActionMessage.sender === 'me'
                                    ? 'You'
                                    : activeChatContact.name}{' '}
                                  • {formatTimeWithAmPm(activeActionMessage.time)}
                                </div>
                                <div className="text-sm font-medium text-[#111827] line-clamp-3 mt-0.5 break-words">
                                  {activeActionMessage.text ||
                                    `Shared ${activeActionMessage.attachmentType || 'attachment'}`}
                                </div>
                              </div>

                              {/* 3. Action Buttons List */}
                              <div className="bg-white rounded-2xl shadow-xl border border-blue-100 divide-y divide-slate-100 overflow-hidden text-sm font-bold text-[#111827]">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReplyingToMessage(activeActionMessage);
                                    setActiveActionMessage(null);
                                    window.setTimeout(() => {
                                      chatTextareaRef.current?.focus();
                                    }, 60);
                                  }}
                                  className="w-full px-4 py-3.5 text-left hover:bg-blue-50 flex items-center justify-between cursor-pointer"
                                >
                                  <span>Reply</span>
                                  <Reply className="w-4 h-4 text-[#0066FF]" />
                                </button>

                                {activeActionMessage.text && (
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      await copyTextToClipboard(activeActionMessage.text);
                                      setActiveActionMessage(null);
                                    }}
                                    className="w-full px-4 py-3.5 text-left hover:bg-blue-50 flex items-center justify-between cursor-pointer"
                                  >
                                    <span>Copy Message</span>
                                    <Copy className="w-4 h-4 text-[#0066FF]" />
                                  </button>
                                )}

                                <button
                                  type="button"
                                  onClick={() => handleDeleteChatMessageForMe(activeActionMessage)}
                                  className="w-full px-4 py-3.5 text-left hover:bg-slate-50 text-[#475569] flex items-center justify-between cursor-pointer"
                                >
                                  <span>Remove (Delete for Me)</span>
                                  <Trash2 className="w-4 h-4 text-[#64748B]" />
                                </button>

                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleDeleteChatMessageBothSides(activeActionMessage)
                                  }
                                  className="w-full px-4 py-3.5 text-left hover:bg-rose-50 text-rose-600 flex items-center justify-between cursor-pointer"
                                >
                                  <span>Delete Both Sides (Unsend)</span>
                                  <Trash2 className="w-4 h-4 text-rose-600" />
                                </button>
                              </div>
                            </motion.div>
                          </motion.div>
                        )}
                      </AnimatePresence>
                    </motion.div>
                  );
                })()}
              </AnimatePresence>
            </motion.div>
          )}

          {/* ======================================================
              DEDICATED ADD CONTACT & @USERNAME SEARCH INTERFACE
              Opens when clicking "Add Contact" on Home or Contacts
             ====================================================== */}
          {activeScreen === 'add-contact' && (
            <motion.div
              key="screen-add-contact"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="max-w-2xl mx-auto space-y-4"
            >
              {/* Top Header Bar with Back Button */}
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => setActiveScreen('main')}
                    className="min-w-[44px] min-h-[44px] rounded-xl bg-white border border-blue-100 hover:bg-blue-50 flex items-center justify-center text-[#0066FF] cursor-pointer"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <div>
                    <h2 className="text-xl font-extrabold text-[#111827]">
                      Search &amp; Add Contact
                    </h2>
                    <p className="text-xs font-medium text-[#526074]">
                      Search any @username and add them to call, message, or video call
                    </p>
                  </div>
                </div>
              </div>

              {/* @username Live Search Box */}
              <div className="bg-white rounded-[24px] p-4 border border-blue-100 space-y-3">
                <label className="block text-xs font-bold text-[#4B5563]">
                  Search by @username
                </label>
                <div className="px-4 py-3 rounded-2xl bg-[#F5F9FF] border border-blue-200 focus-within:border-[#0066FF] focus-within:bg-white flex items-center gap-2.5 min-h-[54px] transition-colors">
                  <AtSign className="w-5 h-5 text-[#0066FF] shrink-0" />
                  <input
                    type="text"
                    value={addContactSearchQuery}
                    onChange={(e) => setAddContactSearchQuery(sanitizeUsername(e.target.value))}
                    placeholder="Enter exact @username created by a user..."
                    autoFocus
                    className="flex-1 min-w-0 bg-transparent text-base sm:text-lg font-extrabold font-mono text-[#111827] placeholder:text-slate-400 placeholder:font-sans placeholder:text-sm placeholder:font-semibold focus:outline-none"
                  />
                  {addContactSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setAddContactSearchQuery('')}
                      className="w-7 h-7 rounded-full bg-white hover:bg-blue-50 text-slate-400 flex items-center justify-center cursor-pointer"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  )}
                </div>

                {/* Optional Contact Nickname / Display Name field when a real user is found */}
                {cloudSearchedUser && (
                  <div className="flex items-center gap-2 pt-1">
                    <User className="w-4 h-4 text-[#0066FF] shrink-0" />
                    <input
                      type="text"
                      value={customDisplayNameInput}
                      onChange={(e) => setCustomDisplayNameInput(e.target.value)}
                      placeholder={`Optional nickname for @${cleanAddQuery} (default: ${cloudSearchedUser.name})`}
                      className="flex-1 min-w-0 text-xs font-semibold text-[#111827] bg-[#F8FAFF] border border-blue-100 rounded-xl px-3 py-2 focus:outline-none focus:border-[#0066FF]"
                    />
                  </div>
                )}

                {isSearchingCloudUser && (
                  <div className="flex items-center gap-2 text-xs font-bold text-[#0066FF] px-1">
                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    <span>Searching @{cleanAddQuery} on LetsTalk...</span>
                  </div>
                )}
              </div>

              {/* Search Results List: Only shows real user-created @usernames from Firebase */}
              <div className="space-y-2.5">
                {!cleanAddQuery || cleanAddQuery.length < 3 ? (
                  <div className="bg-white rounded-[22px] p-8 border border-blue-100 text-center space-y-2">
                    <div className="w-12 h-12 mx-auto rounded-full bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center">
                      <Search className="w-6 h-6" />
                    </div>
                    <div className="text-sm font-extrabold text-[#111827]">
                      Search Real LetsTalk Users
                    </div>
                    <p className="text-xs text-[#526074]">
                      Type at least 3 characters of a @username created by a LetsTalk user.
                    </p>
                  </div>
                ) : !isSearchingCloudUser && directoryMatches.length === 0 ? (
                  <div className="bg-white rounded-[22px] p-8 border border-blue-100 text-center space-y-2">
                    <div className="w-12 h-12 mx-auto rounded-full bg-rose-50 text-rose-600 flex items-center justify-center">
                      <AlertCircle className="w-6 h-6" />
                    </div>
                    <div className="text-sm font-extrabold text-[#111827]">
                      No user found with @{cleanAddQuery}
                    </div>
                    <p className="text-xs text-[#526074]">
                      Only @usernames manually created by real users on LetsTalk appear here.
                    </p>
                  </div>
                ) : (
                  directoryMatches.map((dirUser) => {
                    const isAlreadySaved = existingContactUsernamesSet.has(dirUser.username);
                    const savedContactObj: ContactItem =
                      contacts.find((c) => sanitizeUsername(c.username) === dirUser.username) || {
                        id: dirUser.username,
                        name: dirUser.name,
                        username: dirUser.username,
                        initial: dirUser.name.charAt(0).toUpperCase() || 'U',
                        avatarColor: dirUser.avatarColor,
                      };

                    return (
                      <div
                        key={dirUser.username}
                        className="bg-white rounded-[22px] p-4 border border-blue-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div
                            className={`w-12 h-12 rounded-full ${dirUser.avatarColor} text-white font-bold text-xl flex items-center justify-center shrink-0`}
                          >
                            {dirUser.name.charAt(0).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="text-base font-extrabold text-[#111827] truncate">
                              {isAlreadySaved ? savedContactObj.name : dirUser.name}
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="text-xs font-mono font-bold text-[#0066FF] truncate">
                                {formatUsername(dirUser.username)}
                              </span>
                              {isAlreadySaved && (
                                <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-700 text-[10px] font-bold border border-emerald-200">
                                  In Contacts
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap sm:flex-nowrap shrink-0">
                          {!isAlreadySaved ? (
                            <>
                              <button
                                type="button"
                                onClick={() => handleAddContactFromSearch(dirUser)}
                                className="flex-1 sm:flex-initial min-h-[40px] px-3.5 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0055D4] text-white text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                              >
                                <UserPlus className="w-4 h-4" />
                                <span>Add Contact</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => openChatWithContact(savedContactObj)}
                                title="Message without saving"
                                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F5F9FF] hover:bg-[#EBF3FF] border border-blue-200 text-[#0066FF] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                              >
                                <MessageSquare className="w-4 h-4" />
                                <span>Message</span>
                              </button>
                            </>
                          ) : (
                            <>
                              <span className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-extrabold flex items-center gap-1">
                                <Check className="w-3.5 h-3.5" />
                                <span>Added</span>
                              </span>

                              <button
                                type="button"
                                onClick={() => openChatWithContact(savedContactObj)}
                                title="Message"
                                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#F5F9FF] hover:bg-[#EBF3FF] text-[#0066FF] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                              >
                                <MessageSquare className="w-4 h-4" />
                                <span>Message</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => startAudioCall(savedContactObj)}
                                title="Audio Call"
                                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#E0F2FE] hover:bg-[#BAE6FD] text-[#0284C7] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                              >
                                <Phone className="w-4 h-4 fill-[#0284C7]" />
                                <span>Call</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => startVideoCall(savedContactObj)}
                                title="Video Call"
                                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-[#EBF3FF] hover:bg-[#D7E8FF] text-[#0066FF] text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                              >
                                <Video className="w-4 h-4 fill-[#0066FF]" />
                                <span>Video</span>
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </motion.div>
          )}

          {/* ======================================================
              SETTINGS SCREEN
             ====================================================== */}
          {activeScreen === 'settings' && (
            <motion.div
              key="screen-settings"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="max-w-xl mx-auto space-y-4"
            >
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveScreen('main')}
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-white border border-blue-100 hover:bg-blue-50 flex items-center justify-center text-[#0066FF] cursor-pointer"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <h2 className="text-xl font-extrabold text-[#111827]">Settings</h2>
              </div>

              <div className="bg-white rounded-[24px] divide-y divide-blue-50 border border-blue-100 overflow-hidden">
                {/* Ringtone Selector Option */}
                <div>
                  <button
                    type="button"
                    onClick={() => {
                      playTapSound();
                      setIsRingtonePickerOpen((prev) => {
                        if (prev) stopRingtonePreview();
                        return !prev;
                      });
                    }}
                    className="w-full p-4 hover:bg-[#F8FAFF] flex items-center justify-between gap-4 text-left transition-colors cursor-pointer"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center shrink-0">
                        <Music className="w-5 h-5" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-sm text-[#111827]">Ringtone</div>
                        <div className="text-xs text-slate-500 truncate">
                          {(RINGTONE_OPTIONS.find((r) => r.id === selectedRingtoneId) || RINGTONE_OPTIONS[0]).name}
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-xs font-bold text-[#0066FF]">
                        {isRingtonePickerOpen ? 'Done' : 'Change'}
                      </span>
                      <ChevronRight
                        className={`w-4 h-4 text-slate-400 transition-transform duration-200 ${
                          isRingtonePickerOpen ? 'rotate-90 text-[#0066FF]' : ''
                        }`}
                      />
                    </div>
                  </button>

                  <AnimatePresence initial={false}>
                    {isRingtonePickerOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                        className="overflow-hidden border-t border-blue-50 bg-[#F8FBFF]"
                      >
                        <div className="p-3 space-y-2">
                          {RINGTONE_OPTIONS.map((option) => {
                            const isSelected = selectedRingtoneId === option.id;
                            const isPlaying = previewingRingtoneId === option.id;
                            return (
                              <div
                                key={option.id}
                                className={`rounded-2xl border px-3.5 py-3 flex items-center justify-between gap-3 transition-colors ${
                                  isSelected
                                    ? 'bg-white border-[#0066FF] shadow-xs'
                                    : 'bg-white/80 border-blue-100 hover:bg-white'
                                }`}
                              >
                                <button
                                  type="button"
                                  onClick={() => handleSelectRingtone(option.id)}
                                  className="flex-1 flex items-center gap-3 min-w-0 text-left cursor-pointer"
                                >
                                  <span
                                    className={`w-5 h-5 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                                      isSelected
                                        ? 'border-[#0066FF] bg-[#0066FF] text-white'
                                        : 'border-slate-300 bg-white'
                                    }`}
                                  >
                                    {isSelected && <Check className="w-3 h-3" strokeWidth={3} />}
                                  </span>
                                  <div className="min-w-0">
                                    <div className="flex items-center gap-2 min-w-0">
                                      <span className="text-sm font-bold text-[#111827] truncate">
                                        {option.name}
                                      </span>
                                      {option.isDefault && (
                                        <span className="px-1.5 py-0.5 rounded-md bg-[#EBF3FF] text-[#0066FF] text-[10px] font-extrabold shrink-0">
                                          Default
                                        </span>
                                      )}
                                    </div>
                                    <div className="text-xs text-[#64748B] truncate">
                                      {option.subtitle}
                                    </div>
                                  </div>
                                </button>

                                <button
                                  type="button"
                                  onClick={() => toggleRingtonePreview(option.id)}
                                  aria-label={isPlaying ? `Stop ${option.name}` : `Preview ${option.name}`}
                                  title={isPlaying ? 'Stop preview' : 'Play preview'}
                                  className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-colors cursor-pointer ${
                                    isPlaying
                                      ? 'bg-[#0066FF] text-white'
                                      : 'bg-[#EBF3FF] hover:bg-[#D7E8FF] text-[#0066FF]'
                                  }`}
                                >
                                  {isPlaying ? (
                                    <Square className="w-3.5 h-3.5 fill-current" />
                                  ) : (
                                    <Play className="w-4 h-4 fill-current ml-0.5" />
                                  )}
                                </button>
                              </div>
                            );
                          })}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center">
                      <Headphones className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-bold text-sm text-[#111827]">HD Voice Quality</div>
                      <div className="text-xs text-slate-500">Studio audio &amp; noise cancellation</div>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-[#0066FF]">Active</span>
                </div>

                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center">
                      <Globe className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-bold text-sm text-[#111827]">Firewall Shield</div>
                      <div className="text-xs text-slate-500">Port 443 encrypted calling</div>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-[#0066FF]">Auto</span>
                </div>

                <div className="p-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center">
                      <Lock className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-bold text-sm text-[#111827]">
                        LetsTalk @username Registry
                      </div>
                      <div className="text-xs text-slate-500">
                        {takenUsernames.length} usernames locked against duplicates
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-emerald-600">Synced</span>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setActiveScreen('privacy-policy');
                  }}
                  className="w-full p-4 hover:bg-[#F8FAFF] flex items-center justify-between gap-4 text-left transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3.5">
                    <div className="w-10 h-10 rounded-xl bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center shrink-0">
                      <FileText className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="font-bold text-sm text-[#111827]">Privacy Policy</div>
                      <div className="text-xs text-slate-500">
                        How LetsTalk protects your account, calls &amp; data
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
                </button>
              </div>

              {isGoogleConnected ? (
                <button
                  type="button"
                  onClick={() => setShowLogoutConfirmModal(true)}
                  className="w-full min-h-[52px] px-5 py-3 rounded-2xl bg-white hover:bg-rose-50 border border-rose-200 text-rose-600 font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Log Out</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setActiveScreen('main');
                    setActiveTab('profile');
                  }}
                  className="w-full min-h-[52px] px-5 py-3 rounded-2xl bg-[#0066FF] hover:bg-[#0055D4] text-white font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
                >
                  <User className="w-4 h-4" />
                  <span>Open Profile to Sign In</span>
                </button>
              )}
            </motion.div>
          )}

          {/* ======================================================
              BLOCKED CONTACTS SCREEN (OPENED FROM PROFILE)
             ====================================================== */}
          {activeScreen === 'blocked-contacts' && (
            <motion.div
              key="screen-blocked-contacts"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="max-w-xl mx-auto space-y-4"
            >
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setActiveScreen('main');
                    setActiveTab('profile');
                  }}
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-white border border-blue-100 hover:bg-blue-50 flex items-center justify-center text-[#0066FF] cursor-pointer"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div>
                  <h2 className="text-xl font-extrabold text-[#111827]">Blocked Contacts</h2>
                  <p className="text-xs font-medium text-[#526074]">
                    {blockedUsernames.length === 0
                      ? 'No contacts are currently blocked'
                      : `${blockedUsernames.length} blocked ${
                          blockedUsernames.length === 1 ? 'contact' : 'contacts'
                        }`}
                  </p>
                </div>
              </div>

              {blockedUsernames.length === 0 ? (
                <div className="bg-white rounded-[24px] p-8 border border-blue-100 text-center space-y-2.5">
                  <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 text-slate-500 flex items-center justify-center">
                    <Ban className="w-6 h-6" />
                  </div>
                  <h3 className="text-base font-extrabold text-[#111827]">No Blocked Contacts</h3>
                  <p className="text-xs font-medium text-[#526074] max-w-xs mx-auto">
                    Contacts you block will appear here. Blocked contacts cannot call you on LetsTalk.
                  </p>
                </div>
              ) : (
                <div className="bg-white rounded-[24px] divide-y divide-blue-50 border border-blue-100 overflow-hidden">
                  {blockedUsernames.map((blockedUname) => {
                    const cleanUname = sanitizeUsername(blockedUname);
                    const savedMatch = contacts.find(
                      (c) => sanitizeUsername(c.username) === cleanUname
                    );
                    const displayName =
                      savedMatch?.name ||
                      contactDirectoryNames[cleanUname] ||
                      formatDisplayNameFromUsername(cleanUname);
                    const photoUrl = contactPhotos[cleanUname];
                    const initial = (displayName.charAt(0) || cleanUname.charAt(0) || 'U').toUpperCase();

                    return (
                      <div
                        key={cleanUname}
                        className="p-4 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          {photoUrl ? (
                            <img
                              src={photoUrl}
                              alt={displayName}
                              referrerPolicy="no-referrer"
                              className="w-11 h-11 rounded-full object-cover border border-slate-200 shrink-0"
                            />
                          ) : (
                            <div className="w-11 h-11 rounded-full bg-slate-200 text-slate-700 font-extrabold text-base flex items-center justify-center shrink-0">
                              {initial}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-sm font-extrabold text-[#111827] truncate">
                              {displayName}
                            </div>
                            <div className="text-xs font-mono font-semibold text-[#64748B] truncate">
                              {formatUsername(cleanUname)}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => toggleBlockContact(cleanUname)}
                          className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 text-emerald-700 text-xs font-bold transition-colors cursor-pointer shrink-0"
                        >
                          Unblock
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          )}

          {/* ======================================================
              PRIVACY POLICY SCREEN (OPENED FROM SETTINGS)
             ====================================================== */}
          {activeScreen === 'privacy-policy' && (
            <motion.div
              key="screen-privacy-policy"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="max-w-xl mx-auto space-y-5 pb-6"
            >
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveScreen('settings')}
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-white border border-blue-100 hover:bg-blue-50 flex items-center justify-center text-[#0066FF] cursor-pointer"
                >
                  <ArrowLeft className="w-5 h-5" />
                </button>
                <div>
                  <h2 className="text-xl font-extrabold text-[#111827]">Privacy Policy</h2>
                  <p className="text-xs font-medium text-[#526074]">LetsTalk • Updated 2026</p>
                </div>
              </div>

              <div className="space-y-4 text-sm text-[#334155] leading-relaxed px-1">
                <div className="space-y-1.5">
                  <h3 className="text-[15px] font-extrabold text-[#111827] flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-[#0066FF]" />
                    <span>1. Account &amp; @username Identity</span>
                  </h3>
                  <p className="text-xs sm:text-sm text-[#475569]">
                    When you sign in with Google, LetsTalk receives your basic profile name, email
                    address, and profile photo strictly to create your account and lock your unique
                    @username. We never sell or share your email address with third parties.
                  </p>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  <h3 className="text-[15px] font-extrabold text-[#111827] flex items-center gap-2">
                    <Lock className="w-4 h-4 text-[#0066FF]" />
                    <span>2. Encrypted Peer-to-Peer Calls</span>
                  </h3>
                  <p className="text-xs sm:text-sm text-[#475569]">
                    Audio and video calls on LetsTalk connect directly peer-to-peer using WebRTC
                    DTLS/SRTP encryption. Call media streams are never recorded, stored, or
                    monitored on our servers.
                  </p>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  <h3 className="text-[15px] font-extrabold text-[#111827] flex items-center gap-2">
                    <Mic className="w-4 h-4 text-[#0066FF]" />
                    <span>3. Microphone &amp; Camera Permissions</span>
                  </h3>
                  <p className="text-xs sm:text-sm text-[#475569]">
                    Your microphone and camera are accessed only while you are actively placing or
                    answering an audio or video call. Hardware streams are stopped immediately as
                    soon as the call ends.
                  </p>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  <h3 className="text-[15px] font-extrabold text-[#111827] flex items-center gap-2">
                    <Users className="w-4 h-4 text-[#0066FF]" />
                    <span>4. Private Contacts &amp; Call History</span>
                  </h3>
                  <p className="text-xs sm:text-sm text-[#475569]">
                    Your saved contacts are protected by strict per-user access rules and can only
                    be read or modified by your authenticated account. Local call history and
                    notifications can be cleared by you at any time.
                  </p>
                </div>

                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  <h3 className="text-[15px] font-extrabold text-[#111827] flex items-center gap-2">
                    <LogOut className="w-4 h-4 text-[#0066FF]" />
                    <span>5. Your Control</span>
                  </h3>
                  <p className="text-xs sm:text-sm text-[#475569]">
                    You can update your @username, remove contacts, clear history, or log out of
                    your Google account anytime from the Profile tab.
                  </p>
                </div>
              </div>
            </motion.div>
          )}

          {/* Contact Detail Screen is rendered as a right-sliding overlay below </main> so the underlying screen stays completely still */}

          {/* ======================================================
              NOTIFICATIONS SCREEN (REAL APP & ACCOUNT NOTIFICATIONS ONLY)
             ====================================================== */}
          {activeScreen === 'notifications' && (
            <motion.div
              key="screen-notifications"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="max-w-xl mx-auto space-y-4"
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveScreen('main');
                      setActiveTab('profile');
                    }}
                    className="min-w-[44px] min-h-[44px] rounded-xl bg-white border border-blue-100 hover:bg-blue-50 flex items-center justify-center text-[#0066FF] cursor-pointer"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>
                  <h2 className="text-xl font-extrabold text-[#111827]">Notifications</h2>
                </div>

                {appNotifications.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setAppNotifications([]);
                      saveAppNotifications([]);
                    }}
                    className="text-xs font-bold text-[#64748B] hover:text-rose-600 cursor-pointer"
                  >
                    Clear all
                  </button>
                )}
              </div>

              {appNotifications.length === 0 ? (
                <div className="min-h-[50vh] flex flex-col items-center justify-center px-4 text-center">
                  <div className="w-14 h-14 mx-auto rounded-full bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center">
                    <Bell className="w-7 h-7" />
                  </div>
                  <h3 className="mt-3.5 text-base font-extrabold text-[#111827]">
                    No notifications yet
                  </h3>
                  <p className="mt-1 text-xs font-medium text-[#526074] max-w-xs">
                    Updates from LetsTalk and your account activity will appear here. Incoming calls
                    ring directly on your screen.
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {appNotifications.map((item) => (
                    <div key={item.id} className="py-3.5 px-1 flex items-start gap-3">
                      <div className="w-9 h-9 rounded-full bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center shrink-0 mt-0.5">
                        {item.category === 'call' ? (
                          <PhoneIncoming className="w-4 h-4" />
                        ) : item.category === 'account' ? (
                          <ShieldCheck className="w-4 h-4" />
                        ) : (
                          <Bell className="w-4 h-4" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-sm font-bold text-[#111827] truncate">
                            {item.title}
                          </div>
                          <span className="text-[11px] font-semibold text-[#64748B] shrink-0">
                            {item.time}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs font-medium text-[#526074] leading-relaxed">
                          {item.message}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* ======================================================
              INCOMING CALL SCREEN
             ====================================================== */}
          {activeScreen === 'incoming' && (
            <motion.div
              key="screen-incoming"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.2 }}
              className="max-w-md mx-auto bg-white rounded-[28px] p-8 border border-blue-100 text-center flex flex-col items-center justify-between min-h-[480px]"
            >
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-[#EBF3FF] text-xs font-extrabold text-[#0066FF]">
                <PhoneIncoming className="w-4 h-4 animate-bounce" />
                <span>
                  {incomingCallPayload?.callType === 'video'
                    ? 'Incoming HD Video Call...'
                    : 'Incoming HD Audio Call...'}
                </span>
              </div>

              <div className="my-6 flex flex-col items-center">
                <div
                  className={`w-28 h-28 rounded-full ${selectedContact.avatarColor} text-white font-extrabold text-4xl flex items-center justify-center ring-8 ring-blue-50`}
                >
                  {selectedContact.initial}
                </div>
                <h2 className="mt-5 text-3xl font-extrabold text-[#111827]">
                  {selectedContact.name}
                </h2>
                <p className="mt-1 text-sm font-semibold text-[#0066FF] font-mono">
                  {formatUsername(selectedContact.username)}
                </p>
                <p className="mt-2 text-xs font-medium text-[#526074]">
                  End-to-End Encrypted P2P Call
                </p>
              </div>

              <div className="w-full grid grid-cols-2 gap-3.5">
                <button
                  type="button"
                  onClick={declineIncomingCall}
                  className="min-h-[60px] rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-base flex items-center justify-center gap-2 cursor-pointer"
                >
                  <PhoneOff className="w-5 h-5" />
                  <span>Decline</span>
                </button>

                <button
                  type="button"
                  onClick={answerIncomingCall}
                  className="min-h-[60px] rounded-2xl bg-[#0066FF] hover:bg-[#0055D4] text-white font-extrabold text-base flex items-center justify-center gap-2 cursor-pointer"
                >
                  {incomingCallPayload?.callType === 'video' ? (
                    <Video className="w-5 h-5 fill-white" />
                  ) : (
                    <Phone className="w-5 h-5 fill-white" />
                  )}
                  <span>Answer</span>
                </button>
              </div>
            </motion.div>
          )}

          {/* ======================================================
              ACTIVE AUDIO CALL SCREEN (REAL WEBRTC + MIC STREAM)
              Full-screen clean layout, aligned top status & timer bars,
              unboxed network speed indicator below timer bar, and clean normal icons
             ====================================================== */}
          {activeScreen === 'audio-call' && (() => {
            const activeCallerCleanUname = sanitizeUsername(selectedContact.username);
            const activeCallerPhotoUrl = contactPhotos[activeCallerCleanUname];
            const audioWaveHeights = [32, 46, 62, 80, 64, 98, 72, 58, 86, 68, 44, 58];

            // Real remote user internet speed synced from Firestore /usernames/{username}
            // (matches the exact signal bars shown on the remote user's own website)
            const remotePresenceInfo = contactPresenceMap[activeCallerCleanUname];
            const remoteCallerNetworkQuality: NetworkQuality =
              remotePresenceInfo?.networkQuality ||
              (callStatus === 'connected'
                ? adaptiveCallProfile === 'ultralow'
                  ? 'weak'
                  : adaptiveCallProfile === 'lowdata'
                  ? 'medium'
                  : 'excellent'
                : isUsernameOnline(selectedContact.username)
                ? 'excellent'
                : 'weak');

            // Dialing / Calling / Ringing / Timer label below the equalizer bars:
            // - 0 to <5s: 'Dialing...'
            // - 5 to <15s (next 10s): 'Calling...'
            // - 15 to <18s: 'Ringing...'
            // - 18s+: cycles every 3 seconds through 'Dialing...' -> 'Calling...' -> 'Ringing...'
            // - As soon as call connects: turns into live Timer (00:00, 00:01...)
            const getRingingCycleLabel = (): string => {
              if (ringingElapsedSeconds < 5) {
                return 'Dialing...';
              }
              if (ringingElapsedSeconds < 15) {
                return 'Calling...';
              }
              const cycleSlot = Math.floor((ringingElapsedSeconds - 15) / 3) % 3;
              if (cycleSlot === 0) return 'Ringing...';
              if (cycleSlot === 1) return 'Dialing...';
              return 'Calling...';
            };

            const bottomCallStageLabel =
              callStatus === 'connected'
                ? formatCallDuration(callSeconds)
                : callStatus === 'failed'
                ? 'Call Failed'
                : getRingingCycleLabel();

            return (
              <motion.div
                key="screen-audio"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
                className="fixed inset-0 z-[60] h-[100dvh] w-screen bg-white overflow-y-auto overflow-x-hidden select-none flex flex-col justify-between"
              >
                {/* Inner Full-Screen Container */}
                <div className="relative z-10 w-full max-w-md mx-auto flex-1 flex flex-col justify-between px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                  {/* Top Header Row:
                      Left [Unboxed P2P / HD Voice / Low-Data Mode] and Right [Unboxed Local Network Speed]
                      aligned on the exact same horizontal center line */}
                  <div className="pt-1 flex items-center justify-between gap-2 flex-nowrap">
                    {/* 1. Left Side: Unboxed P2P / HD Voice / Low-Data / Ultra-Low Data Status */}
                    <div
                      className={`inline-flex items-center gap-1.5 transition-colors shrink-0 ${
                        callStatus === 'failed'
                          ? 'text-rose-600'
                          : 'text-emerald-600'
                      }`}
                    >
                      {callStatus === 'failed' ? (
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      ) : (
                        <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" />
                      )}
                      <span className="text-xs sm:text-[13px] leading-none font-bold tracking-tight whitespace-nowrap">
                        {callStatus === 'connected'
                          ? adaptiveCallProfile === 'ultralow'
                            ? 'Connected • Ultra-Low Data'
                            : adaptiveCallProfile === 'lowdata'
                            ? 'Connected • Low-Data Mode'
                            : 'Connected • HD Voice'
                          : callStatus === 'failed'
                          ? 'Call Not Connected'
                          : 'Ringing • P2P Direct...'}
                      </span>
                    </div>

                    {/* 2. Right Side: Unboxed Local Network Speed Indicator on the exact same horizontal center line */}
                    <div
                      aria-label={`Network status: ${networkBarConfig.label}`}
                      className="inline-flex items-center gap-1.5 select-none pointer-events-none shrink-0"
                    >
                      <DynamicSignalBarsIcon quality={networkQuality} />
                      <span className={`text-xs sm:text-[13px] leading-none font-bold tracking-tight whitespace-nowrap ${networkBarConfig.textClass}`}>
                        {networkQuality === 'excellent'
                          ? 'Fast'
                          : networkQuality === 'medium'
                          ? 'Good'
                          : 'Slow'}
                      </span>
                    </div>
                  </div>

                  {/* Center Stage: Clean Avatar with Remote User's Real Signal Bars on Bottom Border, Name, @username, Equalizer Bars & Dialing/Calling/Ringing/Timer */}
                  <div className="my-auto py-3 flex flex-col items-center text-center">
                    <div className="relative inline-flex items-center justify-center">
                      <div className="p-1 rounded-full border-2 border-blue-100 bg-white shadow-sm">
                        {activeCallerPhotoUrl ? (
                          <img
                            src={activeCallerPhotoUrl}
                            alt={selectedContact.name}
                            referrerPolicy="no-referrer"
                            className="w-28 h-28 sm:w-32 sm:h-32 rounded-full object-cover"
                          />
                        ) : (
                          <div className="w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-[#0066FF] text-white font-bold text-5xl leading-none flex items-center justify-center">
                            {selectedContact.initial}
                          </div>
                        )}
                      </div>

                      {/* Remote User's Real Internet Speed Signal Bars (4 bars only, half on DP & half on outer borderline) */}
                      <div
                        aria-label={`Remote user network quality: ${remoteCallerNetworkQuality}`}
                        className="absolute -bottom-[6px] left-1/2 -translate-x-1/2 z-20 pointer-events-none select-none"
                      >
                        <DpBottomSignalBarsIcon quality={remoteCallerNetworkQuality} />
                      </div>
                    </div>

                    {/* Contact Display Name */}
                    <h2 className="mt-4 text-2xl sm:text-[28px] leading-tight font-bold text-slate-900 tracking-tight">
                      {selectedContact.name}
                    </h2>

                    {/* @username Subtitle */}
                    <div className="mt-1 text-sm sm:text-base font-medium text-slate-500">
                      {formatUsername(selectedContact.username)}
                    </div>

                    {mediaNotice && (
                      <div
                        className={`mt-2.5 px-3.5 py-1.5 rounded-2xl text-xs font-semibold max-w-sm ${
                          callStatus === 'failed'
                            ? 'bg-rose-50 text-rose-700 border border-rose-200'
                            : 'bg-blue-50 text-[#0066FF] border border-blue-200'
                        }`}
                      >
                        {mediaNotice}
                      </div>
                    )}

                    {/* Clean Voice Equalizer Bars */}
                    <div className="mt-6 flex items-end justify-center gap-1.5 h-10">
                      {audioWaveHeights.map((baseHeight, i) => {
                        const liveHeight = micWaveBars[i % micWaveBars.length] ?? baseHeight;
                        const barPct = isMuted
                          ? 22
                          : callStatus === 'connected'
                          ? Math.max(24, Math.min(100, Math.round(baseHeight * 0.52 + liveHeight * 0.48)))
                          : baseHeight;
                        return (
                          <div
                            key={i}
                            className={`w-1.5 rounded-full transition-all duration-300 ${
                              isMuted
                                ? 'bg-slate-300'
                                : 'bg-[#0066FF] animate-pulse'
                            }`}
                            style={{
                              height: `${barPct}%`,
                              animationDelay: `${i * 85}ms`,
                            }}
                          />
                        );
                      })}
                    </div>

                    {/* Unboxed Dialing / Calling / Ringing / Timer Showbar Below Equalizer Bars */}
                    <div className="mt-3.5 inline-flex items-center justify-center gap-1.5 text-slate-700">
                      <svg
                        viewBox="0 0 24 24"
                        className="w-4 h-4 text-slate-500 shrink-0"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="9" />
                        <polyline points="12 7 12 12 15 14" />
                      </svg>
                      <span
                        className={`text-base font-bold tracking-tight whitespace-nowrap ${
                          callStatus === 'connected'
                            ? 'font-mono tabular-nums text-slate-800'
                            : callStatus === 'failed'
                            ? 'text-rose-600'
                            : 'text-slate-600'
                        }`}
                      >
                        {bottomCallStageLabel}
                      </span>
                    </div>
                  </div>

                  {/* Popover Tray when "More" is tapped (Data Saver & Noise Cut) */}
                  <AnimatePresence>
                    {showAudioCallMoreMenu && (
                      <motion.div
                        initial={{ opacity: 0, y: 10, scale: 0.96 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: 10, scale: 0.96 }}
                        transition={{ duration: 0.16 }}
                        className="mb-3 mx-auto w-full max-w-xs rounded-2xl bg-white border border-slate-200 shadow-lg p-2 grid grid-cols-2 gap-2"
                      >
                        <button
                          type="button"
                          onClick={() => {
                            const nextProfile: AdaptiveCallProfile =
                              adaptiveCallProfile === 'lowdata' ? 'hd' : 'lowdata';
                            setAdaptiveCallProfile(nextProfile);
                            if (peerConnectionRef.current) {
                              void applyAdaptiveCallProfile(peerConnectionRef.current, nextProfile);
                            }
                          }}
                          className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                            adaptiveCallProfile === 'lowdata'
                              ? 'bg-[#0066FF] text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          <Globe className="w-4 h-4 shrink-0" />
                          <span>Data Saver {adaptiveCallProfile === 'lowdata' ? 'ON' : 'OFF'}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => void toggleNoiseCutCall()}
                          className={`min-h-[42px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                            isNoiseCut
                              ? 'bg-[#0066FF] text-white'
                              : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                          }`}
                        >
                          <Sliders className="w-4 h-4 shrink-0" />
                          <span>Noise Cut {isNoiseCut ? 'ON' : 'OFF'}</span>
                        </button>
                      </motion.div>
                    )}
                  </AnimatePresence>

                  {/* Bottom 6 Clean Normal Circular Controls Grid:
                      Row 1: Speaker | Keyboard | Video
                      Row 2: Mute    | End Call | More */}
                  <div className="grid grid-cols-3 gap-y-5 gap-x-4 pt-1">
                    {/* 1. Speaker (Unselected by default = 50% normal volume; Selected = 100% loud speaker volume) */}
                    <div className="flex flex-col items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setIsSpeakerOn(!isSpeakerOn)}
                        aria-label="Toggle Speaker"
                        className={`w-16 h-16 sm:w-[68px] sm:h-[68px] rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                          isSpeakerOn
                            ? 'bg-[#0066FF] text-white shadow-sm'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                        }`}
                      >
                        <Volume2 className="w-6 h-6" />
                      </button>
                      <span className="text-xs sm:text-[13px] font-semibold text-slate-700">Speaker</span>
                    </div>

                    {/* 2. Keyboard */}
                    <div className="flex flex-col items-center gap-2">
                      <button
                        type="button"
                        onClick={() => openChatWithContact(selectedContact)}
                        aria-label="Open Keyboard Chat"
                        className="w-16 h-16 sm:w-[68px] sm:h-[68px] rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition-all active:scale-95 cursor-pointer"
                      >
                        <svg
                          viewBox="0 0 24 24"
                          className="w-6 h-6"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        >
                          <rect x="2" y="4" width="20" height="16" rx="2" />
                          <path d="M6 8h.01M10 8h.01M14 8h.01M18 8h.01M8 12h.01M12 12h.01M16 12h.01M7 16h10" />
                        </svg>
                      </button>
                      <span className="text-xs sm:text-[13px] font-semibold text-slate-700">Keyboard</span>
                    </div>

                    {/* 3. Video */}
                    <div className="flex flex-col items-center gap-2">
                      <button
                        type="button"
                        onClick={() => startVideoCall(selectedContact)}
                        aria-label="Switch to Video Call"
                        className="w-16 h-16 sm:w-[68px] sm:h-[68px] rounded-full bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition-all active:scale-95 cursor-pointer"
                      >
                        <Video className="w-6 h-6" />
                      </button>
                      <span className="text-xs sm:text-[13px] font-semibold text-slate-700">Video</span>
                    </div>

                    {/* 4. Mute */}
                    <div className="flex flex-col items-center gap-2">
                      <button
                        type="button"
                        onClick={toggleMuteCall}
                        aria-label={isMuted ? 'Unmute Microphone' : 'Mute Microphone'}
                        className={`w-16 h-16 sm:w-[68px] sm:h-[68px] rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                          isMuted
                            ? 'bg-[#0066FF] text-white shadow-sm'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                        }`}
                      >
                        {isMuted ? (
                          <MicOff className="w-6 h-6" />
                        ) : (
                          <Mic className="w-6 h-6" />
                        )}
                      </button>
                      <span className="text-xs sm:text-[13px] font-semibold text-slate-700">
                        {isMuted ? 'Muted' : 'Mute'}
                      </span>
                    </div>

                    {/* 5. End Call */}
                    <div className="flex flex-col items-center gap-2">
                      <button
                        type="button"
                        onClick={endActiveCall}
                        aria-label="End Call"
                        className="w-16 h-16 sm:w-[68px] sm:h-[68px] rounded-full bg-rose-600 hover:bg-rose-700 text-white shadow-sm flex items-center justify-center transition-all active:scale-95 cursor-pointer"
                      >
                        <PhoneOff className="w-6 h-6" />
                      </button>
                      <span className="text-xs sm:text-[13px] font-semibold text-slate-700">End Call</span>
                    </div>

                    {/* 6. More */}
                    <div className="flex flex-col items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setShowAudioCallMoreMenu((prev) => !prev)}
                        aria-label="More Call Options"
                        className={`w-16 h-16 sm:w-[68px] sm:h-[68px] rounded-full flex items-center justify-center transition-all active:scale-95 cursor-pointer ${
                          showAudioCallMoreMenu || adaptiveCallProfile === 'lowdata' || isNoiseCut
                            ? 'bg-[#0066FF] text-white shadow-sm'
                            : 'bg-slate-100 hover:bg-slate-200 text-slate-700'
                        }`}
                      >
                        <MoreVertical className="w-6 h-6" />
                      </button>
                      <span className="text-xs sm:text-[13px] font-semibold text-slate-700">More</span>
                    </div>
                  </div>
                </div>
              </motion.div>
            );
          })()}

          {/* ======================================================
              ACTIVE VIDEO CALL SCREEN (FULL-SCREEN WHATSAPP / IMO STYLE)
              Fixed edge-to-edge viewport, locked scroll, floating PiP & overlay controls
             ====================================================== */}
          {activeScreen === 'video-call' && (
            <motion.div
              key="screen-video"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 z-[60] h-[100dvh] w-screen overflow-hidden overscroll-none touch-none select-none bg-slate-950"
            >
              {/* Full-Screen Remote Video / Dark Atmospheric Calling Stage */}
              <div className="relative w-full h-full overflow-hidden">
                {hasRemoteVideoStream ? (
                  <video
                    ref={remoteVideoRef}
                    muted
                    autoPlay
                    playsInline
                    className="absolute inset-0 w-full h-full object-cover z-0"
                  />
                ) : (
                  <div className="absolute inset-0 z-0 bg-gradient-to-b from-slate-900 via-[#0B162C] to-slate-950 flex flex-col items-center justify-center px-6 text-center pb-24">
                    <div
                      className={`w-28 h-28 rounded-full ${selectedContact.avatarColor} text-white font-extrabold text-4xl flex items-center justify-center ring-8 ring-white/15 shadow-2xl`}
                    >
                      {selectedContact.initial}
                    </div>
                    <h3 className="mt-5 text-2xl font-extrabold text-white tracking-tight">
                      {selectedContact.name}
                    </h3>
                    <p className="mt-1 text-xs font-mono font-semibold text-blue-300">
                      {formatUsername(selectedContact.username)}
                    </p>
                    <p className="mt-2 text-sm font-semibold text-slate-300">
                      {callStatus === 'connected'
                        ? 'Connected • Waiting for video...'
                        : callStatus === 'failed'
                        ? 'Call Not Connected'
                        : 'Calling...'}
                    </p>
                  </div>
                )}

                {/* Top Floating Overlay Bar (Back + Caller Info + Live Timer) */}
                <div className="absolute top-0 left-0 right-0 z-20 bg-gradient-to-b from-black/80 via-black/40 to-transparent px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-8">
                  <div className="max-w-3xl mx-auto flex items-center gap-3">
                    <button
                      type="button"
                      onClick={endActiveCall}
                      aria-label="Leave video call"
                      className="w-10 h-10 rounded-full bg-white/15 hover:bg-white/25 backdrop-blur-md text-white flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                    >
                      <ArrowLeft className="w-5 h-5" />
                    </button>
                    <div className="min-w-0">
                      <div className="font-extrabold text-white text-base leading-tight truncate drop-shadow-sm">
                        {selectedContact.name}
                      </div>
                      <div className="flex items-center gap-2 mt-0.5 text-xs font-semibold">
                        <span className="font-mono text-blue-200 truncate">
                          {formatUsername(selectedContact.username)}
                        </span>
                        <span className="text-white/40">•</span>
                        <span
                          className={`font-mono tabular-nums font-bold shrink-0 ${
                            callStatus === 'failed' ? 'text-rose-400' : 'text-emerald-400'
                          }`}
                        >
                          {callStatus === 'connected'
                            ? `${formatCallDuration(callSeconds)}${
                                adaptiveCallProfile === 'ultralow'
                                  ? ' • Ultra-Low'
                                  : adaptiveCallProfile === 'lowdata'
                                  ? ' • Low-Data'
                                  : ''
                              }`
                            : callStatus === 'failed'
                            ? 'Failed'
                            : 'Ringing...'}
                        </span>
                      </div>
                    </div>
                  </div>

                  {mediaNotice && (
                    <div className="max-w-md mx-auto mt-3 flex justify-center">
                      <div
                        className={`px-3.5 py-2 rounded-2xl text-xs font-semibold text-center backdrop-blur-md ${
                          callStatus === 'failed'
                            ? 'bg-rose-600/90 text-white'
                            : 'bg-black/60 text-white border border-white/15'
                        }`}
                      >
                        {mediaNotice}
                      </div>
                    </div>
                  )}
                </div>

                {/* Draggable Floating Self-Camera PiP Box (Snaps strictly to 4 corners: Top-Left, Top-Right, Bottom-Left, Bottom-Right) */}
                <motion.div
                  layout={pipDragOffset === null}
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  onPointerDown={handlePipPointerDown}
                  onPointerMove={handlePipPointerMove}
                  onPointerUp={handlePipPointerUp}
                  onPointerCancel={handlePipPointerUp}
                  style={
                    pipDragOffset
                      ? {
                          transform: `translate3d(${pipDragOffset.x}px, ${pipDragOffset.y}px, 0) scale(1.03)`,
                        }
                      : undefined
                  }
                  className={`absolute z-30 w-[106px] h-[152px] sm:w-36 sm:h-48 rounded-2xl bg-slate-900/90 border-2 border-white/75 shadow-2xl overflow-hidden touch-none select-none ${
                    pipDragOffset ? 'cursor-grabbing' : 'cursor-grab'
                  } ${
                    pipCorner === 'top-left'
                      ? 'top-[84px] left-4'
                      : pipCorner === 'top-right'
                      ? 'top-[84px] right-4'
                      : pipCorner === 'bottom-left'
                      ? 'bottom-[128px] left-4'
                      : 'bottom-[128px] right-4'
                  }`}
                >
                  {hasLocalVideoStream && !isCameraOff ? (
                    <video
                      ref={localVideoRef}
                      autoPlay
                      muted
                      playsInline
                      className={`w-full h-full object-cover pointer-events-none ${
                        cameraFacingMode === 'user' ? '-scale-x-100' : ''
                      }`}
                    />
                  ) : (
                    <div className="w-full h-full bg-slate-900 flex flex-col items-center justify-center gap-1.5 px-2 text-center pointer-events-none">
                      <div className="w-10 h-10 rounded-full bg-white/15 text-white font-bold text-sm flex items-center justify-center">
                        {isCameraOff ? (
                          <VideoOff className="w-5 h-5" />
                        ) : (
                          (myName || 'Y').charAt(0).toUpperCase()
                        )}
                      </div>
                      <span className="text-[10px] font-bold text-white/80">
                        {isCameraOff ? 'Camera Off' : 'You'}
                      </span>
                    </div>
                  )}

                  <div className="absolute top-1.5 right-1.5 z-10">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        flipCameraCall();
                      }}
                      title="Switch Camera"
                      aria-label="Switch Camera"
                      className="w-7 h-7 rounded-full bg-black/55 hover:bg-black/75 text-white flex items-center justify-center cursor-pointer"
                    >
                      <RefreshCw className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </motion.div>

                {/* Bottom Floating Controls Directly Over Video */}
                <div className="absolute bottom-0 left-0 right-0 z-20 bg-gradient-to-t from-black/85 via-black/50 to-transparent px-4 pt-10 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                  <div className="max-w-md mx-auto">
                    {/* Primary Circular WhatsApp / IMO Action Dock */}
                    <div className="flex items-center justify-around px-1">
                      <button
                        type="button"
                        onClick={() => setIsSpeakerOn(!isSpeakerOn)}
                        aria-label={isSpeakerOn ? 'Turn off speaker' : 'Turn on speaker'}
                        className="flex flex-col items-center gap-1 cursor-pointer"
                      >
                        <div
                          className={`w-13 h-13 rounded-full backdrop-blur-md flex items-center justify-center transition-colors ${
                            isSpeakerOn
                              ? 'bg-white text-slate-900'
                              : 'bg-white/20 hover:bg-white/30 text-white'
                          }`}
                        >
                          <Volume2 className="w-5 h-5" />
                        </div>
                        <span className="text-[11px] font-semibold text-white/90">Speaker</span>
                      </button>

                      <button
                        type="button"
                        onClick={toggleCameraCall}
                        aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
                        className="flex flex-col items-center gap-1 cursor-pointer"
                      >
                        <div
                          className={`w-13 h-13 rounded-full backdrop-blur-md flex items-center justify-center transition-colors ${
                            isCameraOff
                              ? 'bg-white text-slate-900'
                              : 'bg-white/20 hover:bg-white/30 text-white'
                          }`}
                        >
                          {isCameraOff ? (
                            <VideoOff className="w-5 h-5" />
                          ) : (
                            <Video className="w-5 h-5" />
                          )}
                        </div>
                        <span className="text-[11px] font-semibold text-white/90">
                          {isCameraOff ? 'Cam Off' : 'Video'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={toggleMuteCall}
                        aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                        className="flex flex-col items-center gap-1 cursor-pointer"
                      >
                        <div
                          className={`w-13 h-13 rounded-full backdrop-blur-md flex items-center justify-center transition-colors ${
                            isMuted
                              ? 'bg-white text-slate-900'
                              : 'bg-white/20 hover:bg-white/30 text-white'
                          }`}
                        >
                          {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                        </div>
                        <span className="text-[11px] font-semibold text-white/90">
                          {isMuted ? 'Muted' : 'Mute'}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={endActiveCall}
                        aria-label="End video call"
                        className="flex flex-col items-center gap-1 cursor-pointer"
                      >
                        <div className="w-14 h-14 rounded-full bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center shadow-lg shadow-rose-600/40 transition-colors">
                          <PhoneOff className="w-6 h-6" />
                        </div>
                        <span className="text-[11px] font-bold text-rose-200">End</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* ======================================================
          CONTACT DETAIL RIGHT-SLIDING OVERLAY (PROFILE 2)
          Slides smoothly from the right edge directly OVER the still background screen
         ====================================================== */}
      <AnimatePresence>
        {activeScreen === 'contact-detail' && (() => {
          const detailContact =
            contacts.find(
              (c) => sanitizeUsername(c.username) === sanitizeUsername(detailContactUsername || '')
            ) || selectedContact;
          const detailCleanUname = sanitizeUsername(detailContact.username);
          const isDetailInContacts = contacts.some(
            (c) => sanitizeUsername(c.username) === detailCleanUname
          );
          const isDetailPinned = pinnedUsernames.includes(detailCleanUname);
          const isDetailBlocked = blockedUsernames.includes(detailCleanUname);
          const detailPhotoUrl = contactPhotos[detailCleanUname];
          const detailBio = contactBios[detailCleanUname] || '';
          const detailChatCount = (chatThreads[detailCleanUname] || []).length;
          const contactCallLogs = callHistory.filter(
            (item) => sanitizeUsername(item.username) === detailCleanUname
          );

          return (
            <motion.div
              key="overlay-contact-detail"
              ref={contactDetailScrollRef}
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'tween', duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="fixed inset-0 z-[60] bg-[#F8FBFF] overflow-y-auto overscroll-contain shadow-2xl"
            >
              <div className="max-w-xl mx-auto px-4 sm:px-6 pt-[max(1rem,env(safe-area-inset-top))] pb-12 space-y-6">
                {/* Top Navigation Bar: Back (left), Star Pin + 3-Dot Menu (right) */}
                <div className="relative flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => {
                      setShowDetailMenu(false);
                      setIsEditingContactName(false);
                      setActiveScreen('main');
                      setActiveTab(contactDetailReturnTab);
                    }}
                    aria-label="Go back"
                    className="min-w-[44px] min-h-[44px] rounded-full bg-white border border-blue-100 hover:bg-blue-50 flex items-center justify-center text-[#0066FF] cursor-pointer"
                  >
                    <ArrowLeft className="w-5 h-5" />
                  </button>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => togglePinContact(detailCleanUname)}
                      title={isDetailPinned ? 'Unpin contact' : 'Pin contact to top'}
                      aria-label={isDetailPinned ? 'Unpin contact' : 'Pin contact to top'}
                      className={`min-w-[44px] min-h-[44px] rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                        isDetailPinned
                          ? 'bg-amber-50 text-amber-500 border border-amber-200'
                          : 'bg-white border border-blue-100 text-[#475569] hover:bg-blue-50'
                      }`}
                    >
                      <Star
                        className={`w-5 h-5 ${isDetailPinned ? 'fill-amber-400 text-amber-500' : ''}`}
                      />
                    </button>

                    <button
                      type="button"
                      onClick={() => setShowDetailMenu((prev) => !prev)}
                      aria-label="More contact options"
                      className="min-w-[44px] min-h-[44px] rounded-full bg-white border border-blue-100 hover:bg-blue-50 text-[#475569] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <MoreVertical className="w-5 h-5" />
                    </button>
                  </div>

                  {showDetailMenu && (
                    <div className="absolute right-0 top-13 z-30 w-56 bg-white rounded-2xl shadow-xl border border-blue-100 py-1.5 text-sm">
                      <button
                        type="button"
                        onClick={() => {
                          setShowDetailMenu(false);
                          setContactNameDraft(detailContact.name);
                          setIsEditingContactName(true);
                        }}
                        className="w-full px-4 py-2.5 text-left font-semibold text-[#111827] hover:bg-blue-50 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4 text-[#0066FF]" />
                        <span>Rename Contact</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCopyDetailUsername(detailContact.username)}
                        className="w-full px-4 py-2.5 text-left font-semibold text-[#111827] hover:bg-blue-50 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Copy className="w-4 h-4 text-[#0066FF]" />
                        <span>Copy @username</span>
                      </button>
                      {detailChatCount > 0 && (
                        <button
                          type="button"
                          onClick={() => handleClearChatThread(detailContact.username)}
                          className="w-full px-4 py-2.5 text-left font-semibold text-[#475569] hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4 text-[#64748B]" />
                          <span>Clear Chat Messages</span>
                        </button>
                      )}
                      {contactCallLogs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => handleClearContactHistory(detailContact.username)}
                          className="w-full px-4 py-2.5 text-left font-semibold text-[#475569] hover:bg-slate-50 flex items-center gap-2.5 cursor-pointer"
                        >
                          <Clock className="w-4 h-4 text-[#64748B]" />
                          <span>Clear Call History</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => toggleBlockContact(detailContact.username)}
                        className={`w-full px-4 py-2.5 text-left font-semibold flex items-center gap-2.5 cursor-pointer ${
                          isDetailBlocked
                            ? 'text-emerald-700 hover:bg-emerald-50'
                            : 'text-amber-700 hover:bg-amber-50'
                        }`}
                      >
                        <Ban className="w-4 h-4" />
                        <span>{isDetailBlocked ? 'Unblock Contact' : 'Block Contact'}</span>
                      </button>
                      {isDetailInContacts && (
                        <>
                          <div className="my-1 border-t border-slate-100" />
                          <button
                            type="button"
                            onClick={() =>
                              handleDeleteContact(detailContact.id, detailContact.username)
                            }
                            className="w-full px-4 py-2.5 text-left font-semibold text-rose-600 hover:bg-rose-50 flex items-center gap-2.5 cursor-pointer"
                          >
                            <X className="w-4 h-4" />
                            <span>Remove Contact</span>
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </div>

                {/* Centered Profile Photo, Custom Renameable Name, @username, and Bio */}
                <div className="flex flex-col items-center text-center pt-2">
                  <div className="relative inline-flex">
                    {detailPhotoUrl ? (
                      <img
                        src={detailPhotoUrl}
                        alt={detailContact.name}
                        referrerPolicy="no-referrer"
                        onError={() => {
                          setContactPhotos((prev) => {
                            const next = { ...prev };
                            delete next[detailCleanUname];
                            return next;
                          });
                        }}
                        className="w-24 h-24 rounded-full object-cover shadow-md border-4 border-white"
                      />
                    ) : (
                      <div
                        className={`w-24 h-24 rounded-full ${detailContact.avatarColor} text-white font-extrabold text-4xl flex items-center justify-center shadow-md border-4 border-white`}
                      >
                        {detailContact.initial}
                      </div>
                    )}
                    {isUsernameOnline(detailCleanUname) && (
                      <span
                        title="Online"
                        className="absolute bottom-1 right-1 w-5 h-5 rounded-full bg-[#22C55E] border-[3px] border-white shadow-xs"
                      />
                    )}
                  </div>

                  {/* Custom Name Row with Edit Pencil strictly next to Name */}
                  {isEditingContactName ? (
                    <form
                      onSubmit={(e) => {
                        e.preventDefault();
                        handleSaveCustomContactName(detailContact);
                      }}
                      className="mt-4 flex items-center justify-center gap-2 w-full max-w-xs"
                    >
                      <input
                        type="text"
                        value={contactNameDraft}
                        onChange={(e) => setContactNameDraft(e.target.value)}
                        maxLength={60}
                        autoFocus
                        placeholder="Custom contact name"
                        className="flex-1 min-w-0 px-3.5 py-2 rounded-xl bg-white border border-[#0066FF] text-base font-bold text-[#111827] text-center focus:outline-none focus:ring-2 focus:ring-blue-200"
                      />
                      <button
                        type="submit"
                        disabled={!contactNameDraft.trim() || isSavingContactName}
                        aria-label="Save custom name"
                        className="w-10 h-10 rounded-xl bg-[#0066FF] hover:bg-[#0055D4] disabled:opacity-50 text-white flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <Check className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsEditingContactName(false);
                          setContactNameDraft(detailContact.name);
                        }}
                        aria-label="Cancel rename"
                        className="w-10 h-10 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-[#64748B] flex items-center justify-center shrink-0 cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </form>
                  ) : (
                    <div className="mt-4 flex items-center justify-center gap-2 max-w-full px-4">
                      <h2 className="text-2xl font-extrabold text-[#111827] truncate">
                        {detailContact.name}
                      </h2>
                      <button
                        type="button"
                        onClick={() => {
                          playTapSound();
                          setContactNameDraft(detailContact.name);
                          setIsEditingContactName(true);
                        }}
                        title="Customize contact name"
                        aria-label="Customize contact name"
                        className="w-8 h-8 rounded-full bg-white border border-blue-100 hover:bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center shrink-0 transition-colors cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  <div className="mt-1.5 flex items-center justify-center gap-2">
                    <span className="text-sm font-mono font-semibold text-[#0066FF]">
                      {formatUsername(detailContact.username)}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopyDetailUsername(detailContact.username)}
                      title="Copy @username"
                      aria-label="Copy @username"
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border text-xs font-bold transition-colors cursor-pointer shrink-0 ${
                        copiedDetailUsername
                          ? 'bg-emerald-50 border-emerald-200 text-emerald-600'
                          : 'bg-white border-blue-100 hover:bg-[#EBF3FF] text-[#0066FF]'
                      }`}
                    >
                      {copiedDetailUsername ? (
                        <>
                          <Check className="w-3.5 h-3.5" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3.5 h-3.5" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* User Bio Section (Instagram / Telegram / WhatsApp Profile Info style) */}
                  {detailBio && (
                    <p className="mt-3 max-w-md px-4 text-sm text-[#334155] font-medium leading-relaxed whitespace-pre-line break-words">
                      {detailBio}
                    </p>
                  )}

                  {!isDetailInContacts && (
                    <button
                      type="button"
                      onClick={() =>
                        void handleAddContactFromSearch({
                          username: detailCleanUname,
                          name: detailContact.name,
                          avatarColor: detailContact.avatarColor,
                        })
                      }
                      className="mt-3 inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0055D4] text-white text-xs font-extrabold cursor-pointer transition-colors"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Add to Contacts</span>
                    </button>
                  )}

                  {isDetailBlocked && (
                    <div className="mt-3 inline-flex items-center gap-2 px-3.5 py-1.5 rounded-xl bg-rose-50 border border-rose-200 text-xs font-bold text-rose-700">
                      <Ban className="w-3.5 h-3.5 shrink-0" />
                      <span>Blocked — incoming calls silenced</span>
                      <button
                        type="button"
                        onClick={() => toggleBlockContact(detailContact.username)}
                        className="ml-1 underline text-rose-800 hover:text-rose-950 cursor-pointer"
                      >
                        Unblock
                      </button>
                    </div>
                  )}
                </div>

                {/* Primary Contact Action Card: @username + Call / Video / Chat buttons */}
                <div className="bg-white rounded-[22px] px-4 py-4 border border-blue-100 flex items-center justify-between gap-3 shadow-xs">
                  <div className="min-w-0">
                    <div className="text-[15px] font-bold font-mono text-[#111827] truncate">
                      {formatUsername(detailContact.username)}
                    </div>
                    <div className="text-xs font-medium text-[#526074] mt-0.5">
                      {isDetailBlocked
                        ? 'Blocked Contact'
                        : isDetailPinned
                        ? 'Pinned • LetsTalk Contact'
                        : isDetailInContacts
                        ? 'Saved in Contacts'
                        : 'LetsTalk User'}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => startAudioCall(detailContact)}
                      title="Audio Call"
                      aria-label="Audio Call"
                      className="w-11 h-11 rounded-full bg-[#E0F2FE] hover:bg-[#BAE6FD] text-[#0284C7] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Phone className="w-5 h-5 fill-[#0284C7]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => startVideoCall(detailContact)}
                      title="Video Call"
                      aria-label="Video Call"
                      className="w-11 h-11 rounded-full bg-[#EBF3FF] hover:bg-[#D7E8FF] text-[#0066FF] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <Video className="w-5 h-5 fill-[#0066FF]" />
                    </button>
                    <button
                      type="button"
                      onClick={() => openChatWithContact(detailContact)}
                      title="Chat"
                      aria-label="Chat"
                      className="w-11 h-11 rounded-full bg-[#F5F9FF] hover:bg-[#EBF3FF] border border-blue-100 text-[#0066FF] flex items-center justify-center transition-colors cursor-pointer"
                    >
                      <MessageSquare className="w-5 h-5" />
                    </button>
                  </div>
                </div>

                {/* Per-Contact Call History */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <h3 className="text-sm font-extrabold text-[#111827] uppercase tracking-wide">
                      Call History
                    </h3>
                    {contactCallLogs.length > 0 && (
                      <span className="text-xs font-semibold text-[#64748B]">
                        {contactCallLogs.length}{' '}
                        {contactCallLogs.length === 1 ? 'call' : 'calls'}
                      </span>
                    )}
                  </div>

                  {contactCallLogs.length === 0 ? (
                    <div className="bg-white rounded-[20px] px-5 py-8 border border-blue-100 text-center">
                      <Clock className="w-7 h-7 mx-auto text-[#94A3B8]" />
                      <p className="mt-2.5 text-sm font-bold text-[#111827]">
                        No call history yet
                      </p>
                      <p className="mt-0.5 text-xs text-[#64748B]">
                        Your audio and video calls with {detailContact.name} will appear here.
                      </p>
                    </div>
                  ) : (
                    <div className="bg-white rounded-[20px] border border-blue-100 divide-y divide-blue-50 overflow-hidden">
                      {contactCallLogs.map((log) => (
                        <div
                          key={log.id}
                          className="px-4 py-3 flex items-center justify-between gap-3"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <div
                              className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 ${
                                log.callType === 'video'
                                  ? 'bg-[#EBF3FF] text-[#0066FF]'
                                  : log.callType === 'incoming'
                                  ? 'bg-emerald-50 text-emerald-600'
                                  : 'bg-[#E0F2FE] text-[#0284C7]'
                              }`}
                            >
                              {log.callType === 'video' ? (
                                <Video className="w-4 h-4" />
                              ) : log.callType === 'incoming' ? (
                                <PhoneIncoming className="w-4 h-4" />
                              ) : (
                                <PhoneOutgoing className="w-4 h-4" />
                              )}
                            </div>
                            <div className="min-w-0">
                              <div className="text-sm font-bold text-[#111827]">
                                {log.callType === 'video'
                                  ? 'Video Call'
                                  : log.callType === 'incoming'
                                  ? 'Incoming Call'
                                  : 'Audio Call'}
                              </div>
                              <div className="text-xs font-medium text-[#64748B]">
                                {formatTimeWithAmPm(log.timeLabel)}
                              </div>
                            </div>
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              log.callType === 'video'
                                ? startVideoCall(detailContact)
                                : startAudioCall(detailContact)
                            }
                            aria-label={
                              log.callType === 'video' ? 'Call back with video' : 'Call back'
                            }
                            className="w-9 h-9 rounded-full hover:bg-blue-50 text-[#0066FF] flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            {log.callType === 'video' ? (
                              <Video className="w-4 h-4" />
                            ) : (
                              <Phone className="w-4 h-4" />
                            )}
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </motion.div>
          );
        })()}
      </AnimatePresence>



      {/* ======================================================
          FULL-SCREEN EDIT PROFILE PAGE (NAME, @USERNAME, BIO)
         ====================================================== */}
      <AnimatePresence>
        {showUsernameModal && (
          <motion.form
            key="edit-profile-fullscreen"
            initial={{ opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            exit={{ opacity: 0, x: 24 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            onSubmit={handleClaimUsername}
            className="fixed inset-0 z-50 bg-[#EEF5FF] flex flex-col overflow-hidden"
          >
            {/* Top Bar: Left Back Button, Center Title, Right Save Button */}
            <header className="w-full bg-white/95 backdrop-blur-md border-b border-blue-100 shrink-0">
              <div className="max-w-2xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
                {/* Left Corner: Back / Cancel Button */}
                <button
                  type="button"
                  onClick={() => setShowUsernameModal(false)}
                  aria-label="Back to Profile"
                  className="inline-flex items-center gap-1.5 px-3 py-2 -ml-1 rounded-xl text-[#111827] hover:bg-blue-50 active:scale-95 transition-all cursor-pointer font-bold text-sm"
                >
                  <ArrowLeft className="w-5 h-5 text-[#111827]" />
                  <span>Back</span>
                </button>

                {/* Center Title */}
                <h2 className="text-base sm:text-lg font-extrabold text-[#111827] tracking-tight">
                  Edit Profile
                </h2>

                {/* Right Corner: Single-Click Save Button */}
                <button
                  type="submit"
                  disabled={!isDraftAvailable}
                  className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl font-extrabold text-sm transition-all ${
                    isDraftAvailable
                      ? 'bg-[#0066FF] hover:bg-[#0055D4] active:scale-95 text-white cursor-pointer'
                      : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                  }`}
                >
                  <Check className="w-4 h-4 stroke-[2.5]" />
                  <span>Save</span>
                </button>
              </div>
            </header>

            {/* Full-Screen Scrollable Form Body */}
            <div className="flex-1 overflow-y-auto">
              <div className="max-w-2xl mx-auto px-4 sm:px-6 py-6 space-y-5">
                {/* Instagram-style Avatar Preview Card */}
                <div className="bg-white rounded-[24px] p-5 border border-blue-100 flex items-center gap-4">
                  {userPhotoUrl ? (
                    <img
                      src={userPhotoUrl}
                      alt={nameDraft || myName}
                      referrerPolicy="no-referrer"
                      className="w-16 h-16 sm:w-20 sm:h-20 rounded-full object-cover border-2 border-[#0066FF] shrink-0"
                    />
                  ) : (
                    <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-full bg-gradient-to-br from-[#3594FF] to-[#0055D4] flex items-center justify-center shrink-0">
                      <User className="w-8 h-8 sm:w-9 sm:h-9 text-white fill-white" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <div className="text-base sm:text-lg font-extrabold text-[#111827] truncate">
                      {nameDraft.trim() || myName || 'LetsTalk User'}
                    </div>
                    <div className="text-xs sm:text-sm font-mono font-bold text-[#0066FF] truncate mt-0.5">
                      @{cleanDraft || myUsername || 'username'}
                    </div>
                    {bioDraft.trim() && (
                      <p className="text-xs text-[#475569] font-medium line-clamp-2 mt-1.5 break-words">
                        {bioDraft.trim()}
                      </p>
                    )}
                  </div>
                </div>

                {/* Form Fields Container */}
                <div className="bg-white rounded-[24px] p-5 sm:p-6 border border-blue-100 space-y-5">
                  {/* 1. Edit Name */}
                  <div className="space-y-1.5">
                    <label className="block text-xs font-extrabold text-slate-600 uppercase tracking-wider">
                      Name
                    </label>
                    <div className="px-4 py-3 rounded-2xl border border-blue-200 bg-[#F5F9FF] focus-within:border-[#0066FF] focus-within:bg-white flex items-center gap-2.5 transition-colors">
                      <User className="w-4 h-4 text-[#0066FF] shrink-0" />
                      <input
                        type="text"
                        value={nameDraft}
                        maxLength={60}
                        onChange={(e) => setNameDraft(e.target.value)}
                        placeholder="Your display name"
                        className="flex-1 min-w-0 bg-transparent text-sm sm:text-base font-bold text-[#111827] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* 2. Edit @username */}
                  <div className="space-y-2">
                    <label className="block text-xs font-extrabold text-slate-600 uppercase tracking-wider">
                      Username
                    </label>
                    <div
                      className={`px-4 py-3 rounded-2xl border flex items-center gap-2.5 transition-colors ${
                        isDraftTaken
                          ? 'bg-rose-50/60 border-rose-300'
                          : isDraftAvailable
                          ? 'bg-emerald-50/50 border-emerald-300'
                          : 'bg-[#F5F9FF] border-blue-200'
                      }`}
                    >
                      <AtSign
                        className={`w-4 h-4 shrink-0 ${
                          isDraftTaken
                            ? 'text-rose-600'
                            : isDraftAvailable
                            ? 'text-emerald-600'
                            : 'text-[#0066FF]'
                        }`}
                      />
                      <input
                        type="text"
                        value={cleanDraft}
                        onChange={(e) => setUsernameDraft(sanitizeUsername(e.target.value))}
                        placeholder="enter_username"
                        className="flex-1 min-w-0 bg-transparent text-sm sm:text-base font-extrabold font-mono text-[#111827] focus:outline-none"
                      />
                    </div>

                    {/* Live Availability Status Message */}
                    {isDraftTooShort && (
                      <div className="flex items-center gap-2 text-xs font-bold text-amber-600 px-1">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>Username must be at least 3 characters</span>
                      </div>
                    )}

                    {cloudCheckingUsername && cleanDraft.length >= 3 && (
                      <div className="flex items-center gap-2 text-xs font-bold text-[#0066FF] px-1">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin shrink-0" />
                        <span>Checking @{cleanDraft} on LetsTalk...</span>
                      </div>
                    )}

                    {isDraftTaken && (
                      <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3.5 space-y-2">
                        <div className="flex items-center gap-2 text-xs font-extrabold text-rose-600">
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>@{cleanDraft} is already taken by another user!</span>
                        </div>

                        {usernameSuggestions.length > 0 && (
                          <div className="space-y-1.5">
                            <div className="text-[11px] font-semibold text-slate-600">
                              Available suggestions you can claim:
                            </div>
                            <div className="flex flex-wrap gap-1.5">
                              {usernameSuggestions.map((sug) => (
                                <button
                                  key={sug}
                                  type="button"
                                  onClick={() => setUsernameDraft(sug)}
                                  className="px-2.5 py-1 rounded-lg bg-white hover:bg-[#EBF3FF] border border-blue-200 text-[#0066FF] text-xs font-mono font-bold cursor-pointer"
                                >
                                  @{sug}
                                </button>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {isDraftAvailable && (
                      <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-600 px-1">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>
                          {isSameAsCurrent
                            ? `@${cleanDraft} is your current locked username`
                            : `@${cleanDraft} is available!`}
                        </span>
                      </div>
                    )}
                  </div>

                  {/* 3. Edit Bio */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="block text-xs font-extrabold text-slate-600 uppercase tracking-wider">
                        Bio
                      </label>
                      <span className="text-xs font-bold text-slate-400">
                        {bioDraft.length}/150
                      </span>
                    </div>
                    <textarea
                      rows={4}
                      value={bioDraft}
                      maxLength={150}
                      onChange={(e) => setBioDraft(e.target.value.slice(0, 150))}
                      placeholder="Write a bio about yourself..."
                      className="w-full px-4 py-3 rounded-2xl border border-blue-200 bg-[#F5F9FF] focus:border-[#0066FF] focus:bg-white text-sm sm:text-base font-medium text-[#111827] placeholder:text-slate-400 focus:outline-none resize-none transition-colors"
                    />
                  </div>
                </div>
              </div>
            </div>
          </motion.form>
        )}
      </AnimatePresence>

      {/* ======================================================
          LOG OUT CONFIRMATION POPUP MODAL (Log Out / Cancel)
         ====================================================== */}
      <AnimatePresence>
        {showLogoutConfirmModal && (
          <motion.div
            key="logout-confirm-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setShowLogoutConfirmModal(false)}
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.div
              key="logout-confirm-card"
              initial={{ opacity: 0, scale: 0.94, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 10 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-white rounded-[26px] border border-blue-100 p-5 shadow-2xl space-y-4 text-center"
            >
              <div className="w-12 h-12 mx-auto rounded-full bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center">
                <LogOut className="w-6 h-6" />
              </div>

              <div className="space-y-1">
                <h3 className="text-lg font-extrabold text-[#111827]">
                  Log Out of LetsTalk?
                </h3>
                <p className="text-xs font-medium text-[#526074]">
                  Are you sure you want to log out of your Google account ({formatUsername(myUsername)})?
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowLogoutConfirmModal(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F5F9FF] hover:bg-[#EBF3FF] border border-blue-100 text-[#111827] font-bold text-sm transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleSignOut}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Log Out</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ======================================================
          CLEAR CALL HISTORY CONFIRMATION POPUP MODAL (No / Yes)
         ====================================================== */}
      <AnimatePresence>
        {showClearHistoryConfirmModal && (
          <motion.div
            key="clear-history-confirm-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => setShowClearHistoryConfirmModal(false)}
            className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.div
              key="clear-history-confirm-card"
              initial={{ opacity: 0, scale: 0.94, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 10 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-white rounded-[26px] border border-blue-100 p-5 shadow-2xl space-y-4 text-center"
            >
              <div className="w-12 h-12 mx-auto rounded-full bg-rose-50 border border-rose-100 text-rose-600 flex items-center justify-center">
                <Clock className="w-6 h-6" />
              </div>

              <div className="space-y-1">
                <h3 className="text-lg font-extrabold text-[#111827]">
                  Clear Call History?
                </h3>
                <p className="text-xs font-medium text-[#526074]">
                  Are you sure you want to delete all call history from your device?
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => setShowClearHistoryConfirmModal(false)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F5F9FF] hover:bg-[#EBF3FF] border border-blue-100 text-[#111827] font-bold text-sm transition-colors cursor-pointer"
                >
                  No
                </button>
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setCallHistory([]);
                    saveCallHistory([]);
                    setShowClearHistoryConfirmModal(false);
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-bold text-sm flex items-center justify-center transition-colors cursor-pointer"
                >
                  Yes
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Fixed 5-Tab Bottom Bar: Home | Contacts | Talkie | Chat | Profile */}
      <nav
        aria-label="Bottom Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-blue-100 grid grid-cols-5 items-center h-16 px-1"
      >
        <button
          type="button"
          onClick={() => {
            if (activeScreen === 'walkie-talkie') leaveWalkieRoom();
            setActiveScreen('main');
            setActiveTab('home');
          }}
          className={`relative flex flex-col items-center justify-center h-full cursor-pointer ${
            activeScreen === 'main' && activeTab === 'home' ? 'text-[#0066FF]' : 'text-[#526074]'
          }`}
        >
          <Home
            className={`w-5 h-5 ${
              activeScreen === 'main' && activeTab === 'home' ? 'fill-[#0066FF]' : ''
            }`}
          />
          <span className="text-[11px] font-bold mt-0.5">Home</span>
          {activeScreen === 'main' && activeTab === 'home' && (
            <span className="absolute bottom-0 left-3 right-3 h-[3px] rounded-full bg-[#0066FF]" />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            if (activeScreen === 'walkie-talkie') leaveWalkieRoom();
            setActiveScreen('main');
            setActiveTab('contacts');
          }}
          className={`relative flex flex-col items-center justify-center h-full cursor-pointer ${
            activeScreen === 'main' && activeTab === 'contacts' ? 'text-[#0066FF]' : 'text-[#526074]'
          }`}
        >
          <Users className="w-5 h-5" />
          <span className="text-[11px] font-semibold mt-0.5">Contacts</span>
          {activeScreen === 'main' && activeTab === 'contacts' && (
            <span className="absolute bottom-0 left-3 right-3 h-[3px] rounded-full bg-[#0066FF]" />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            if (activeScreen === 'walkie-talkie') leaveWalkieRoom();
            setActiveScreen('main');
            setActiveTab('talkie');
          }}
          className={`relative flex flex-col items-center justify-center h-full cursor-pointer ${
            (activeScreen === 'main' && activeTab === 'talkie') ||
            activeScreen === 'walkie-talkie'
              ? 'text-[#0066FF]'
              : 'text-[#526074]'
          }`}
        >
          <div className="relative">
            <Radio className="w-5 h-5" />
            {liveWalkiePeerCount > 0 && (
              <span className="absolute -top-0.5 -right-1 w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            )}
          </div>
          <span className="text-[11px] font-semibold mt-0.5">Talkie</span>
          {((activeScreen === 'main' && activeTab === 'talkie') ||
            activeScreen === 'walkie-talkie') && (
            <span className="absolute bottom-0 left-3 right-3 h-[3px] rounded-full bg-[#0066FF]" />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            if (activeScreen === 'walkie-talkie') leaveWalkieRoom();
            setActiveChatContact(null);
            setActiveScreen('main');
            setActiveTab('chat');
          }}
          className={`relative flex flex-col items-center justify-center h-full cursor-pointer ${
            activeScreen === 'main' && activeTab === 'chat' ? 'text-[#0066FF]' : 'text-[#526074]'
          }`}
        >
          <div className="relative">
            <MessageSquare className="w-5 h-5" />
            {unreadChatCount > 0 && (
              <span className="absolute -top-0.5 -right-1 w-2.5 h-2.5 rounded-full bg-red-500 border border-white animate-pulse" />
            )}
          </div>
          <span className="text-[11px] font-semibold mt-0.5">Chat</span>
          {activeScreen === 'main' && activeTab === 'chat' && (
            <span className="absolute bottom-0 left-3 right-3 h-[3px] rounded-full bg-[#0066FF]" />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            if (activeScreen === 'walkie-talkie') leaveWalkieRoom();
            setActiveScreen('main');
            setActiveTab('profile');
            window.scrollTo(0, 0);
            document.documentElement.scrollTop = 0;
            document.body.scrollTop = 0;
          }}
          className={`relative flex flex-col items-center justify-center h-full cursor-pointer ${
            activeScreen === 'main' && activeTab === 'profile' ? 'text-[#0066FF]' : 'text-[#526074]'
          }`}
        >
          <User
            className={`w-5 h-5 ${
              activeScreen === 'main' && activeTab === 'profile' ? 'fill-[#0066FF]' : ''
            }`}
          />
          <span className="text-[11px] font-semibold mt-0.5">Profile</span>
          {activeScreen === 'main' && activeTab === 'profile' && (
            <span className="absolute bottom-0 left-3 right-3 h-[3px] rounded-full bg-[#0066FF]" />
          )}
        </button>
      </nav>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <LetsTalkAppContent />
    </ErrorBoundary>
  );
}
