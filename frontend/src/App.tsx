import { useEffect, useRef, useState } from "react";
import {
  Send,
  Trash2,
  Paperclip,
  X,
  FileCode2,
  Image as ImageIcon,
  AlertTriangle,
  Globe,
  Bookmark,
  Code2,
  Plus,
  Pin,
  MessageSquare,
  PanelLeft,
  LogOut,
  UserCheck,
  Lock,
  Mail,
  User as UserIcon,
} from "lucide-react";

type Role = "user" | "model";

interface UserAccount {
  id: string;
  name: string;
  email: string;
}

interface StoredAuthSession {
  token: string;
  user: UserAccount;
}

interface AttachmentItem {
  id: string;
  name: string;
  mimeType: string;
  sizeLabel: string;
  dataBase64: string;
  previewUrl?: string;
}

interface MessageAttachmentMeta {
  name: string;
  isImage: boolean;
  previewUrl?: string;
}

interface Message {
  id: string;
  role: Role;
  text: string;
  attachments?: MessageAttachmentMeta[];
  modelUsed?: string;
  timestamp: string;
}

interface ChatSession {
  id: string;
  title: string;
  pinned: boolean;
  updatedAt: number;
  messages: Message[];
}

const API_BASE_URL = (
  import.meta.env.VITE_API_URL || "http://localhost:8000"
).replace(/\/+$/, "");

const AUTH_SESSION_KEY = "gza_auth_token_session_v1";

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_ATTACHMENTS = 4;
const MAX_SAVED_SESSIONS = 40;

const QUICK_PROMPTS = [
  {
    icon: Globe,
    label: "Roast a website's aura",
    prompt: "Check https://example.com and rate its aura out of 10",
  },
  {
    icon: Bookmark,
    label: "Save a vibe note",
    prompt: "Save a note that I prefer dark maroon UIs and zero bloat",
  },
  {
    icon: Code2,
    label: "Audit my code snippet",
    prompt: "Check the stats and clean up any issues in the file I'm about to paste",
  },
];

function GzaLogo({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <div
      className={`relative flex shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-rose-800 via-rose-900 to-rose-950 border border-rose-600/40 text-white shadow-inner select-none ${className}`}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 24 24"
        className="h-4 w-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M15 7.5A5 5 0 1 0 17 12h-4.5" />
        <path d="M17 12v4.5" />
      </svg>
    </div>
  );
}

function formatTime(): string {
  return new Date().toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function loadStoredAuth(): StoredAuthSession | null {
  try {
    const raw = localStorage.getItem(AUTH_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (
      parsed &&
      typeof parsed.token === "string" &&
      parsed.token &&
      parsed.user &&
      typeof parsed.user.id === "string"
    ) {
      return parsed as StoredAuthSession;
    }
    return null;
  } catch {
    return null;
  }
}

function saveStoredAuth(session: StoredAuthSession | null): void {
  try {
    if (!session) {
      localStorage.removeItem(AUTH_SESSION_KEY);
    } else {
      localStorage.setItem(AUTH_SESSION_KEY, JSON.stringify(session));
    }
  } catch {
    // Ignore storage quota errors
  }
}

function getSessionsStorageKey(userId: string): string {
  return `gza_sessions_${userId}_v1`;
}

function createSession(title = "New Chat"): ChatSession {
  return {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    title,
    pinned: false,
    updatedAt: Date.now(),
    messages: [],
  };
}

function deriveTitleFromText(text: string): string {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return "Attachment Chat";
  return cleaned.length > 34 ? `${cleaned.slice(0, 34)}...` : cleaned;
}

function sanitizeMessagesForStorage(msgs: Message[]): Message[] {
  return msgs.slice(-40).map((m) => ({
    ...m,
    attachments: m.attachments?.map((a) => ({
      name: a.name,
      isImage: a.isImage,
    })),
  }));
}

function loadUserSessions(userId: string): {
  sessions: ChatSession[];
  activeId: string;
} {
  try {
    const raw = localStorage.getItem(getSessionsStorageKey(userId));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        const valid: ChatSession[] = parsed
          .filter((s) => s && typeof s.id === "string")
          .map((s) => ({
            id: s.id,
            title:
              typeof s.title === "string" && s.title.trim()
                ? s.title
                : "New Chat",
            pinned: Boolean(s.pinned),
            updatedAt: typeof s.updatedAt === "number" ? s.updatedAt : Date.now(),
            messages: Array.isArray(s.messages) ? s.messages : [],
          }));

        if (valid.length > 0) {
          return { sessions: valid, activeId: valid[0].id };
        }
      }
    }
  } catch {
    // Fallback to clean chat session
  }

  const fresh = createSession("New Chat");
  return { sessions: [fresh], activeId: fresh.id };
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || "");
      const commaIndex = result.indexOf(",");
      resolve(commaIndex !== -1 ? result.slice(commaIndex + 1) : result);
    };
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsDataURL(file);
  });
}

