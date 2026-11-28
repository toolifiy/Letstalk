import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Phone,
  Video,
  Bell,
  Copy,
  Check,
  Home,
  Users,
  MoreVertical,
  MessageSquare,
  ShieldCheck,
  Mic,
  MicOff,
  Volume2,
  VolumeX,
  Sun,
  VideoOff,
  PhoneOff,
  ArrowLeft,
  Sliders,
  Sparkles,
  RefreshCw,
  PhoneIncoming,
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
} from 'lucide-react';

type BottomTab = 'home' | 'contacts' | 'chat';
type ActiveScreen = 'main' | 'incoming' | 'audio-call' | 'video-call' | 'settings';
type NetworkQuality = 'excellent' | 'medium' | 'weak';

interface ContactItem {
  id: string;
  name: string;
  username: string;
  initial: string;
  avatarColor: string;
}

const AVATAR_COLORS = [
  'bg-[#0066FF]',
  'bg-[#2563EB]',
  'bg-[#0284C7]',
  'bg-[#4F46E5]',
  'bg-[#0D9488]',
];

const MY_USERNAME_STORAGE_KEY = 'letstalk_permanent_username_v1';
const TAKEN_USERNAMES_REGISTRY_KEY = 'letstalk_taken_usernames_registry_v1';

// Pre-registered usernames in the global registry to demonstrate "Already Taken" validation
const DEFAULT_TAKEN_USERNAMES = [
  'rahul',
  'imran',
  'admin',
  'letstalk',
  'king',
  'arjun',
  'zoya',
  'rohit',
];

function sanitizeUsername(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^@+/, '')
    .replace(/[^a-z0-9_.]/g, '')
    .slice(0, 20);
}

function formatUsername(username: string): string {
  const clean = sanitizeUsername(username);
  return clean ? `@${clean}` : '@user';
}

