import { ChangeEvent, ClipboardEvent, DragEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  FolderArchive,
  History,
  ImagePlus,
  MessageSquare,
  Plus,
  Send,
  Square,
  Terminal,
  Trash2,
  X,
} from 'lucide-react';

interface ChatImageAttachment {
  id: string;
  name: string;
  mimeType: string;
  data: string;
  previewUrl: string;
}

interface ChatMessage {
  id: string;
  role: 'user' | 'model';
  text: string;
  images?: ChatImageAttachment[];
  error?: string;
}

interface ChatSession {
  id: string;
  title: string;
  updatedAt: number;
  messages: ChatMessage[];
  selectedScriptMessageId: string | null;
}

interface ExtractedScript {
  messageId: string;
  code: string;
  isComplete: boolean;
  lineCount: number;
}

interface BlenderChatBotProps {
  showRepoDownload?: boolean;
  theme?: 'light' | 'dark';
}

const STARTER_PROMPTS = [
  'Промышленный трехколесный робот-тележка с грузовой платформой, фарами, PBR-материалами и анимацией движения',
  'Авиационный турбореактивный двигатель в разрезе с лопатками турбины, трубками и вращением ротора',
  'Спортивный электровелосипед с дисковыми тормозами, амортизационной вилкой и студийным светом',
  'Роботизированный манипулятор с 6 осями, захватом и цикличной анимацией перекладки детали',
];

function extractPythonFromText(text: string): {
  summary: string;
  code: string | null;
  isComplete: boolean;
} {
  const openIdx = text.search(/```(?:python|py)?\s*\n/i);
  if (openIdx === -1) {
    return { summary: text.trim(), code: null, isComplete: true };
  }

  const afterOpenMatch = text.slice(openIdx).match(/^```(?:python|py)?\s*\n/i);
  const codeStart = openIdx + (afterOpenMatch ? afterOpenMatch[0].length : 3);
  const closeIdx = text.indexOf('```', codeStart);

  const summaryBefore = text.slice(0, openIdx).trim();
  if (closeIdx === -1) {
    return {
      summary: summaryBefore,
      code: text.slice(codeStart),
      isComplete: false,
    };
  }

  const summaryAfter = text.slice(closeIdx + 3).trim();
  const combinedSummary = [summaryBefore, summaryAfter].filter(Boolean).join('\n\n');
  return {
    summary: combinedSummary,
    code: text.slice(codeStart, closeIdx).trimEnd(),
    isComplete: true,
  };
}

function buildFilename(messages: ChatMessage[]): string {
  const firstUser = messages.find((m) => m.role === 'user')?.text ?? '';
  const words = firstUser
    .toLowerCase()
    .replace(/[^a-zа-яё0-9\s]+/gi, ' ')
    .trim()
    .split(/\s+/)
    .slice(0, 3)
    .join('_');
  const translitMap: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh',
    з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o',
    п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts',
    ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  };
  const ascii = words
    .split('')
    .map((ch) => translitMap[ch] ?? ch)
    .join('')
    .replace(/[^a-z0-9_]/g, '');

  return ascii ? `blender_${ascii}.py` : 'blender_model_script.py';
}

const MAX_IMAGES_PER_MESSAGE = 4;
const MAX_IMAGE_DIMENSION = 1400;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Не удалось прочитать файл ${file.name}`));
    reader.readAsDataURL(file);
  });
}

async function prepareImageAttachment(file: File): Promise<ChatImageAttachment> {
  const rawDataUrl = await readFileAsDataUrl(file);
  const img = new Image();
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error(`Файл ${file.name} не является корректным изображением.`));
    img.src = rawDataUrl;
  });

  const needsResize =
    img.width > MAX_IMAGE_DIMENSION ||
    img.height > MAX_IMAGE_DIMENSION ||
    file.size > 900_000;

  let finalDataUrl = rawDataUrl;
  let finalMime = file.type && file.type.startsWith('image/') ? file.type : 'image/jpeg';

  if (needsResize) {
    const scale = Math.min(1, MAX_IMAGE_DIMENSION / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.drawImage(img, 0, 0, width, height);
      finalMime = file.type === 'image/png' && file.size <= 1_400_000 ? 'image/png' : 'image/jpeg';
      finalDataUrl =
        finalMime === 'image/png'
          ? canvas.toDataURL('image/png')
          : canvas.toDataURL('image/jpeg', 0.86);
    }
  }

  const base64 = finalDataUrl.split(',')[1] || '';
  return {
    id: `img-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    name: file.name || 'reference.jpg',
    mimeType: finalMime,
    data: base64,
    previewUrl: finalDataUrl,
  };
}