function FormattedMessage({ text }: { text: string }) {
  const blocks = text.split(/(```[\s\S]*?```)/g);

  return (
    <div className="space-y-2.5">
      {blocks.map((block, idx) => {
        if (block.startsWith("```") && block.endsWith("```")) {
          const inner = block.slice(3, -3);
          const firstNewline = inner.indexOf("\n");
          const lang =
            firstNewline !== -1 ? inner.slice(0, firstNewline).trim() : "";
          const code =
            firstNewline !== -1 ? inner.slice(firstNewline + 1) : inner;

          return (
            <div
              key={idx}
              className="overflow-hidden rounded-xl border border-zinc-800 bg-[#08080a]"
            >
              {lang && (
                <div className="border-b border-zinc-800/80 bg-zinc-900/70 px-3 py-1 text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                  {lang}
                </div>
              )}
              <pre className="overflow-x-auto p-3 text-xs font-mono leading-relaxed text-zinc-200">
                <code>{code}</code>
              </pre>
            </div>
          );
        }

        if (!block.trim()) return null;

        const inlineParts = block.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
        return (
          <p key={idx} className="whitespace-pre-wrap break-words leading-relaxed">
            {inlineParts.map((part, pIdx) => {
              if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
                return (
                  <code
                    key={pIdx}
                    className="rounded-md border border-zinc-800 bg-zinc-900/90 px-1.5 py-0.5 font-mono text-[12px] text-rose-300"
                  >
                    {part.slice(1, -1)}
                  </code>
                );
              }
              if (
                part.startsWith("**") &&
                part.endsWith("**") &&
                part.length > 4
              ) {
                return (
                  <strong key={pIdx} className="font-semibold text-white">
                    {part.slice(2, -2)}
                  </strong>
                );
              }
              return <span key={pIdx}>{part}</span>;
            })}
          </p>
        );
      })}
    </div>
  );
}