function loadTakenUsernamesRegistry(): string[] {
  try {
    const raw = localStorage.getItem(TAKEN_USERNAMES_REGISTRY_KEY);
    const parsed: string[] = raw ? JSON.parse(raw) : [];
    const merged = new Set<string>([...DEFAULT_TAKEN_USERNAMES, ...parsed.map(sanitizeUsername)]);
    return Array.from(merged).filter(Boolean);
  } catch {
    return DEFAULT_TAKEN_USERNAMES;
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
    const defaultUser = 'sameer_choudhary';
    localStorage.setItem(MY_USERNAME_STORAGE_KEY, defaultUser);
    const registry = loadTakenUsernamesRegistry();
    if (!registry.includes(defaultUser)) {
      saveTakenUsernamesRegistry([...registry, defaultUser]);
    }
    return defaultUser;
  } catch {
    return 'sameer_choudhary';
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

function LetsTalkLogo({ size = 'md' }: { size?: 'md' | 'lg' }) {
  const dim = size === 'lg' ? 'w-20 h-20' : 'w-11 h-11';
  return (
    <div className={`${dim} shrink-0 flex items-center justify-center`}>
      <img
        src="/letstalk-logo.svg"
        alt="LetsTalk Logo"
        className="w-full h-full object-contain"
      />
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

export default function App() {
  const [isSignedIn, setIsSignedIn] = useState(true);
  const [userEmail] = useState('sameerchoudhary0963@gmail.com');
  const [myName] = useState('Sameer Choudhary');

  // Unique @username state & Global Taken Usernames Registry
  const [myUsername, setMyUsername] = useState<string>(() => getOrIssueInitialUsername());
  const [takenUsernames, setTakenUsernames] = useState<string[]>(() => loadTakenUsernamesRegistry());

  // Claim / Check @username modal state
  const [showUsernameModal, setShowUsernameModal] = useState(false);
  const [usernameDraft, setUsernameDraft] = useState('');
  const [usernameSavedSuccess, setUsernameSavedSuccess] = useState(false);

  const [activeTab, setActiveTab] = useState<BottomTab>('home');
  const [activeScreen, setActiveScreen] = useState<ActiveScreen>('main');
  const [networkQuality, setNetworkQuality] = useState<NetworkQuality>('excellent');
  const [contacts, setContacts] = useState<ContactItem[]>([]);
  const [selectedContact, setSelectedContact] = useState<ContactItem>({
    id: 'default',
    name: 'Direct Call',
    username: myUsername,
    initial: 'C',
    avatarColor: 'bg-[#0066FF]',
  });

  const [copiedUsername, setCopiedUsername] = useState(false);
  const [searchUsernameQuery, setSearchUsernameQuery] = useState('');
  const [openMenuId, setOpenMenuId] = useState<string | null>(null);

  // Slide-up Bottom @username Search & Call Sheet state
  const [isSearchSheetOpen, setIsSearchSheetOpen] = useState(false);

  // Add contact modal UI state
  const [showAddModal, setShowAddModal] = useState(false);
  const [newContactName, setNewContactName] = useState('');
  const [newContactUsername, setNewContactUsername] = useState('');

  // In-call UI preview toggles
  const [isMuted, setIsMuted] = useState(false);
  const [isSpeakerOn, setIsSpeakerOn] = useState(true);
  const [isLoudBoost, setIsLoudBoost] = useState(true);
  const [isNoiseCut, setIsNoiseCut] = useState(true);
  const [isLowLight, setIsLowLight] = useState(false);
  const [isAudioOnly, setIsAudioOnly] = useState(false);
  const [isCameraOff, setIsCameraOff] = useState(false);

  // Shared Web Audio Context for subtle UI click feedback
  const audioCtxRef = useRef<AudioContext | null>(null);

  // Monitor real browser network connection quality + allow click-to-cycle preview
  useEffect(() => {
    const updateFromNavigator = () => {
      if (!navigator.onLine) {
        setNetworkQuality('weak');
        return;
      }
      const conn = (
        navigator as unknown as {
          connection?: {
            effectiveType?: string;
            rtt?: number;
          };
        }
      ).connection;

      if (conn) {
        const eff = conn.effectiveType || '4g';
        const rtt = conn.rtt ?? 40;
        if (eff === 'slow-2g' || eff === '2g' || rtt > 350) {
          setNetworkQuality('weak');
        } else if (eff === '3g' || rtt > 150) {
          setNetworkQuality('medium');
        } else {
          setNetworkQuality('excellent');
        }
      }
    };

    updateFromNavigator();
    window.addEventListener('online', updateFromNavigator);
    window.addEventListener('offline', updateFromNavigator);
    return () => {
      window.removeEventListener('online', updateFromNavigator);
      window.removeEventListener('offline', updateFromNavigator);
    };
  }, []);

  const playTapSound = (freq1 = 770, freq2 = 1336) => {
    try {
      const AudioContextClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioContextClass) return;

      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioContextClass();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        ctx.resume();
      }

      const now = ctx.currentTime;
      const duration = 0.08;

      const osc1 = ctx.createOscillator();
      const osc2 = ctx.createOscillator();
      const gainNode = ctx.createGain();

      osc1.type = 'sine';
      osc2.type = 'sine';
      osc1.frequency.setValueAtTime(freq1, now);
      osc2.frequency.setValueAtTime(freq2, now);

      gainNode.gain.setValueAtTime(0.001, now);
      gainNode.gain.exponentialRampToValueAtTime(0.11, now + 0.008);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, now + duration);

      osc1.connect(gainNode);
      osc2.connect(gainNode);
      gainNode.connect(ctx.destination);

      osc1.start(now);
      osc2.start(now);
      osc1.stop(now + duration);
      osc2.stop(now + duration);
    } catch {
      // Ignore audio errors if blocked
    }
  };

  const handleCopyUsername = () => {
    try {
      navigator.clipboard?.writeText(formatUsername(myUsername));
    } catch {
      // Fallback
    }
    setCopiedUsername(true);
    setTimeout(() => setCopiedUsername(false), 1800);
  };

  const cycleNetworkQuality = () => {
    setNetworkQuality((prev) =>
      prev === 'excellent' ? 'medium' : prev === 'medium' ? 'weak' : 'excellent'
    );
  };

  // Live @username availability evaluation
  const cleanDraft = sanitizeUsername(usernameDraft);
  const takenSet = new Set<string>(
    [...takenUsernames, ...contacts.map((c) => sanitizeUsername(c.username))].filter(Boolean)
  );
  const isSameAsCurrent = cleanDraft === myUsername;
  const isDraftTooShort = cleanDraft.length > 0 && cleanDraft.length < 3;
  const isDraftTaken = cleanDraft.length >= 3 && !isSameAsCurrent && takenSet.has(cleanDraft);
  const isDraftAvailable = cleanDraft.length >= 3 && (isSameAsCurrent || !takenSet.has(cleanDraft));
  const usernameSuggestions = isDraftTaken
    ? generateAvailableSuggestions(cleanDraft, takenSet)
    : [];

  const handleClaimUsername = (e: React.FormEvent) => {
    e.preventDefault();
    if (!isDraftAvailable || cleanDraft.length < 3) return;

    playTapSound(852, 1477);
    const updatedRegistry = Array.from(new Set([...takenUsernames, cleanDraft]));
    setTakenUsernames(updatedRegistry);
    saveTakenUsernamesRegistry(updatedRegistry);
    setMyUsername(cleanDraft);
    try {
      localStorage.setItem(MY_USERNAME_STORAGE_KEY, cleanDraft);
    } catch {
      // Ignore storage errors
    }
    setUsernameSavedSuccess(true);
    setTimeout(() => {
      setUsernameSavedSuccess(false);
      setShowUsernameModal(false);
    }, 900);
  };

  const openClaimUsernameModal = () => {
    setUsernameDraft(myUsername);
    setUsernameSavedSuccess(false);
    setShowUsernameModal(true);
  };

  const startAudioCall = (contact?: ContactItem) => {
    setOpenMenuId(null);
    setIsSearchSheetOpen(false);
    const cleanQuery = sanitizeUsername(searchUsernameQuery);
    if (contact) {
      setSelectedContact(contact);
    } else if (cleanQuery) {
      const existingContact = contacts.find((c) => sanitizeUsername(c.username) === cleanQuery);
      setSelectedContact(
        existingContact || {
          id: 'searched',
          name: formatUsername(cleanQuery),
          username: cleanQuery,
          initial: cleanQuery.charAt(0).toUpperCase(),
          avatarColor: 'bg-[#0284C7]',
        }
      );
    } else if (contacts.length > 0) {
      setSelectedContact(contacts[0]);
    } else {
      setSelectedContact({
        id: 'direct',
        name: 'Audio Call',
        username: myUsername,
        initial: 'A',
        avatarColor: 'bg-[#0066FF]',
      });
    }
    setActiveScreen('audio-call');
  };

  const startVideoCall = (contact?: ContactItem) => {
    setOpenMenuId(null);
    setIsSearchSheetOpen(false);
    const cleanQuery = sanitizeUsername(searchUsernameQuery);
    if (contact) {
      setSelectedContact(contact);
    } else if (cleanQuery) {
      const existingContact = contacts.find((c) => sanitizeUsername(c.username) === cleanQuery);
      setSelectedContact(
        existingContact || {
          id: 'searched',
          name: formatUsername(cleanQuery),
          username: cleanQuery,
          initial: cleanQuery.charAt(0).toUpperCase(),
          avatarColor: 'bg-[#0066FF]',
        }
      );
    } else if (contacts.length > 0) {
      setSelectedContact(contacts[0]);
    } else {
      setSelectedContact({
        id: 'direct',
        name: 'Video Call',
        username: myUsername,
        initial: 'V',
        avatarColor: 'bg-[#0055D4]',
      });
    }
    setActiveScreen('video-call');
  };

  const openIncoming = (contact?: ContactItem) => {
    setOpenMenuId(null);
    setIsSearchSheetOpen(false);
    setSelectedContact(
      contact ||
        contacts[0] || {
          id: 'incoming',
          name: 'Incoming Caller',
          username: 'rahul',
          initial: 'R',
          avatarColor: 'bg-[#0066FF]',
        }
    );
    setActiveScreen('incoming');
  };

  const handleAddContact = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = newContactName.trim();
    const cleanUser = sanitizeUsername(newContactUsername);
    if (!trimmedName || cleanUser.length < 3) return;

    const item: ContactItem = {
      id: Date.now().toString(),
      name: trimmedName,
      username: cleanUser,
      initial: trimmedName.charAt(0).toUpperCase(),
      avatarColor: AVATAR_COLORS[contacts.length % AVATAR_COLORS.length],
    };

    // Also lock this contact's @username into the registry so duplicates are prevented
    const updatedRegistry = Array.from(new Set([...takenUsernames, cleanUser]));
    setTakenUsernames(updatedRegistry);
    saveTakenUsernamesRegistry(updatedRegistry);

    setContacts((prev) => [item, ...prev]);
    setSelectedContact(item);
    setNewContactName('');
    setNewContactUsername('');
    setShowAddModal(false);
  };

  const handleDeleteContact = (id: string) => {
    setContacts((prev) => prev.filter((c) => c.id !== id));
    setOpenMenuId(null);
  };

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

  // ======================================================
  // GMAIL SIGN-IN SCREEN
  // ======================================================
  if (!isSignedIn) {
    return (
      <div className="min-h-screen bg-white text-[#111827] flex items-center justify-center p-4">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.22 }}
          className="w-full max-w-md bg-white rounded-[32px] p-7 sm:p-9 border border-blue-100 text-center space-y-7"
        >
          <div className="flex flex-col items-center">
            <LetsTalkLogo size="lg" />
            <div className="mt-4 text-3xl font-extrabold tracking-tight">
              <span className="text-[#111827]">Lets</span>
              <span className="text-[#0066FF]">Talk</span>
            </div>
            <p className="mt-1 text-sm font-medium text-[#4B5563]">
              Talk Freely, Stay Connected
            </p>
          </div>

          <div className="rounded-2xl bg-[#F5F9FF] p-4 space-y-2.5 text-left border border-blue-100">
            <div className="flex items-center gap-3 text-sm font-semibold text-[#111827]">
              <div className="w-8 h-8 rounded-full bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center shrink-0">
                <AtSign className="w-4 h-4" />
              </div>
              <span>Permanent Unique @username Identity</span>
            </div>
            <div className="flex items-center gap-3 text-sm font-semibold text-[#111827]">
              <div className="w-8 h-8 rounded-full bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center shrink-0">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <span>Locked to your Gmail — never taken by anyone else</span>
            </div>
            <div className="flex items-center gap-3 text-sm font-semibold text-[#111827]">
              <div className="w-8 h-8 rounded-full bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center shrink-0">
                <Phone className="w-4 h-4" />
              </div>
              <span>Free HD Audio, Video &amp; Instant Chat</span>
            </div>
          </div>

          <div className="space-y-3">
            <button
              type="button"
              onClick={() => {
                setIsSignedIn(true);
                setActiveScreen('main');
                setActiveTab('home');
                openClaimUsernameModal();
              }}
              className="w-full min-h-[54px] px-5 py-3 rounded-2xl bg-[#0066FF] hover:bg-[#0055D4] active:scale-[0.99] text-white font-bold text-base flex items-center justify-center gap-3 transition-all cursor-pointer"
            >
              <div className="w-7 h-7 rounded-full bg-white flex items-center justify-center shrink-0">
                <GoogleIcon className="w-4 h-4" />
              </div>
              <span>Continue with Google</span>
            </button>

            <p className="text-xs text-[#64748B]">
              Sign in with Gmail to claim and lock your unique @username
            </p>
          </div>
        </motion.div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-white text-[#111827] flex flex-col overflow-x-hidden">
      {/* Main Header */}
      <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-md border-b border-blue-100">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 pt-3.5 pb-3 flex items-center justify-between gap-4">
          {/* Left: LetsTalk Logo & Subtitle */}
          <button
            type="button"
            onClick={() => {
              setActiveScreen('main');
              setActiveTab('home');
            }}
            className="flex items-center gap-3 text-left cursor-pointer shrink-0 min-w-0"
          >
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
          </button>

          {/* Desktop Navigation Links */}
          <nav className="hidden md:flex items-center gap-6 text-sm font-semibold text-slate-600">
            <button
              type="button"
              onClick={() => {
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
                setActiveScreen('main');
                setActiveTab('chat');
              }}
              className={`whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                activeScreen === 'main' && activeTab === 'chat'
                  ? 'text-[#0066FF]'
                  : 'hover:text-slate-900'
              }`}
            >
              Chat
            </button>
          </nav>

          {/* Right: Bell & Settings Button */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openIncoming()}
              aria-label="Notifications"
              className="relative min-w-[42px] min-h-[42px] flex items-center justify-center rounded-full hover:bg-blue-50 transition-colors cursor-pointer"
            >
              <Bell className="w-6 h-6 text-[#111827]" strokeWidth={2} />
              <span className="absolute top-2.5 right-2.5 w-2.5 h-2.5 rounded-full bg-[#0066FF] ring-2 ring-white" />
            </button>

            <button
              type="button"
              onClick={() =>
                setActiveScreen((prev) => (prev === 'settings' ? 'main' : 'settings'))
              }
              aria-label="Settings"
              className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors shrink-0 cursor-pointer ${
                activeScreen === 'settings'
                  ? 'bg-[#0055D4] text-white'
                  : 'bg-[#0066FF] hover:bg-[#0055D4] text-white'
              }`}
            >
              <Settings className="w-5 h-5" strokeWidth={2.2} />
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area with Smooth Section-to-Section Transitions */}
      <main className="flex-1 w-full max-w-3xl mx-auto px-4 sm:px-6 pt-3 pb-36 md:pb-24">
        <AnimatePresence mode="wait">
          {/* ======================================================
              HOME TAB
             ====================================================== */}
          {activeScreen === 'main' && activeTab === 'home' && (
            <motion.div
              key="tab-home"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="space-y-4"
            >
              {/* Dynamic Connection Quality Bar (Tap to test Excellent Green / Good Blue / Weak Red) */}
              <button
                type="button"
                onClick={cycleNetworkQuality}
                title="Tap to preview Excellent (Green), Medium (Blue), or Weak (Red) network states"
                className={`w-full rounded-full bg-gradient-to-r ${networkBarConfig.containerClass} border px-3.5 sm:px-5 py-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <DynamicSignalBarsIcon quality={networkQuality} />
                  <span className={`text-xs sm:text-sm font-bold ${networkBarConfig.textClass} truncate`}>
                    {networkBarConfig.label}
                  </span>
                </div>

                <div className={`h-4 w-px ${networkBarConfig.dividerClass} shrink-0`} />

                <div className="flex items-center gap-1.5 min-w-0">
                  <ShieldCheck className={`w-4 h-4 ${networkBarConfig.shieldClass} shrink-0`} />
                  <span className="text-xs sm:text-sm font-semibold text-[#334155] truncate">
                    Secure Call
                  </span>
                </div>

                <div className={`h-4 w-px ${networkBarConfig.dividerClass} shrink-0`} />

                <div
                  className={`px-2 py-0.5 rounded-md ${networkBarConfig.badgeClass} text-[11px] font-extrabold tracking-wide shrink-0`}
                >
                  {networkBarConfig.badgeText}
                </div>
              </button>

              {/* Permanent Unique @username Bar right below the Network Bar */}
              <div className="w-full rounded-2xl bg-[#F8FAFF] border border-blue-100 px-3.5 sm:px-4 py-2.5 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <AtSign className="w-4 h-4 text-[#0066FF] shrink-0" />
                  <span className="text-xs sm:text-sm font-bold text-[#4B5563] whitespace-nowrap">
                    Username:
                  </span>
                  <span className="font-mono font-extrabold text-sm sm:text-base text-[#0055D4] truncate">
                    {formatUsername(myUsername)}
                  </span>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={openClaimUsernameModal}
                    className="min-h-[34px] px-2.5 py-1 rounded-xl bg-[#EBF3FF] hover:bg-[#D7E8FF] text-[#0066FF] text-xs font-extrabold transition-colors cursor-pointer"
                  >
                    Change
                  </button>

                  <button
                    type="button"
                    onClick={handleCopyUsername}
                    className="min-h-[34px] px-2.5 py-1 rounded-xl bg-white hover:bg-[#EBF3FF] border border-blue-200 text-[#0066FF] text-xs font-bold flex items-center gap-1 transition-colors cursor-pointer"
                  >
                    {copiedUsername ? (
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

              {/* Your Contacts Section */}
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between px-0.5">
                  <h2 className="text-[19px] sm:text-[20px] font-extrabold text-[#111827]">
                    Your Contacts
                  </h2>
                  <button
                    type="button"
                    onClick={() => setShowAddModal(true)}
                    className="flex items-center gap-1.5 text-sm font-bold text-[#0066FF] hover:text-[#0055D4] cursor-pointer min-h-[40px] px-2.5 rounded-xl hover:bg-[#EBF3FF]"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Add Contact</span>
                  </button>
                </div>

                {contacts.length === 0 ? (
                  <div className="bg-white rounded-[22px] p-8 border border-blue-100 text-center">
                    <div className="w-14 h-14 mx-auto rounded-full bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center">
                      <Users className="w-7 h-7" />
                    </div>
                    <h3 className="mt-3.5 text-base font-extrabold text-[#111827]">
                      No contacts added yet
                    </h3>
                    <p className="mt-1 text-xs font-medium text-[#526074]">
                      Save a friend&apos;s @username for one-tap HD audio and video calling
                    </p>
                    <button
                      type="button"
                      onClick={() => setShowAddModal(true)}
                      className="mt-4 min-h-[44px] px-5 py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#0055D4] text-white text-sm font-bold inline-flex items-center gap-2 transition-colors cursor-pointer"
                    >
                      <UserPlus className="w-4 h-4" />
                      <span>Add First Contact</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {contacts.map((contact) => (
                      <div
                        key={contact.id}
                        className="relative bg-white rounded-[20px] px-3.5 py-3 border border-blue-100 flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3.5 min-w-0">
                          <div
                            className={`w-12 h-12 rounded-full ${contact.avatarColor} text-white font-bold text-xl flex items-center justify-center shrink-0`}
                          >
                            {contact.initial}
                          </div>

                          <div className="min-w-0">
                            <div className="text-[16px] font-bold text-[#111827] truncate leading-snug">
                              {contact.name}
                            </div>
                            <div className="mt-0.5 text-[12.5px] font-semibold text-[#0066FF] font-mono truncate">
                              {formatUsername(contact.username)}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => startAudioCall(contact)}
                            aria-label={`Audio call ${contact.name}`}
                            className="w-11 h-11 rounded-full bg-[#E0F2FE] hover:bg-[#BAE6FD] text-[#0284C7] flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Phone className="w-5 h-5 fill-[#0284C7]" />
                          </button>

                          <button
                            type="button"
                            onClick={() => startVideoCall(contact)}
                            aria-label={`Video call ${contact.name}`}
                            className="w-11 h-11 rounded-full bg-[#EBF3FF] hover:bg-[#D7E8FF] text-[#0066FF] flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <Video className="w-5 h-5 fill-[#0066FF]" />
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              setOpenMenuId((prev) => (prev === contact.id ? null : contact.id))
                            }
                            aria-label={`More options for ${contact.name}`}
                            className="w-8 h-11 rounded-full hover:bg-blue-50 text-[#64748B] flex items-center justify-center transition-colors cursor-pointer"
                          >
                            <MoreVertical className="w-5 h-5" />
                          </button>
                        </div>

                        {openMenuId === contact.id && (
                          <div className="absolute right-4 top-16 z-20 w-44 bg-white rounded-2xl shadow-lg border border-blue-100 py-1.5 text-sm">
                            <button
                              type="button"
                              onClick={() => openIncoming(contact)}
                              className="w-full px-4 py-2.5 text-left font-semibold text-slate-700 hover:bg-blue-50 flex items-center gap-2.5 cursor-pointer"
                            >
                              <PhoneIncoming className="w-4 h-4 text-[#0066FF]" />
                              <span>Incoming UI</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteContact(contact.id)}
                              className="w-full px-4 py-2.5 text-left font-semibold text-rose-600 hover:bg-rose-50 flex items-center gap-2.5 cursor-pointer"
                            >
                              <X className="w-4 h-4" />
                              <span>Remove</span>
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </motion.div>
          )}

          {/* ======================================================
              CONTACTS TAB (2ND TAB)
             ====================================================== */}
          {activeScreen === 'main' && activeTab === 'contacts' && (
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
                  onClick={() => setShowAddModal(true)}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-[#0066FF] hover:bg-[#0055D4] text-white text-sm font-bold flex items-center gap-2 cursor-pointer"
                >
                  <UserPlus className="w-4 h-4" />
                  <span>Add Contact</span>
                </button>
              </div>

              {contacts.length === 0 ? (
                <div className="bg-white rounded-[24px] p-10 border border-blue-100 text-center">
                  <div className="w-16 h-16 mx-auto rounded-full bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center">
                    <Users className="w-8 h-8" />
                  </div>
                  <h3 className="mt-4 text-lg font-extrabold text-[#111827]">
                    Your contact list is empty
                  </h3>
                  <p className="mt-1 text-sm text-[#526074]">
                    Add contacts by name and @username to call them instantly.
                  </p>
                  <button
                    type="button"
                    onClick={() => setShowAddModal(true)}
                    className="mt-5 min-h-[48px] px-6 py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#0055D4] text-white font-bold text-sm inline-flex items-center gap-2 cursor-pointer"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>Add Contact</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {contacts.map((contact) => (
                    <div
                      key={contact.id}
                      className="bg-white rounded-[20px] px-4 py-3.5 border border-blue-100 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3.5 min-w-0">
                        <div
                          className={`w-12 h-12 rounded-full ${contact.avatarColor} text-white font-bold text-xl flex items-center justify-center shrink-0`}
                        >
                          {contact.initial}
                        </div>
                        <div className="min-w-0">
                          <div className="text-base font-bold text-[#111827] truncate">
                            {contact.name}
                          </div>
                          <div className="text-xs font-mono font-semibold text-[#0066FF] truncate">
                            {formatUsername(contact.username)}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => startAudioCall(contact)}
                          className="w-11 h-11 rounded-full bg-[#E0F2FE] text-[#0284C7] flex items-center justify-center cursor-pointer"
                        >
                          <Phone className="w-5 h-5 fill-[#0284C7]" />
                        </button>
                        <button
                          type="button"
                          onClick={() => startVideoCall(contact)}
                          className="w-11 h-11 rounded-full bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center cursor-pointer"
                        >
                          <Video className="w-5 h-5 fill-[#0066FF]" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* ======================================================
              CHAT TAB (3RD TAB)
             ====================================================== */}
          {activeScreen === 'main' && activeTab === 'chat' && (
            <motion.div
              key="tab-chat"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -10 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="max-w-2xl mx-auto space-y-4"
            >
              <h2 className="text-xl font-extrabold text-[#111827] px-1">Chat</h2>
              <div className="bg-white rounded-[24px] p-10 border border-blue-100 text-center">
                <div className="w-16 h-16 mx-auto rounded-full bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center">
                  <MessageSquare className="w-8 h-8" />
                </div>
                <h3 className="mt-4 text-lg font-extrabold text-[#111827]">No messages yet</h3>
                <p className="mt-1 text-sm text-[#526074]">
                  Add a contact or search by @username to start chatting.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    playTapSound();
                    setIsSearchSheetOpen(true);
                  }}
                  className="mt-5 min-h-[48px] px-6 py-2.5 rounded-xl bg-[#0066FF] hover:bg-[#0055D4] text-white font-bold text-sm cursor-pointer"
                >
                  Search @username
                </button>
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

              <section className="bg-white rounded-[24px] p-5 border border-blue-100 space-y-3.5">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-16 h-16 rounded-full bg-gradient-to-br from-[#3594FF] to-[#0055D4] flex items-center justify-center shrink-0">
                      <User className="w-8 h-8 text-white fill-white" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="text-[19px] font-extrabold text-[#111827] truncate leading-snug">
                        {myName}
                      </h3>
                      <div className="mt-0.5 flex items-center gap-1.5 text-xs font-medium text-[#526074] truncate">
                        <GoogleIcon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{userEmail}</span>
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={handleCopyUsername}
                    aria-label="Copy Username"
                    className="min-w-[44px] min-h-[44px] rounded-xl hover:bg-blue-50 flex items-center justify-center text-[#0066FF] transition-colors cursor-pointer shrink-0"
                  >
                    {copiedUsername ? (
                      <Check className="w-6 h-6 text-[#0066FF]" />
                    ) : (
                      <Copy className="w-6 h-6" strokeWidth={1.8} />
                    )}
                  </button>
                </div>

                <div className="pt-3 border-t border-blue-50 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2">
                    <span className="text-sm font-semibold text-[#4B5563]">Your Username:</span>
                    <span className="px-2.5 py-0.5 rounded-lg bg-[#EBF3FF] text-[#0055D4] font-extrabold font-mono text-base">
                      {formatUsername(myUsername)}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={openClaimUsernameModal}
                    className="px-3 py-1 rounded-lg bg-[#0066FF] hover:bg-[#0055D4] text-white text-xs font-bold cursor-pointer"
                  >
                    Change @username
                  </button>
                </div>
              </section>

              <div className="bg-white rounded-[24px] divide-y divide-blue-50 border border-blue-100 overflow-hidden">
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
                      <div className="font-bold text-sm text-[#111827]">Unique @username Registry Lock</div>
                      <div className="text-xs text-slate-500">
                        {takenUsernames.length} usernames locked in global registry
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-bold text-[#0066FF]">Protected</span>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsSignedIn(false)}
                className="w-full min-h-[52px] px-5 py-3 rounded-2xl bg-white hover:bg-rose-50 border border-blue-100 hover:border-rose-200 text-rose-600 font-bold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                <span>Sign Out</span>
              </button>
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
              <div className="text-sm font-bold text-[#0066FF]">Incoming HD Call...</div>

              <div className="my-6 flex flex-col items-center">
                <div
                  className={`w-28 h-28 rounded-full ${selectedContact.avatarColor} text-white font-extrabold text-4xl flex items-center justify-center`}
                >
                  {selectedContact.initial}
                </div>
                <h2 className="mt-5 text-3xl font-extrabold text-[#111827]">
                  {selectedContact.name}
                </h2>
                <p className="mt-1 text-sm font-semibold text-[#0066FF] font-mono">
                  {formatUsername(selectedContact.username)}
                </p>
              </div>

              <div className="w-full grid grid-cols-2 gap-3.5">
                <button
                  type="button"
                  onClick={() => setActiveScreen('main')}
                  className="min-h-[60px] rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-base flex items-center justify-center gap-2 cursor-pointer"
                >
                  <PhoneOff className="w-5 h-5" />
                  <span>Decline</span>
                </button>

                <button
                  type="button"
                  onClick={() => startAudioCall(selectedContact)}
                  className="min-h-[60px] rounded-2xl bg-[#0066FF] hover:bg-[#0055D4] text-white font-extrabold text-base flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Phone className="w-5 h-5 fill-white" />
                  <span>Answer</span>
                </button>
              </div>
            </motion.div>
          )}

          {/* ======================================================
              ACTIVE AUDIO CALL SCREEN
             ====================================================== */}
          {activeScreen === 'audio-call' && (
            <motion.div
              key="screen-audio"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.2 }}
              className="max-w-lg mx-auto bg-white rounded-[28px] p-6 sm:p-8 border border-blue-100 flex flex-col justify-between gap-7"
            >
              <div className="flex items-center justify-between pb-3 border-b border-blue-50 text-xs font-bold">
                <span className="text-[#10B981] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4" />
                  <span>HD Secure Voice</span>
                </span>
                <span className="font-mono tabular-nums text-[#111827] text-sm">04:18</span>
              </div>

              <div className="py-2 flex flex-col items-center text-center">
                <div
                  className={`w-24 h-24 rounded-full ${selectedContact.avatarColor} text-white font-extrabold text-4xl flex items-center justify-center`}
                >
                  {selectedContact.initial}
                </div>
                <h2 className="mt-4 text-2xl font-extrabold text-[#111827]">
                  {selectedContact.name}
                </h2>
                <div className="text-xs font-mono font-semibold text-[#0066FF] mt-0.5">
                  {formatUsername(selectedContact.username)}
                </div>

                <div className="mt-6 flex items-end justify-center gap-1.5 h-10">
                  {[35, 65, 90, 55, 100, 75, 45, 85, 95, 60, 40, 70].map((h, i) => (
                    <div
                      key={i}
                      className={`w-1.5 rounded-full transition-all ${
                        isMuted ? 'bg-slate-300' : 'bg-[#0066FF]'
                      }`}
                      style={{ height: isMuted ? '8px' : `${Math.max(20, h * (isLoudBoost ? 1 : 0.7))}%` }}
                    />
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <button
                  type="button"
                  onClick={() => setIsLoudBoost(!isLoudBoost)}
                  className={`min-h-[48px] px-2.5 py-2 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    isLoudBoost
                      ? 'bg-[#0066FF] text-white'
                      : 'bg-[#F5F9FF] text-slate-700 hover:bg-blue-100/60'
                  }`}
                >
                  <Volume2 className="w-4 h-4 shrink-0" />
                  <span>2x Loud</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsNoiseCut(!isNoiseCut)}
                  className={`min-h-[48px] px-2.5 py-2 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                    isNoiseCut
                      ? 'bg-[#0066FF] text-white'
                      : 'bg-[#F5F9FF] text-slate-700 hover:bg-blue-100/60'
                  }`}
                >
                  <Sliders className="w-4 h-4 shrink-0" />
                  <span>Noise Cut</span>
                </button>

                <button
                  type="button"
                  onClick={() => startVideoCall(selectedContact)}
                  className="min-h-[48px] px-2.5 py-2 rounded-2xl bg-[#EBF3FF] hover:bg-[#D7E8FF] text-[#0066FF] text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Video className="w-4 h-4 shrink-0" />
                  <span>Video</span>
                </button>
              </div>

              <div className="pt-4 border-t border-blue-50 grid grid-cols-3 gap-3">
                <button
                  type="button"
                  onClick={() => setIsSpeakerOn(!isSpeakerOn)}
                  className={`min-h-[52px] rounded-2xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer ${
                    isSpeakerOn ? 'bg-[#0055D4] text-white' : 'bg-[#F5F9FF] text-slate-700'
                  }`}
                >
                  {isSpeakerOn ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
                  <span>Speaker</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsMuted(!isMuted)}
                  className={`min-h-[52px] rounded-2xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer ${
                    isMuted ? 'bg-amber-500 text-white' : 'bg-[#F5F9FF] text-slate-700'
                  }`}
                >
                  {isMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                  <span>{isMuted ? 'Muted' : 'Mute'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveScreen('main')}
                  className="min-h-[52px] rounded-2xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs sm:text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <PhoneOff className="w-5 h-5" />
                  <span>End</span>
                </button>
              </div>
            </motion.div>
          )}

          {/* ======================================================
              ACTIVE VIDEO CALL SCREEN
             ====================================================== */}
          {activeScreen === 'video-call' && (
            <motion.div
              key="screen-video"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.2 }}
              className="max-w-3xl mx-auto bg-white rounded-[28px] overflow-hidden border border-blue-100"
            >
              <div
                className={`relative min-h-[480px] sm:min-h-[520px] flex flex-col justify-between p-5 transition-all ${
                  isLowLight ? 'bg-amber-50/70 brightness-105' : 'bg-[#F0F6FF]'
                }`}
              >
                <div className="flex items-center justify-between px-4 py-3 rounded-2xl bg-white/95 backdrop-blur-md border border-blue-100">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-extrabold text-[#111827] text-sm truncate">
                      {selectedContact.name}
                    </span>
                    <span className="text-xs font-mono text-[#0066FF] truncate">
                      {formatUsername(selectedContact.username)}
                    </span>
                  </div>
                  <span className="font-mono tabular-nums font-bold text-[#10B981] text-xs shrink-0">
                    HD • 07:42
                  </span>
                </div>

                <div className="my-auto py-6 flex flex-col items-center justify-center text-center relative">
                  <div
                    className={`w-28 h-28 rounded-full ${selectedContact.avatarColor} text-white font-extrabold text-4xl flex items-center justify-center`}
                  >
                    {selectedContact.initial}
                  </div>
                  <h3 className="mt-3 text-xl font-extrabold text-[#111827]">
                    {selectedContact.name}
                  </h3>

                  {/* Local PiP Camera */}
                  <div className="mt-5 sm:mt-0 sm:absolute sm:bottom-2 sm:right-2 w-28 sm:w-36 h-38 sm:h-44 rounded-2xl bg-white border-2 border-blue-100 p-2.5 flex flex-col justify-between">
                    <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                      <span>You</span>
                      <RefreshCw className="w-3.5 h-3.5 text-[#0066FF]" />
                    </div>
                    <div className="my-auto flex items-center justify-center">
                      <div className="w-11 h-11 rounded-full bg-[#EBF3FF] text-[#0066FF] font-bold text-xs flex items-center justify-center">
                        {isCameraOff ? <VideoOff className="w-5 h-5" /> : 'S'}
                      </div>
                    </div>
                    <div className="text-[10px] font-semibold text-slate-400 text-center">Camera</div>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => setIsLowLight(!isLowLight)}
                      className={`min-h-[44px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                        isLowLight ? 'bg-amber-400 text-slate-950' : 'bg-white text-slate-700'
                      }`}
                    >
                      <Sun className="w-4 h-4" />
                      <span>Low Light</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsLoudBoost(!isLoudBoost)}
                      className={`min-h-[44px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                        isLoudBoost ? 'bg-[#0066FF] text-white' : 'bg-white text-slate-700'
                      }`}
                    >
                      <Sparkles className="w-4 h-4" />
                      <span>2x Loud</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsAudioOnly(!isAudioOnly)}
                      className={`min-h-[44px] rounded-xl text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                        isAudioOnly ? 'bg-[#0055D4] text-white' : 'bg-white text-slate-700'
                      }`}
                    >
                      <Volume2 className="w-4 h-4" />
                      <span>Audio Only</span>
                    </button>
                  </div>

                  <div className="p-2.5 rounded-2xl bg-white border border-blue-100 grid grid-cols-4 gap-2">
                    <button
                      type="button"
                      onClick={() => setIsMuted(!isMuted)}
                      className={`min-h-[48px] rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer ${
                        isMuted ? 'bg-amber-500 text-white' : 'bg-[#F5F9FF] text-slate-800'
                      }`}
                    >
                      {isMuted ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                      <span>Mute</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setIsCameraOff(!isCameraOff)}
                      className={`min-h-[48px] rounded-xl font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer ${
                        isCameraOff ? 'bg-amber-500 text-white' : 'bg-[#F5F9FF] text-slate-800'
                      }`}
                    >
                      {isCameraOff ? <VideoOff className="w-4 h-4" /> : <Video className="w-4 h-4" />}
                      <span>Cam</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => startAudioCall(selectedContact)}
                      className="min-h-[48px] rounded-xl bg-[#EBF3FF] text-[#0066FF] font-bold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Phone className="w-4 h-4" />
                      <span>Audio</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setActiveScreen('main')}
                      className="min-h-[48px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold text-xs flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <PhoneOff className="w-4 h-4" />
                      <span>End</span>
                    </button>
                  </div>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* ======================================================
          BOTTOM-CENTER FLOATING @USERNAME CALL & SEARCH BUTTON
         ====================================================== */}
      {activeScreen === 'main' && !isSearchSheetOpen && (
        <div className="fixed bottom-20 md:bottom-8 left-1/2 -translate-x-1/2 z-30">
          <button
            type="button"
            onClick={() => {
              playTapSound();
              setIsSearchSheetOpen(true);
            }}
            aria-label="Search & Call by @username"
            className="w-15 h-15 rounded-2xl bg-[#0066FF] hover:bg-[#0055D4] active:scale-95 text-white border-2 border-white flex items-center justify-center transition-transform cursor-pointer"
          >
            <AtSign className="w-7 h-7" strokeWidth={2.5} />
          </button>
        </div>
      )}

      {/* ======================================================
          SMOOTH SLIDE-UP @USERNAME SEARCH & CALL SHEET
         ====================================================== */}
      <AnimatePresence>
        {isSearchSheetOpen && (
          <motion.div
            key="search-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-end justify-center"
            onClick={() => setIsSearchSheetOpen(false)}
          >
            <motion.div
              key="search-sheet"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 28, stiffness: 320 }}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md bg-white rounded-t-[32px] p-5 pb-7 border-t border-blue-100 space-y-4"
            >
              {/* Drag Handle & Close Row */}
              <div className="flex items-center justify-between">
                <div className="w-9" />
                <div className="w-11 h-1.5 rounded-full bg-slate-200" />
                <button
                  type="button"
                  onClick={() => setIsSearchSheetOpen(false)}
                  aria-label="Close search sheet"
                  className="w-9 h-9 rounded-full hover:bg-blue-50 flex items-center justify-center text-slate-500 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div>
                <h3 className="text-lg font-extrabold text-[#111827]">Call by @username</h3>
                <p className="text-xs font-medium text-[#526074]">
                  Enter any registered @username for instant HD Audio or Video Call
                </p>
              </div>

              {/* @username Input Box */}
              <div className="px-4 py-3 rounded-2xl bg-[#F5F9FF] border border-blue-200 flex items-center gap-2.5 min-h-[56px]">
                <AtSign className="w-5 h-5 text-[#0066FF] shrink-0" />
                <input
                  type="text"
                  value={searchUsernameQuery}
                  onChange={(e) => setSearchUsernameQuery(sanitizeUsername(e.target.value))}
                  placeholder="username (e.g. rahul, imran)"
                  autoFocus
                  className="flex-1 min-w-0 bg-transparent text-lg font-extrabold font-mono text-[#111827] placeholder:text-slate-400 placeholder:font-sans placeholder:text-sm placeholder:font-semibold focus:outline-none"
                />
                {searchUsernameQuery && (
                  <button
                    type="button"
                    onClick={() => setSearchUsernameQuery('')}
                    className="w-7 h-7 rounded-full bg-white hover:bg-blue-50 text-slate-400 flex items-center justify-center cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Quick Registered Users Chips */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-bold text-[#64748B] uppercase tracking-wider">
                  Registered Usernames
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {takenUsernames.slice(0, 6).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => {
                        playTapSound();
                        setSearchUsernameQuery(u);
                      }}
                      className={`px-3 py-1.5 rounded-xl text-xs font-mono font-bold transition-colors cursor-pointer ${
                        searchUsernameQuery === u
                          ? 'bg-[#0066FF] text-white'
                          : 'bg-[#F5F9FF] hover:bg-[#EBF3FF] text-[#0066FF] border border-blue-100'
                      }`}
                    >
                      @{u}
                    </button>
                  ))}
                </div>
              </div>

              {/* Call Action Buttons */}
              <div className="grid grid-cols-2 gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => startAudioCall()}
                  className="min-h-[52px] rounded-2xl bg-[#0284C7] hover:bg-[#0369A1] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Phone className="w-5 h-5 fill-white" />
                  <span>Audio Call</span>
                </button>

                <button
                  type="button"
                  onClick={() => startVideoCall()}
                  className="min-h-[52px] rounded-2xl bg-[#0066FF] hover:bg-[#0055D4] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Video className="w-5 h-5 fill-white" />
                  <span>Video Call</span>
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ======================================================
          CLAIM / CHANGE UNIQUE @USERNAME MODAL (LIVE AVAILABILITY CHECK)
         ====================================================== */}
      <AnimatePresence>
        {showUsernameModal && (
          <motion.div
            key="username-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ duration: 0.18 }}
              onSubmit={handleClaimUsername}
              className="w-full max-w-md bg-white rounded-[28px] p-6 border border-blue-100 space-y-4"
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2.5">
                  <div className="w-10 h-10 rounded-2xl bg-[#EBF3FF] text-[#0066FF] flex items-center justify-center">
                    <AtSign className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-lg font-extrabold text-[#111827]">
                      Claim Unique @username
                    </h3>
                    <p className="text-xs font-medium text-[#526074]">
                      Live check against registered usernames
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setShowUsernameModal(false)}
                  className="w-9 h-9 rounded-full hover:bg-blue-50 flex items-center justify-center text-slate-500 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-2.5">
                <label className="block text-xs font-bold text-slate-600">
                  Choose Your @username
                </label>
                <div
                  className={`px-3.5 py-3 rounded-2xl border flex items-center gap-2 transition-colors ${
                    isDraftTaken
                      ? 'bg-rose-50/60 border-rose-300'
                      : isDraftAvailable
                      ? 'bg-emerald-50/50 border-emerald-300'
                      : 'bg-[#F5F9FF] border-blue-200'
                  }`}
                >
                  <AtSign
                    className={`w-5 h-5 shrink-0 ${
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
                    autoFocus
                    className="flex-1 min-w-0 bg-transparent text-base sm:text-lg font-extrabold font-mono text-[#111827] focus:outline-none"
                  />
                </div>

                {/* Live Availability Status Message */}
                {isDraftTooShort && (
                  <div className="flex items-center gap-2 text-xs font-bold text-amber-600 px-1">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>Username must be at least 3 characters</span>
                  </div>
                )}

                {isDraftTaken && (
                  <div className="rounded-2xl bg-rose-50 border border-rose-200 p-3 space-y-2">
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
                              onClick={() => {
                                playTapSound();
                                setUsernameDraft(sug);
                              }}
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

              {/* Quick Test Chips for Already-Taken Usernames */}
              <div className="rounded-2xl bg-[#F8FAFF] border border-blue-100 p-3 space-y-1.5">
                <div className="text-[11px] font-bold text-[#526074]">
                  Tap an already-taken username below to test duplicate protection:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {takenUsernames
                    .filter((u) => u !== myUsername)
                    .slice(0, 6)
                    .map((taken) => (
                      <button
                        key={taken}
                        type="button"
                        onClick={() => setUsernameDraft(taken)}
                        className="px-2.5 py-1 rounded-lg bg-white hover:bg-rose-50 border border-slate-200 text-slate-600 hover:text-rose-600 text-xs font-mono font-semibold cursor-pointer"
                      >
                        @{taken}
                      </button>
                    ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={!isDraftAvailable}
                className={`w-full min-h-[48px] rounded-xl font-extrabold text-sm flex items-center justify-center gap-2 transition-all ${
                  isDraftAvailable
                    ? 'bg-[#0066FF] hover:bg-[#0055D4] text-white cursor-pointer'
                    : 'bg-slate-200 text-slate-400 cursor-not-allowed'
                }`}
              >
                {usernameSavedSuccess ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>Locked @{cleanDraft}!</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>Claim &amp; Lock @{cleanDraft || 'username'}</span>
                  </>
                )}
              </button>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Add Contact Modal (By Name & @username) */}
      <AnimatePresence>
        {showAddModal && (
          <motion.div
            key="add-modal-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 bg-slate-900/40 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.95, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 10 }}
              transition={{ duration: 0.18 }}
              onSubmit={handleAddContact}
              className="w-full max-w-sm bg-white rounded-[26px] p-6 border border-blue-100 space-y-4"
            >
              <div className="flex items-center justify-between">
                <h3 className="text-lg font-extrabold text-[#111827]">Add Contact</h3>
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="w-9 h-9 rounded-full hover:bg-blue-50 flex items-center justify-center text-slate-500 cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">Contact Name</label>
                  <input
                    type="text"
                    value={newContactName}
                    onChange={(e) => setNewContactName(e.target.value)}
                    placeholder="Enter name (e.g. Rahul)"
                    required
                    className="w-full min-h-[46px] px-3.5 rounded-xl bg-[#F5F9FF] border border-blue-200 text-sm font-semibold text-[#111827] focus:outline-none focus:border-[#0066FF]"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-600 mb-1">
                    Friend&apos;s @username
                  </label>
                  <div className="min-h-[46px] px-3.5 rounded-xl bg-[#F5F9FF] border border-blue-200 flex items-center gap-1.5 focus-within:border-[#0066FF]">
                    <AtSign className="w-4 h-4 text-[#0066FF] shrink-0" />
                    <input
                      type="text"
                      maxLength={20}
                      value={newContactUsername}
                      onChange={(e) => setNewContactUsername(sanitizeUsername(e.target.value))}
                      placeholder="rahul_dubai"
                      required
                      className="w-full bg-transparent text-sm font-mono font-bold text-[#111827] focus:outline-none"
                    />
                  </div>
                </div>
              </div>

              <button
                type="submit"
                className="w-full min-h-[48px] rounded-xl bg-[#0066FF] hover:bg-[#0055D4] text-white font-bold text-sm flex items-center justify-center gap-2 cursor-pointer"
              >
                <Search className="w-4 h-4" />
                <span>Save @username Contact</span>
              </button>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Fixed 3-Tab Bottom Bar: Home | Contacts | Chat */}
      <nav
        aria-label="Bottom Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white border-t border-blue-100 grid grid-cols-3 items-center h-16 px-2"
      >
        <button
          type="button"
          onClick={() => {
            setActiveScreen('main');
            setActiveTab('home');
          }}
          className={`relative flex flex-col items-center justify-center h-full cursor-pointer ${
            activeScreen === 'main' && activeTab === 'home' ? 'text-[#0066FF]' : 'text-[#526074]'
          }`}
        >
          <Home
            className={`w-6 h-6 ${
              activeScreen === 'main' && activeTab === 'home' ? 'fill-[#0066FF]' : ''
            }`}
          />
          <span className="text-[11px] font-bold mt-0.5">Home</span>
          {activeScreen === 'main' && activeTab === 'home' && (
            <span className="absolute bottom-0 left-6 right-6 h-[3px] rounded-full bg-[#0066FF]" />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveScreen('main');
            setActiveTab('contacts');
          }}
          className={`relative flex flex-col items-center justify-center h-full cursor-pointer ${
            activeScreen === 'main' && activeTab === 'contacts' ? 'text-[#0066FF]' : 'text-[#526074]'
          }`}
        >
          <Users className="w-6 h-6" />
          <span className="text-[11px] font-semibold mt-0.5">Contacts</span>
          {activeScreen === 'main' && activeTab === 'contacts' && (
            <span className="absolute bottom-0 left-6 right-6 h-[3px] rounded-full bg-[#0066FF]" />
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveScreen('main');
            setActiveTab('chat');
          }}
          className={`relative flex flex-col items-center justify-center h-full cursor-pointer ${
            activeScreen === 'main' && activeTab === 'chat' ? 'text-[#0066FF]' : 'text-[#526074]'
          }`}
        >
          <MessageSquare className="w-6 h-6" />
          <span className="text-[11px] font-semibold mt-0.5">Chat</span>
          {activeScreen === 'main' && activeTab === 'chat' && (
            <span className="absolute bottom-0 left-6 right-6 h-[3px] rounded-full bg-[#0066FF]" />
          )}
        </button>
      </nav>
    </div>
  );
}