const SESSIONS_STORAGE_KEY = 'blender_chatbot_sessions_v1';
const ACTIVE_SESSION_KEY = 'blender_chatbot_active_session_v1';
const MAX_STORED_SESSIONS = 30;

function createSessionId(): string {
  return `chat-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function deriveSessionTitle(msgs: ChatMessage[]): string {
  const firstUser = msgs.find((m) => m.role === 'user');
  if (!firstUser) return 'Новый диалог';
  const clean = firstUser.text.replace(/\s+/g, ' ').trim();
  if (clean.length > 0) {
    return clean.length > 48 ? `${clean.slice(0, 48)}…` : clean;
  }
  if (firstUser.images && firstUser.images.length > 0) {
    return `Модель по фото (${firstUser.images.length} шт.)`;
  }
  return 'Новый диалог';
}

function formatSessionTime(ts: number): string {
  const date = new Date(ts);
  const now = new Date();
  const isSameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();
  if (isSameDay) {
    return date.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString('ru-RU', { day: '2-digit', month: 'short' });
}

function hydrateSession(raw: ChatSession): ChatSession {
  return {
    ...raw,
    messages: Array.isArray(raw.messages)
      ? raw.messages.map((m) => ({
          ...m,
          images: Array.isArray(m.images)
            ? m.images.map((img) => ({
                ...img,
                previewUrl:
                  img.previewUrl ||
                  (img.data ? `data:${img.mimeType};base64,${img.data}` : ''),
              }))
            : undefined,
        }))
      : [],
  };
}

function loadStoredSessions(): ChatSession[] {
  try {
    const raw = localStorage.getItem(SESSIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((s) => s && typeof s.id === 'string' && Array.isArray(s.messages))
      .map((s) => hydrateSession(s as ChatSession))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, MAX_STORED_SESSIONS);
  } catch {
    return [];
  }
}

function saveStoredSessions(sessions: ChatSession[]): void {
  const compact = sessions.slice(0, MAX_STORED_SESSIONS).map((s) => ({
    ...s,
    messages: s.messages.map((m) => ({
      ...m,
      images: m.images?.map(({ id, name, mimeType, data }) => ({
        id,
        name,
        mimeType,
        data,
        previewUrl: '',
      })),
    })),
  }));

  try {
    localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(compact));
  } catch {
    try {
      const stripped = compact.map((s, idx) =>
        idx >= 2
          ? {
              ...s,
              messages: s.messages.map((m) => ({ ...m, images: undefined })),
            }
          : s
      );
      localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(stripped));
    } catch {
      try {
        const textOnly = compact.slice(0, 15).map((s) => ({
          ...s,
          messages: s.messages.map((m) => ({ ...m, images: undefined })),
        }));
        localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(textOnly));
      } catch {
        // Ignore if storage is completely unavailable
      }
    }
  }
}

export function BlenderChatBot({
  showRepoDownload = false,
  theme = 'dark',
}: BlenderChatBotProps) {
  const [sessions, setSessions] = useState<ChatSession[]>(() => loadStoredSessions());
  const [activeSessionId, setActiveSessionId] = useState<string>(() => {
    try {
      const savedId = localStorage.getItem(ACTIVE_SESSION_KEY);
      const existing = loadStoredSessions();
      if (savedId && existing.some((s) => s.id === savedId)) {
        return savedId;
      }
      if (existing.length > 0) {
        return existing[0].id;
      }
    } catch {
      // ignore storage errors
    }
    return createSessionId();
  });

  const initialActiveSession = useMemo(() => {
    return sessions.find((s) => s.id === activeSessionId) ?? null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [messages, setMessages] = useState<ChatMessage[]>(
    () => initialActiveSession?.messages ?? []
  );
  const [selectedScriptMessageId, setSelectedScriptMessageId] = useState<string | null>(
    () => initialActiveSession?.selectedScriptMessageId ?? null
  );
  const [historyOpen, setHistoryOpen] = useState<boolean>(
    () => loadStoredSessions().length > 0
  );
  const [input, setInput] = useState('');
  const [pendingImages, setPendingImages] = useState<ChatImageAttachment[]>([]);
  const [isDraggingImages, setIsDraggingImages] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [isStreaming, setIsStreaming] = useState(false);
  const [copied, setCopied] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const isLight = theme === 'light';

  const extractedScripts = useMemo<ExtractedScript[]>(() => {
    const list: ExtractedScript[] = [];
    for (const msg of messages) {
      if (msg.role !== 'model') continue;
      const { code, isComplete } = extractPythonFromText(msg.text);
      if (code && code.trim().length > 0) {
        list.push({
          messageId: msg.id,
          code,
          isComplete,
          lineCount: code.split('\n').length,
        });
      }
    }
    return list;
  }, [messages]);

  const activeScript = useMemo(() => {
    if (extractedScripts.length === 0) return null;
    if (selectedScriptMessageId) {
      const found = extractedScripts.find((s) => s.messageId === selectedScriptMessageId);
      if (found) return found;
    }
    return extractedScripts[extractedScripts.length - 1];
  }, [extractedScripts, selectedScriptMessageId]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, isStreaming]);

  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_SESSION_KEY, activeSessionId);
    } catch {
      // ignore storage errors
    }
  }, [activeSessionId]);

  useEffect(() => {
    if (messages.length === 0) return;

    setSessions((prev) => {
      const existing = prev.find((s) => s.id === activeSessionId);
      const lastExisting = existing?.messages[existing.messages.length - 1];
      const lastCurrent = messages[messages.length - 1];
      const contentChanged =
        !existing ||
        existing.messages.length !== messages.length ||
        lastExisting?.text !== lastCurrent?.text ||
        lastExisting?.error !== lastCurrent?.error;

      const nextSession: ChatSession = {
        id: activeSessionId,
        title: deriveSessionTitle(messages),
        updatedAt: contentChanged ? Date.now() : existing.updatedAt,
        messages,
        selectedScriptMessageId,
      };

      const filtered = prev.filter((s) => s.id !== activeSessionId);
      const nextList = [nextSession, ...filtered]
        .sort((a, b) => b.updatedAt - a.updatedAt)
        .slice(0, MAX_STORED_SESSIONS);

      saveStoredSessions(nextList);
      return nextList;
    });
  }, [messages, selectedScriptMessageId, activeSessionId]);

  const handleStop = () => {
    abortRef.current?.abort();
    abortRef.current = null;
    setIsStreaming(false);
  };

  const handleReset = () => {
    handleStop();
    setActiveSessionId(createSessionId());
    setMessages([]);
    setSelectedScriptMessageId(null);
    setInput('');
    setPendingImages([]);
    setImageError(null);
  };

  const handleSelectSession = (session: ChatSession) => {
    if (session.id === activeSessionId) return;
    handleStop();
    setActiveSessionId(session.id);
    setMessages(session.messages);
    setSelectedScriptMessageId(session.selectedScriptMessageId);
    setInput('');
    setPendingImages([]);
    setImageError(null);
  };

  const handleDeleteSession = (sessionId: string) => {
    setSessions((prev) => {
      const next = prev.filter((s) => s.id !== sessionId);
      saveStoredSessions(next);
      return next;
    });

    if (sessionId === activeSessionId) {
      handleStop();
      setActiveSessionId(createSessionId());
      setMessages([]);
      setSelectedScriptMessageId(null);
      setInput('');
      setPendingImages([]);
      setImageError(null);
    }
  };

  const handleClearHistory = () => {
    handleStop();
    setSessions([]);
    saveStoredSessions([]);
    setActiveSessionId(createSessionId());
    setMessages([]);
    setSelectedScriptMessageId(null);
    setInput('');
    setPendingImages([]);
    setImageError(null);
  };

  const addImageFiles = async (fileList: FileList | File[]) => {
    setImageError(null);
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) return;

    const remainingSlots = MAX_IMAGES_PER_MESSAGE - pendingImages.length;
    if (remainingSlots <= 0) {
      setImageError(`Можно прикрепить не более ${MAX_IMAGES_PER_MESSAGE} изображений к одному сообщению.`);
      return;
    }

    try {
      const prepared = await Promise.all(
        files.slice(0, remainingSlots).map((file) => prepareImageAttachment(file))
      );
      setPendingImages((prev) => [...prev, ...prepared].slice(0, MAX_IMAGES_PER_MESSAGE));
    } catch (err) {
      setImageError(
        err instanceof Error ? err.message : 'Не удалось обработать выбранное изображение.'
      );
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files.length > 0) {
      void addImageFiles(e.target.files);
    }
    e.target.value = '';
  };

  const handlePaste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const item of Array.from(items)) {
      if (item.type.startsWith('image/')) {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void addImageFiles(files);
    }
  };

  const handleDrop = (e: DragEvent<HTMLFormElement>) => {
    e.preventDefault();
    setIsDraggingImages(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      void addImageFiles(e.dataTransfer.files);
    }
  };

  const sendMessage = async (promptText?: string) => {
    const trimmed = (promptText ?? input).trim();
    const attached = promptText ? [] : pendingImages;
    if ((!trimmed && attached.length === 0) || isStreaming) return;

    const userMsg: ChatMessage = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: trimmed,
      images: attached.length > 0 ? attached : undefined,
    };
    const modelMsgId = `model-${Date.now() + 1}`;
    const placeholderModelMsg: ChatMessage = {
      id: modelMsgId,
      role: 'model',
      text: '',
    };

    const nextConversation = [...messages, userMsg];
    setMessages([...nextConversation, placeholderModelMsg]);
    setSelectedScriptMessageId(modelMsgId);
    if (!promptText) {
      setInput('');
      setPendingImages([]);
      setImageError(null);
    }
    setIsStreaming(true);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch('/api/blender-chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: nextConversation.map((m) => ({
            role: m.role,
            text: m.text,
            images: m.images?.map((img) => ({
              mimeType: img.mimeType,
              data: img.data,
            })),
          })),
        }),
        signal: controller.signal,
      });

      if (!response.ok) {
        let errorMessage = `Ошибка сервера (${response.status})`;
        try {
          const errJson = (await response.json()) as { error?: string };
          if (errJson?.error) errorMessage = errJson.error;
        } catch {
          // ignore non-json error body
        }
        setMessages((prev) =>
          prev.map((m) => (m.id === modelMsgId ? { ...m, error: errorMessage } : m))
        );
        return;
      }

      if (!response.body) {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === modelMsgId ? { ...m, error: 'Сервер не вернул поток данных.' } : m
          )
        );
        return;
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += decoder.decode(value, { stream: true });
        const events = buffer.split('\n\n');
        buffer = events.pop() ?? '';

        for (const eventChunk of events) {
          const line = eventChunk
            .split('\n')
            .find((l) => l.startsWith('data: '));
          if (!line) continue;

          try {
            const payload = JSON.parse(line.slice(6)) as {
              delta?: string;
              error?: string;
              done?: boolean;
            };

            if (payload.error) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === modelMsgId ? { ...m, error: payload.error } : m
                )
              );
            } else if (payload.delta) {
              setMessages((prev) =>
                prev.map((m) =>
                  m.id === modelMsgId
                    ? { ...m, text: m.text + payload.delta }
                    : m
                )
              );
            }
          } catch {
            // ignore malformed sse frame
          }
        }
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        setMessages((prev) =>
          prev.map((m) =>
            m.id === modelMsgId
              ? {
                  ...m,
                  error:
                    err instanceof Error
                      ? err.message
                      : 'Сетевая ошибка при генерации скрипта.',
                }
              : m
          )
        );
      }
    } finally {
      abortRef.current = null;
      setIsStreaming(false);
    }
  };

  const handleCopyCode = async () => {
    if (!activeScript?.code) return;
    await navigator.clipboard.writeText(activeScript.code);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const handleDownloadPy = () => {
    if (!activeScript?.code) return;
    const blob = new Blob([activeScript.code], { type: 'text/x-python;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = buildFilename(messages);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const shellBg = isLight ? 'bg-slate-50 text-slate-900' : 'bg-slate-950 text-slate-100';
  const panelBg = isLight
    ? 'bg-white border-slate-200'
    : 'bg-slate-900/90 border-slate-800';
  const subPanelBg = isLight
    ? 'bg-slate-50 border-slate-200'
    : 'bg-slate-950/70 border-slate-800';
  const mutedText = isLight ? 'text-slate-500' : 'text-slate-400';

  return (
    <div className={`${shellBg} min-h-[calc(100vh-61px)] px-4 sm:px-6 py-5`}>
      <div className="max-w-[1440px] mx-auto flex flex-col gap-4 h-full">
        {/* Top intro & repo export strip */}
        <div
          className={`${panelBg} border rounded-xl px-5 py-4 flex flex-wrap items-center justify-between gap-4`}
        >
          <div>
            <h1 className="font-display text-xl sm:text-2xl font-semibold tracking-tight">
              Конструктор Python-скриптов для Blender
            </h1>
            <p className={`text-xs sm:text-sm mt-0.5 ${mutedText}`}>
              Опишите любую 3D-модель или попросите правки в диалоге — получите готовый bmesh-скрипт с PBR-материалами, светом и анимацией.
            </p>
          </div>

          <div className="flex items-center gap-2.5 flex-wrap">
            <button
              type="button"
              onClick={() => setHistoryOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                historyOpen
                  ? isLight
                    ? 'border-sky-600 bg-sky-50 text-sky-900'
                    : 'border-sky-500 bg-sky-950/60 text-sky-100'
                  : isLight
                  ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
              }`}
            >
              <History className="w-3.5 h-3.5" />
              История ({sessions.length})
            </button>

            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleReset}
                className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium border transition-colors cursor-pointer ${
                  isLight
                    ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                    : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                }`}
              >
                <Plus className="w-3.5 h-3.5" />
                Новый чат
              </button>
            )}

            {showRepoDownload && (
              <a
                href="/api/export-repo"
                download="blender-python-chatbot-repo.zip"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-sky-700 hover:bg-sky-800 text-white transition-colors"
              >
                <FolderArchive className="w-3.5 h-3.5" />
                Скачать репозиторий (.ZIP)
              </a>
            )}
          </div>
        </div>

        {/* Workbench Layout with Optional History Rail */}
        <div className="flex flex-col lg:flex-row gap-4 flex-1 items-stretch">
          {historyOpen && (
            <aside
              className={`${panelBg} border rounded-xl lg:w-[256px] shrink-0 flex flex-col min-h-[240px] max-h-[360px] lg:max-h-[calc(100vh-200px)] overflow-hidden`}
            >
              <div
                className={`px-3.5 py-3 border-b ${
                  isLight ? 'border-slate-200' : 'border-slate-800'
                } flex items-center justify-between gap-2`}
              >
                <span className="text-xs font-semibold uppercase tracking-wider">
                  История чатов
                </span>
                <button
                  type="button"
                  onClick={handleReset}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border transition-colors cursor-pointer ${
                    isLight
                      ? 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  <Plus className="w-3 h-3" />
                  Новый
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-2 space-y-1.5">
                {sessions.length === 0 ? (
                  <div className="px-2 py-6 text-center">
                    <MessageSquare className={`w-6 h-6 mx-auto mb-2 opacity-40 ${mutedText}`} />
                    <p className={`text-xs ${mutedText}`}>
                      Сохранённых диалогов пока нет. Отправьте первый запрос, и чат появится здесь.
                    </p>
                  </div>
                ) : (
                  sessions.map((session) => {
                    const isActive = session.id === activeSessionId;
                    const reqCount = session.messages.filter((m) => m.role === 'user').length;
                    return (
                      <div
                        key={session.id}
                        className={`group relative rounded-lg border transition-colors ${
                          isActive
                            ? isLight
                              ? 'bg-sky-50 border-sky-600 text-sky-950'
                              : 'bg-sky-950/60 border-sky-500 text-sky-50'
                            : isLight
                            ? 'bg-slate-50/70 border-slate-200 hover:bg-slate-100 text-slate-800'
                            : 'bg-slate-950/60 border-slate-800 hover:bg-slate-800/70 text-slate-200'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectSession(session)}
                          className="w-full text-left p-2.5 pr-8 cursor-pointer"
                        >
                          <p className="text-xs font-medium leading-snug line-clamp-2">
                            {session.title}
                          </p>
                          <div className={`mt-1 flex items-center gap-2 text-[11px] font-mono-tabular ${mutedText}`}>
                            <span>{formatSessionTime(session.updatedAt)}</span>
                            <span>·</span>
                            <span>{reqCount} запр.</span>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeleteSession(session.id);
                          }}
                          title="Удалить чат"
                          className={`absolute top-2 right-1.5 p-1 rounded opacity-70 lg:opacity-0 group-hover:opacity-100 focus:opacity-100 transition-opacity cursor-pointer ${
                            isLight
                              ? 'text-slate-400 hover:text-red-600 hover:bg-red-50'
                              : 'text-slate-500 hover:text-red-400 hover:bg-slate-800'
                          }`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })
                )}
              </div>

              {sessions.length > 0 && (
                <div
                  className={`p-2 border-t ${
                    isLight ? 'border-slate-200' : 'border-slate-800'
                  }`}
                >
                  <button
                    type="button"
                    onClick={handleClearHistory}
                    className={`w-full py-1.5 rounded-lg text-[11px] font-medium transition-colors cursor-pointer ${
                      isLight
                        ? 'text-slate-500 hover:text-red-600 hover:bg-red-50'
                        : 'text-slate-400 hover:text-red-400 hover:bg-slate-800'
                    }`}
                  >
                    Очистить историю
                  </button>
                </div>
              )}
            </aside>
          )}

          {/* Two-column Split Workbench */}
          <div className="flex-1 grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Left Column: Conversation */}
            <section
              className={`${panelBg} border rounded-xl lg:col-span-5 flex flex-col min-h-[560px] max-h-[calc(100vh-200px)] overflow-hidden`}
            >
            <div
              className={`px-4 py-3 border-b ${
                isLight ? 'border-slate-200' : 'border-slate-800'
              } flex items-center justify-between`}
            >
              <span
                className={`text-xs font-semibold uppercase tracking-wider ${
                  isLight ? 'text-sky-700' : 'text-sky-400'
                }`}
              >
                Диалог и постановка задачи
              </span>
              <span className={`text-xs font-mono-tabular ${mutedText}`}>
                {messages.filter((m) => m.role === 'user').length} запросов
              </span>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              {messages.length === 0 ? (
                <div className="space-y-4 py-2">
                  <div className={`${subPanelBg} border rounded-lg p-4`}>
                    <p className="text-sm font-medium mb-1">
                      Как работать с генератором:
                    </p>
                    <p className={`text-xs leading-relaxed ${mutedText}`}>
                      Напишите, какой объект нужно построить в Blender, или прикрепите фото/чертёж (кнопкой, перетаскиванием или через Ctrl+V). После получения скрипта дорабатывайте его следующими сообщениями.
                    </p>
                  </div>

                  <div>
                    <p className={`text-xs font-medium mb-2 ${mutedText}`}>
                      Примеры описаний моделей:
                    </p>
                    <div className="grid grid-cols-1 gap-2">
                      {STARTER_PROMPTS.map((sample) => (
                        <button
                          key={sample}
                          type="button"
                          onClick={() => sendMessage(sample)}
                          className={`text-left text-xs leading-relaxed p-3 rounded-lg border transition-colors cursor-pointer ${
                            isLight
                              ? 'bg-slate-50 border-slate-200 hover:border-sky-600 hover:bg-sky-50/40 text-slate-700'
                              : 'bg-slate-950/60 border-slate-800 hover:border-sky-500 hover:bg-slate-800/70 text-slate-300'
                          }`}
                        >
                          {sample}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              ) : (
                messages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const parsed = isUser ? null : extractPythonFromText(msg.text);
                  const scriptObj = extractedScripts.find(
                    (s) => s.messageId === msg.id
                  );

                  return (
                    <div
                      key={msg.id}
                      className={`flex flex-col ${
                        isUser ? 'items-end' : 'items-start'
                      }`}
                    >
                      <div
                        className={`max-w-[92%] rounded-xl px-3.5 py-2.5 text-sm leading-relaxed ${
                          isUser
                            ? 'bg-sky-700 text-white'
                            : isLight
                            ? 'bg-slate-100 text-slate-900 border border-slate-200'
                            : 'bg-slate-800/80 text-slate-100 border border-slate-700'
                        }`}
                      >
                        {isUser ? (
                          <div className="space-y-2">
                            {msg.images && msg.images.length > 0 && (
                              <div className="flex flex-wrap gap-2">
                                {msg.images.map((img) => (
                                  <img
                                    key={img.id}
                                    src={img.previewUrl}
                                    alt={img.name}
                                    className="w-24 h-24 object-cover rounded-lg border border-white/20"
                                  />
                                ))}
                              </div>
                            )}
                            {msg.text && (
                              <p className="whitespace-pre-wrap">{msg.text}</p>
                            )}
                          </div>
                        ) : (
                          <div className="space-y-2.5">
                            {msg.error ? (
                              <p className="text-xs text-red-500 font-medium">
                                {msg.error}
                              </p>
                            ) : parsed?.summary ? (
                              <p className="whitespace-pre-wrap text-[13px]">
                                {parsed.summary}
                              </p>
                            ) : !parsed?.code ? (
                              <p className={`text-xs ${mutedText}`}>
                                Проектирую геометрию и материалы для Blender...
                              </p>
                            ) : null}

                            {scriptObj && (
                              <button
                                type="button"
                                onClick={() => setSelectedScriptMessageId(msg.id)}
                                className={`w-full flex items-center justify-between gap-3 px-3 py-2 rounded-lg border text-left text-xs transition-colors cursor-pointer ${
                                  activeScript?.messageId === msg.id
                                    ? isLight
                                      ? 'bg-sky-50 border-sky-600 text-sky-900'
                                      : 'bg-sky-950/60 border-sky-500 text-sky-100'
                                    : isLight
                                    ? 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                                    : 'bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800'
                                }`}
                              >
                                <span className="inline-flex items-center gap-2 font-medium">
                                  <Code2 className="w-4 h-4 text-sky-500 shrink-0" />
                                  {scriptObj.isComplete
                                    ? 'Python-скрипт готов'
                                    : 'Генерация скрипта...'}
                                </span>
                                <span className="font-mono-tabular opacity-80">
                                  {scriptObj.lineCount} строк
                                </span>
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendMessage();
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingImages(true);
              }}
              onDragLeave={() => setIsDraggingImages(false)}
              onDrop={handleDrop}
              className={`p-3 border-t transition-colors ${
                isDraggingImages
                  ? isLight
                    ? 'border-sky-600 bg-sky-50'
                    : 'border-sky-500 bg-sky-950/30'
                  : isLight
                  ? 'border-slate-200 bg-white'
                  : 'border-slate-800 bg-slate-900'
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                multiple
                onChange={handleFileChange}
                className="hidden"
              />

              {imageError && (
                <p className="text-xs text-red-500 font-medium mb-2">
                  {imageError}
                </p>
              )}

              {pendingImages.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-2.5">
                  {pendingImages.map((img) => (
                    <div
                      key={img.id}
                      className="relative group w-14 h-14 rounded-lg overflow-hidden border border-slate-500/40 shrink-0"
                    >
                      <img
                        src={img.previewUrl}
                        alt={img.name}
                        className="w-full h-full object-cover"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setPendingImages((prev) =>
                            prev.filter((item) => item.id !== img.id)
                          )
                        }
                        title="Удалить фото"
                        className="absolute top-0.5 right-0.5 w-4 h-4 rounded-full bg-slate-900/80 text-white flex items-center justify-center hover:bg-red-600 cursor-pointer"
                      >
                        <X className="w-2.5 h-2.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex items-end gap-2">
                <button
                  type="button"
                  disabled={isStreaming || pendingImages.length >= MAX_IMAGES_PER_MESSAGE}
                  onClick={() => fileInputRef.current?.click()}
                  title="Прикрепить фото или референс (до 4 шт.)"
                  className={`h-[42px] w-[42px] rounded-lg border flex items-center justify-center disabled:opacity-40 transition-colors cursor-pointer shrink-0 ${
                    isLight
                      ? 'border-slate-300 bg-slate-50 text-slate-700 hover:bg-slate-100'
                      : 'border-slate-700 bg-slate-950 text-slate-300 hover:bg-slate-800'
                  }`}
                >
                  <ImagePlus className="w-4 h-4" />
                </button>

                <textarea
                  rows={2}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onPaste={handlePaste}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      sendMessage();
                    }
                  }}
                  placeholder="Опишите модель или вставьте фото (Ctrl+V / перетащите сюда)..."
                  className={`flex-1 resize-none rounded-lg border px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-sky-600 ${
                    isLight
                      ? 'bg-slate-50 border-slate-300 text-slate-900 placeholder:text-slate-400'
                      : 'bg-slate-950 border-slate-700 text-slate-100 placeholder:text-slate-500'
                  }`}
                />
                {isStreaming ? (
                  <button
                    type="button"
                    onClick={handleStop}
                    title="Остановить генерацию"
                    className="h-[42px] px-3.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Square className="w-3.5 h-3.5" />
                    Стоп
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={!input.trim() && pendingImages.length === 0}
                    className="h-[42px] px-4 rounded-lg bg-sky-700 hover:bg-sky-800 disabled:opacity-40 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Создать
                  </button>
                )}
              </div>
            </form>
          </section>

          {/* Right Column: Code Output Panel */}
          <section
            className={`${panelBg} border rounded-xl lg:col-span-7 flex flex-col min-h-[560px] max-h-[calc(100vh-200px)] overflow-hidden`}
          >
            <div
              className={`px-4 py-3 border-b ${
                isLight ? 'border-slate-200' : 'border-slate-800'
              } flex flex-wrap items-center justify-between gap-3`}
            >
              <div className="flex items-center gap-2.5">
                <Terminal className="w-4 h-4 text-sky-500" />
                <span className="text-xs font-semibold uppercase tracking-wider">
                  Код для Blender (.PY)
                </span>
                {activeScript && (
                  <span
                    className={`text-xs font-mono-tabular px-2 py-0.5 rounded border ${
                      isLight
                        ? 'bg-slate-100 border-slate-200 text-slate-600'
                        : 'bg-slate-950 border-slate-800 text-slate-400'
                    }`}
                  >
                    {activeScript.lineCount} строк · Blender 3.6–5.0+
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!activeScript?.code}
                  onClick={handleCopyCode}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium border disabled:opacity-40 transition-colors cursor-pointer ${
                    isLight
                      ? 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                      : 'border-slate-700 bg-slate-800 text-slate-200 hover:bg-slate-700'
                  }`}
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-emerald-500" />
                      Скопировано
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Копировать
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={!activeScript?.code}
                  onClick={handleDownloadPy}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-sky-700 hover:bg-sky-800 disabled:opacity-40 text-white transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Скачать .py
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-auto bg-[#0b1120] text-slate-200 p-4">
              {activeScript?.code ? (
                <pre className="font-mono-tabular text-xs leading-relaxed whitespace-pre select-all">
                  <code>{activeScript.code}</code>
                </pre>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center px-6 text-slate-400">
                  <Code2 className="w-10 h-10 mb-3 text-slate-600" />
                  <p className="text-sm font-medium text-slate-300">
                    Здесь появится сгенерированный Python-скрипт
                  </p>
                  <p className="text-xs max-w-md mt-1.5 leading-relaxed text-slate-500">
                    Отправьте описание модели в чат слева или выберите готовый шаблон. Скрипт строится через Data API и bmesh без хрупких вызовов контекста интерфейса Blender.
                  </p>
                </div>
              )}
            </div>

            <div
              className={`px-4 py-2.5 border-t text-xs flex flex-wrap items-center justify-between gap-2 ${
                isLight
                  ? 'border-slate-200 bg-slate-50 text-slate-600'
                  : 'border-slate-800 bg-slate-900 text-slate-400'
              }`}
            >
              <span>
                Запуск в Blender: вкладка <strong className="font-semibold">Scripting</strong> → New → Вставить код → <strong className="font-semibold">Alt+P</strong>
              </span>
              {activeScript && !activeScript.isComplete && isStreaming && (
                <span className="text-sky-500 font-medium">
                  Потоковая генерация кода...
                </span>
              )}
            </div>
          </section>
          </div>
        </div>
      </div>
    </div>
  );
}