function AuthScreen({
  onAuthenticated,
}: {
  onAuthenticated: (auth: StoredAuthSession) => void;
}) {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setAuthError(null);

    const normalizedEmail = email.trim().toLowerCase();
    const trimmedName = name.trim();

    if (!normalizedEmail || !password) {
      setAuthError("Enter both your email and password.");
      return;
    }

    if (mode === "signup" && !trimmedName) {
      setAuthError("Enter your name to create an account.");
      return;
    }

    setSubmitting(true);
    const endpoint = mode === "signup" ? "/auth/signup" : "/auth/login";
    const body =
      mode === "signup"
        ? { name: trimmedName, email: normalizedEmail, password }
        : { email: normalizedEmail, password };

    try {
      const res = await fetch(`${API_BASE_URL}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok) {
        throw new Error(data?.detail || `Authentication failed (${res.status}).`);
      }

      if (!data?.access_token || !data?.user) {
        throw new Error("Invalid response from authentication server.");
      }

      const authSession: StoredAuthSession = {
        token: data.access_token,
        user: data.user,
      };
      saveStoredAuth(authSession);
      onAuthenticated(authSession);
    } catch (err: unknown) {
      if (err instanceof TypeError) {
        setAuthError(
          `Cannot reach backend at ${API_BASE_URL}. Make sure uvicorn is running.`
        );
      } else if (err instanceof Error) {
        setAuthError(err.message);
      } else {
        setAuthError("Something went wrong during authentication.");
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-[100dvh] bg-[#09090b] text-zinc-100 flex items-center justify-center px-4 py-10 selection:bg-rose-900/60 selection:text-rose-100">
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-32 left-1/2 -translate-x-1/2 h-72 w-[38rem] rounded-full bg-rose-950/25 blur-3xl" />
      </div>

      <div className="relative z-10 w-full max-w-md rounded-2xl border border-zinc-800/90 bg-[#111116]/95 p-6 shadow-2xl">
        <div className="mb-6 flex items-center gap-3">
          <GzaLogo className="h-10 w-10" />
          <div>
            <h1 className="text-base font-semibold tracking-tight text-white">
              GZA (Gen-z Agent)
            </h1>
            <p className="text-xs text-zinc-400">
              {mode === "login"
                ? "Log in with your backend account"
                : "Register a new backend account"}
            </p>
          </div>
        </div>

        <div className="mb-5 grid grid-cols-2 rounded-xl border border-zinc-800 bg-[#0b0b0e] p-1">
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setMode("login");
              setAuthError(null);
            }}
            className={`rounded-lg py-2 text-xs font-semibold transition cursor-pointer ${
              mode === "login"
                ? "bg-rose-900/70 text-white border border-rose-700/40"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Log In
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => {
              setMode("signup");
              setAuthError(null);
            }}
            className={`rounded-lg py-2 text-xs font-semibold transition cursor-pointer ${
              mode === "signup"
                ? "bg-rose-900/70 text-white border border-rose-700/40"
                : "text-zinc-400 hover:text-zinc-200"
            }`}
          >
            Sign Up
          </button>
        </div>

        {authError && (
          <div className="mb-4 flex items-start gap-2 rounded-xl border border-rose-500/35 bg-rose-950/50 px-3 py-2.5 text-xs text-rose-200">
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400 mt-0.5" />
            <span>{authError}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-3.5">
          {mode === "signup" && (
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-300">
                Your Name
              </label>
              <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-[#0c0c10] px-3 py-2 focus-within:border-rose-700/70">
                <UserIcon className="h-4 w-4 text-zinc-500" />
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none"
                />
              </div>
            </div>
          )}

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">
              Email
            </label>
            <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-[#0c0c10] px-3 py-2 focus-within:border-rose-700/70">
              <Mail className="h-4 w-4 text-zinc-500" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300">
              Password
            </label>
            <div className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-[#0c0c10] px-3 py-2 focus-within:border-rose-700/70">
              <Lock className="h-4 w-4 text-zinc-500" />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full bg-transparent text-sm text-white placeholder-zinc-500 focus:outline-none"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-rose-700 to-rose-800 py-2.5 text-xs font-semibold text-white hover:from-rose-600 hover:to-rose-700 disabled:opacity-45 transition cursor-pointer"
          >
            <UserCheck className="h-4 w-4" />
            {submitting
              ? "Verifying..."
              : mode === "login"
                ? "Log In"
                : "Create Account & Continue"}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function App() {
  const [authSession, setAuthSession] = useState<StoredAuthSession | null>(() =>
    loadStoredAuth()
  );

  useEffect(() => {
    if (!authSession?.token) return;
    let active = true;

    fetch(`${API_BASE_URL}/auth/me`, {
      headers: { Authorization: `Bearer ${authSession.token}` },
    })
      .then((res) => {
        if (!active) return;
        if (res.status === 401) {
          saveStoredAuth(null);
          setAuthSession(null);
        }
      })
      .catch(() => {
        // Keep session if network is temporarily unreachable
      });

    return () => {
      active = false;
    };
  }, [authSession?.token]);

  if (!authSession) {
    return <AuthScreen onAuthenticated={(next) => setAuthSession(next)} />;
  }

  return (
    <AuthenticatedWorkspace
      authSession={authSession}
      onLogout={() => {
        saveStoredAuth(null);
        setAuthSession(null);
      }}
    />
  );
}

function AuthenticatedWorkspace({
  authSession,
  onLogout,
}: {
  authSession: StoredAuthSession;
  onLogout: () => void;
}) {
  const { user, token } = authSession;

  const initialRef = useRef<{ sessions: ChatSession[]; activeId: string } | null>(
    null
  );
  if (!initialRef.current) {
    initialRef.current = loadUserSessions(user.id);
  }

  const [sessions, setSessions] = useState<ChatSession[]>(
    initialRef.current.sessions
  );
  const [activeSessionId, setActiveSessionId] = useState<string>(
    initialRef.current.activeId
  );
  const [sidebarOpen, setSidebarOpen] = useState<boolean>(() =>
    typeof window !== "undefined" ? window.innerWidth >= 768 : true
  );

  const [input, setInput] = useState("");
  const [attachments, setAttachments] = useState<AttachmentItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const activeSession =
    sessions.find((s) => s.id === activeSessionId) || sessions[0];
  const messages = activeSession?.messages ?? [];

  useEffect(() => {
    try {
      const compactSessions = sessions.slice(0, MAX_SAVED_SESSIONS).map((s) => ({
        ...s,
        messages: sanitizeMessagesForStorage(s.messages),
      }));
      localStorage.setItem(
        getSessionsStorageKey(user.id),
        JSON.stringify(compactSessions)
      );
    } catch {
      // Ignore storage quota errors
    }
  }, [sessions, user.id]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, loading, errorMsg, activeSessionId]);

  const sortedSessions = [...sessions].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.updatedAt - a.updatedAt;
  });

  const closeSidebarOnMobile = () => {
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      setSidebarOpen(false);
    }
  };

  const handleNewChat = () => {
    if (loading) return;
    setErrorMsg(null);
    const created = createSession("New Chat");
    setSessions((prev) => [created, ...prev]);
    setActiveSessionId(created.id);
    setInput("");
    setAttachments([]);
    closeSidebarOnMobile();
    textareaRef.current?.focus();
  };

  const handleSelectSession = (id: string) => {
    if (loading) return;
    setErrorMsg(null);
    setActiveSessionId(id);
    closeSidebarOnMobile();
  };

  const handleTogglePin = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    setSessions((prev) =>
      prev.map((s) => (s.id === id ? { ...s, pinned: !s.pinned } : s))
    );
  };

  const handleDeleteSession = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    if (loading) return;
    setErrorMsg(null);

    setSessions((prev) => {
      const remaining = prev.filter((s) => s.id !== id);
      if (remaining.length === 0) {
        const replacement = createSession("New Chat");
        setActiveSessionId(replacement.id);
        return [replacement];
      }
      if (id === activeSessionId) {
        const nextActive = [...remaining].sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return b.updatedAt - a.updatedAt;
        })[0];
        setActiveSessionId(nextActive.id);
      }
      return remaining;
    });
  };

  const handleClearCurrentChat = () => {
    if (loading || !activeSession || activeSession.messages.length === 0) return;
    setErrorMsg(null);
    setSessions((prev) =>
      prev.map((s) =>
        s.id === activeSession.id
          ? { ...s, title: "New Chat", messages: [], updatedAt: Date.now() }
          : s
      )
    );
  };

  const processFiles = async (fileList: FileList | File[]) => {
    setErrorMsg(null);
    const incoming = Array.from(fileList);
    if (!incoming.length) return;

    const remainingSlots = MAX_ATTACHMENTS - attachments.length;
    if (remainingSlots <= 0) {
      setErrorMsg(`You can attach up to ${MAX_ATTACHMENTS} files per message.`);
      return;
    }

    const selected = incoming.slice(0, remainingSlots);
    const nextItems: AttachmentItem[] = [];

    for (const file of selected) {
      if (file.size > MAX_FILE_BYTES) {
        setErrorMsg(`"${file.name}" is over 8 MB. Keep files under 8 MB.`);
        continue;
      }

      try {
        const base64 = await fileToBase64(file);
        const isImage = file.type.startsWith("image/");
        nextItems.push({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: file.name,
          mimeType: file.type || "text/plain",
          sizeLabel: formatBytes(file.size),
          dataBase64: base64,
          previewUrl: isImage ? URL.createObjectURL(file) : undefined,
        });
      } catch (err) {
        setErrorMsg(
          err instanceof Error ? err.message : `Could not read ${file.name}.`
        );
      }
    }

    if (nextItems.length > 0) {
      setAttachments((prev) => [...prev, ...nextItems]);
    }
  };

  const removeAttachment = (id: string) => {
    setAttachments((prev) => {
      const target = prev.find((item) => item.id === id);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((item) => item.id !== id);
    });
  };

  const handleSend = async (overrideText?: string) => {
    const targetSessionId = activeSession?.id;
    if (!targetSessionId) return;

    const trimmed = (overrideText ?? input).trim();
    if ((!trimmed && attachments.length === 0) || loading) return;

    setErrorMsg(null);

    const currentAttachments = [...attachments];
    const displayText = trimmed || `Sent ${currentAttachments.length} attachment(s)`;
    const userMessage: Message = {
      id: `${Date.now()}-u`,
      role: "user",
      text: displayText,
      attachments: currentAttachments.map((a) => ({
        name: a.name,
        isImage: a.mimeType.startsWith("image/"),
        previewUrl: a.previewUrl,
      })),
      timestamp: formatTime(),
    };

    const historyPayload = messages.slice(-16).map((m) => ({
      role: m.role,
      text: m.text,
    }));

    setSessions((prev) =>
      prev.map((s) => {
        if (s.id !== targetSessionId) return s;
        const shouldSetTitle =
          s.messages.length === 0 && (s.title === "New Chat" || !s.title.trim());
        return {
          ...s,
          title: shouldSetTitle ? deriveTitleFromText(displayText) : s.title,
          updatedAt: Date.now(),
          messages: [...s.messages, userMessage],
        };
      })
    );

    if (!overrideText) setInput("");
    setAttachments([]);
    setLoading(true);

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), 35000);

    try {
      const res = await fetch(`${API_BASE_URL}/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          message: trimmed,
          history: historyPayload,
          attachments: currentAttachments.map((a) => ({
            name: a.name,
            mime_type: a.mimeType,
            data_base64: a.dataBase64,
          })),
        }),
        signal: controller.signal,
      });

      if (res.status === 401) {
        onLogout();
        return;
      }

      const data = await res.json().catch(() => null);

      if (!res.ok) {
        const detail =
          data?.detail || `Server responded with status ${res.status}.`;
        throw new Error(detail);
      }

      const botMessage: Message = {
        id: `${Date.now()}-m`,
        role: "model",
        text:
          typeof data?.reply === "string" && data.reply.trim()
            ? data.reply
            : "Empty reply received from GZA (Gen-z Agent).",
        modelUsed:
          typeof data?.model_used === "string" ? data.model_used : undefined,
        timestamp: formatTime(),
      };

      setSessions((prev) =>
        prev.map((s) =>
          s.id === targetSessionId
            ? {
                ...s,
                updatedAt: Date.now(),
                messages: [...s.messages, botMessage],
              }
            : s
        )
      );
    } catch (err: unknown) {
      if (err instanceof DOMException && err.name === "AbortError") {
        setErrorMsg(
          "Request timed out after 35s. Check your uvicorn terminal or try sending again."
        );
      } else if (err instanceof TypeError) {
        setErrorMsg(
          `Cannot reach backend at ${API_BASE_URL}. Make sure uvicorn is running.`
        );
      } else if (err instanceof Error) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg("Something unexpected went wrong.");
      }
    } finally {
      window.clearTimeout(timeoutId);
      setLoading(false);
      textareaRef.current?.focus();
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLTextAreaElement>) => {
    const pastedFiles = e.clipboardData?.files;
    if (pastedFiles && pastedFiles.length > 0) {
      e.preventDefault();
      processFiles(pastedFiles);
    }
  };

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setIsDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer.files?.length) {
          processFiles(e.dataTransfer.files);
        }
      }}
      className="relative flex h-[100dvh] w-full overflow-hidden bg-[#09090b] text-zinc-100 selection:bg-rose-900/60 selection:text-rose-100"
    >
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -top-32 left-1/2 -translate-x-1/2 h-72 w-[38rem] rounded-full bg-rose-950/25 blur-3xl" />
      </div>

      {isDragging && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm">
          <div className="rounded-2xl border-2 border-dashed border-rose-500/70 bg-zinc-950/90 px-10 py-8 text-center">
            <Paperclip className="mx-auto mb-2 h-8 w-8 text-rose-400" />
            <p className="text-sm font-medium text-white">
              Drop images, PDFs, or code files here
            </p>
            <p className="mt-1 text-xs text-zinc-400">Up to 4 files • Max 8 MB each</p>
          </div>
        </div>
      )}

      {sidebarOpen && (
        <div
          onClick={() => setSidebarOpen(false)}
          aria-hidden="true"
          className="fixed inset-0 z-30 bg-black/65 backdrop-blur-[1px] md:hidden"
        />
      )}

      <aside
        className={`fixed inset-y-0 left-0 z-40 flex w-72 max-w-[82vw] shrink-0 flex-col border-r border-zinc-800/80 bg-[#0b0b0e] transition-transform duration-200 ease-out md:static md:translate-x-0 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full md:hidden"
        }`}
      >
        <div className="flex items-center justify-between gap-2 border-b border-zinc-800/80 px-3.5 py-3">
          <span className="text-xs font-semibold uppercase tracking-wider text-zinc-400">
            Chats
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleNewChat}
              disabled={loading}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-rose-800/50 bg-rose-950/50 px-2.5 py-1.5 text-xs font-medium text-rose-200 hover:bg-rose-900/60 disabled:opacity-40 transition cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              New Chat
            </button>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              title="Close sidebar"
              aria-label="Close sidebar"
              className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:bg-zinc-800 hover:text-white transition cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {sortedSessions.map((session) => {
            const isActive = session.id === activeSession?.id;
            return (
              <div
                key={session.id}
                onClick={() => handleSelectSession(session.id)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    handleSelectSession(session.id);
                  }
                }}
                className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-xs transition cursor-pointer ${
                  isActive
                    ? "bg-rose-950/45 border border-rose-800/50 text-white"
                    : "border border-transparent text-zinc-300 hover:bg-zinc-900/80"
                }`}
              >
                <div className="flex min-w-0 items-center gap-2">
                  {session.pinned ? (
                    <Pin className="h-3.5 w-3.5 shrink-0 text-rose-400 fill-rose-400/20" />
                  ) : (
                    <MessageSquare className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                  )}
                  <span className="truncate font-medium">{session.title}</span>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={(e) => handleTogglePin(e, session.id)}
                    title={session.pinned ? "Unpin chat" : "Pin chat"}
                    aria-label={session.pinned ? "Unpin chat" : "Pin chat"}
                    className={`rounded-md p-1.5 transition cursor-pointer ${
                      session.pinned
                        ? "text-rose-400 hover:bg-rose-950"
                        : "text-zinc-500 opacity-70 group-hover:opacity-100 hover:bg-zinc-800 hover:text-zinc-200"
                    }`}
                  >
                    <Pin className="h-3 w-3" />
                  </button>

                  <button
                    type="button"
                    onClick={(e) => handleDeleteSession(e, session.id)}
                    title="Delete chat"
                    aria-label="Delete chat"
                    className="rounded-md p-1.5 text-zinc-500 opacity-70 group-hover:opacity-100 hover:bg-zinc-800 hover:text-rose-300 transition cursor-pointer"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="border-t border-zinc-800/80 p-3 flex items-center justify-between gap-2 bg-[#09090c]">
          <div className="min-w-0">
            <div className="truncate text-xs font-medium text-white">
              {user.name}
            </div>
            <div className="truncate text-[11px] text-zinc-500">
              {user.email}
            </div>
          </div>
          <button
            type="button"
            onClick={onLogout}
            title="Log out"
            aria-label="Log out"
            className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-zinc-800 bg-zinc-900 px-2.5 py-1.5 text-xs text-zinc-300 hover:border-rose-800/60 hover:text-white transition cursor-pointer"
          >
            <LogOut className="h-3.5 w-3.5" />
            <span>Out</span>
          </button>
        </div>
      </aside>

      <div className="relative z-10 flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 border-b border-zinc-800/80 bg-[#0c0c0f]/85 backdrop-blur-md px-3 sm:px-4 py-3">
          <div className="mx-auto flex max-w-3xl items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2.5 sm:gap-3">
              <button
                type="button"
                onClick={() => setSidebarOpen((prev) => !prev)}
                title={sidebarOpen ? "Hide sidebar" : "Show chats sidebar"}
                aria-label="Toggle chats sidebar"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-zinc-800 bg-zinc-900/80 text-zinc-300 hover:bg-zinc-800 hover:text-white transition cursor-pointer"
              >
                <PanelLeft className="h-4 w-4" />
              </button>
              <GzaLogo className="h-9 w-9" />
              <div className="min-w-0">
                <h1 className="truncate text-sm font-semibold tracking-tight text-white">
                  GZA (Gen-z Agent)
                </h1>
                <p className="truncate text-xs text-zinc-400">
                  Hi • Vision • Code Audit • Site Aura
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={handleClearCurrentChat}
              disabled={loading || messages.length === 0}
              className="inline-flex min-h-[36px] shrink-0 items-center gap-1.5 rounded-xl border border-zinc-800 bg-zinc-900/80 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-zinc-300 hover:border-rose-800/60 hover:bg-rose-950/30 hover:text-white disabled:opacity-40 disabled:pointer-events-none transition cursor-pointer"
              title="Clear current chat"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Clear</span>
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-3 sm:px-4 py-6">
          <div className="mx-auto flex max-w-3xl flex-col space-y-5">
            {messages.length === 0 && (
              <div className="my-auto rounded-2xl border border-zinc-800/80 bg-[#111116]/90 p-5 sm:p-6 shadow-xl">
                <div className="mb-3 flex items-center gap-2.5">
                  <GzaLogo className="h-8 w-8" />
                  <h2 className="text-base font-semibold text-white">
                    Hey {user.name.split(" ")[0]} — GZA is live
                  </h2>
                </div>
                <p className="text-sm leading-relaxed text-zinc-400">
                  Ask questions, drop screenshots or code snippets, check website
                  aura, or save notes. Pick a starter prompt below or type your
                  own message.
                </p>

                <div className="mt-5 grid gap-2.5 sm:grid-cols-3">
                  {QUICK_PROMPTS.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => handleSend(item.prompt)}
                        className="flex flex-col items-start rounded-xl border border-zinc-800/90 bg-[#0b0b0f] p-3.5 text-left hover:border-rose-800/60 hover:bg-rose-950/20 transition cursor-pointer"
                      >
                        <Icon className="mb-2 h-4 w-4 text-rose-400" />
                        <span className="text-xs font-semibold text-zinc-200">
                          {item.label}
                        </span>
                        <span className="mt-1 line-clamp-2 text-[11px] text-zinc-500">
                          {item.prompt}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {messages.map((m) => {
              const isUser = m.role === "user";
              return (
                <div
                  key={m.id}
                  className={`flex gap-2.5 sm:gap-3 ${
                    isUser ? "justify-end" : "justify-start"
                  }`}
                >
                  {!isUser && <GzaLogo className="mt-0.5 h-8 w-8" />}

                  <div
                    className={`min-w-0 max-w-[88%] sm:max-w-[82%] rounded-2xl px-4 py-3 text-sm shadow-sm ${
                      isUser
                        ? "bg-gradient-to-br from-rose-800/90 to-rose-950/90 border border-rose-700/40 text-white"
                        : "bg-[#131318] border border-zinc-800/90 text-zinc-100"
                    }`}
                  >
                    {m.attachments && m.attachments.length > 0 && (
                      <div className="mb-2.5 flex flex-wrap gap-2">
                        {m.attachments.map((att, idx) => (
                          <div
                            key={idx}
                            className="flex items-center gap-2 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs"
                          >
                            {att.isImage && att.previewUrl ? (
                              <img
                                src={att.previewUrl}
                                alt={att.name}
                                className="h-8 w-8 rounded object-cover"
                              />
                            ) : att.isImage ? (
                              <ImageIcon className="h-3.5 w-3.5 text-rose-300" />
                            ) : (
                              <FileCode2 className="h-3.5 w-3.5 text-rose-300" />
                            )}
                            <span className="max-w-[160px] truncate">
                              {att.name}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}

                    {isUser ? (
                      <p className="whitespace-pre-wrap break-words leading-relaxed">
                        {m.text}
                      </p>
                    ) : (
                      <FormattedMessage text={m.text} />
                    )}

                    <div
                      className={`mt-1.5 flex items-center gap-2 text-[11px] ${
                        isUser ? "justify-end text-rose-200/75" : "text-zinc-500"
                      }`}
                    >
                      <span>{m.timestamp}</span>
                      {!isUser && m.modelUsed && (
                        <>
                          <span>•</span>
                          <span className="truncate">{m.modelUsed}</span>
                        </>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {loading && (
              <div className="flex items-start gap-3">
                <GzaLogo className="mt-0.5 h-8 w-8" />
                <div className="rounded-2xl border border-zinc-800/90 bg-[#131318] px-4 py-3 text-sm text-zinc-400">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 animate-bounce rounded-full bg-rose-500 [animation-delay:-0.2s]" />
                    <span className="h-2 w-2 animate-bounce rounded-full bg-rose-500 [animation-delay:-0.1s]" />
                    <span className="h-2 w-2 animate-bounce rounded-full bg-rose-500" />
                    <span className="ml-2 text-xs">Thinking...</span>
                  </div>
                </div>
              </div>
            )}

            {errorMsg && (
              <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-950/50 px-4 py-3 text-xs text-rose-200">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-400" />
                <span className="break-words">{errorMsg}</span>
              </div>
            )}

            <div ref={bottomRef} />
          </div>
        </main>

        <footer className="border-t border-zinc-800/80 bg-[#0c0c0f]/90 px-3 sm:px-4 py-3 backdrop-blur-md">
          <div className="mx-auto max-w-3xl">
            {attachments.length > 0 && (
              <div className="mb-2.5 flex flex-wrap gap-2">
                {attachments.map((att) => (
                  <div
                    key={att.id}
                    className="flex items-center gap-2 rounded-xl border border-zinc-800 bg-[#14141a] px-2.5 py-1.5 text-xs text-zinc-200"
                  >
                    {att.previewUrl ? (
                      <img
                        src={att.previewUrl}
                        alt={att.name}
                        className="h-7 w-7 rounded object-cover"
                      />
                    ) : (
                      <FileCode2 className="h-4 w-4 text-rose-400" />
                    )}
                    <div className="min-w-0">
                      <div className="max-w-[140px] truncate font-medium">
                        {att.name}
                      </div>
                      <div className="text-[10px] text-zinc-500">
                        {att.sizeLabel}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeAttachment(att.id)}
                      className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-800 hover:text-white transition cursor-pointer"
                      aria-label={`Remove ${att.name}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <div className="flex min-w-0 items-end gap-2 rounded-2xl border border-zinc-800 bg-[#121217] p-2 focus-within:border-rose-700/70 transition">
              <input
                ref={fileInputRef}
                type="file"
                multiple
                onChange={(e) => {
                  if (e.target.files) processFiles(e.target.files);
                  e.target.value = "";
                }}
                className="hidden"
              />

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                disabled={loading || attachments.length >= MAX_ATTACHMENTS}
                title="Attach files"
                aria-label="Attach files"
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:bg-zinc-800/80 hover:text-zinc-200 disabled:opacity-40 transition cursor-pointer"
              >
                <Paperclip className="h-4 w-4" />
              </button>

              <textarea
                ref={textareaRef}
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                placeholder="Message GZA..."
                className="max-h-36 min-h-[40px] min-w-0 flex-1 resize-none bg-transparent px-1 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none"
              />

              <button
                type="button"
                onClick={() => handleSend()}
                disabled={loading || (!input.trim() && attachments.length === 0)}
                className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-rose-700 to-rose-800 px-3.5 sm:px-4 text-xs font-semibold text-white hover:from-rose-600 hover:to-rose-700 disabled:opacity-40 disabled:pointer-events-none transition cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                <span>Send</span>
              </button>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}