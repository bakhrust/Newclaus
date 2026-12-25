import { MessageCircle, Send } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { CountryDef } from '../data/countries.ts';
import type { ChatMessage } from '../data/santaService.ts';
import { MAX_CHAT_MESSAGES, MAX_CHAT_TEXT_LENGTH, sanitizeChatText } from '../utils/gameLogic.ts';

interface CountryChatProps {
  country: CountryDef;
  messages: ChatMessage[];
  loading: boolean;
  errorText: string | null;
  currentPlayerId: string;
  onSend: (text: string) => Promise<void>;
}

function formatMessageTime(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function CountryChat({
  country,
  messages,
  loading,
  errorText,
  currentPlayerId,
  onSend,
}: CountryChatProps) {
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const stickBottomRef = useRef(true);

  useEffect(() => {
    stickBottomRef.current = true;
    setLocalError(null);
  }, [country.id]);

  useEffect(() => {
    const el = listRef.current;
    if (!el || !stickBottomRef.current) return;
    el.scrollTop = el.scrollHeight;
  }, [messages, country.id]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeChatText(draft);
    if (!cleaned || sending) return;
    setSending(true);
    setLocalError(null);
    try {
      await onSend(cleaned);
      setDraft('');
      stickBottomRef.current = true;
    } catch {
      setLocalError('Failed to send message. Please try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="flex h-full min-h-0 flex-col gap-2.5">
      <div className="flex items-center justify-between rounded-xl border border-white/10 bg-[#07111d]/70 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-base leading-none">{country.flag}</span>
          <div className="min-w-0">
            <div className="truncate text-xs font-semibold text-[#edf4fc]">
              Chat: {country.name}
            </div>
            <div className="text-[10px] text-[#7f98b2]">
              Auto-pruned: latest {MAX_CHAT_MESSAGES} messages kept
            </div>
          </div>
        </div>
        <span className="shrink-0 rounded-md bg-white/6 px-2 py-0.5 text-[11px] font-semibold text-[#f4c152] tabular-nums">
          {messages.length} / {MAX_CHAT_MESSAGES}
        </span>
      </div>

      <div
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
        }}
        className="thin-scroll min-h-0 flex-1 space-y-2 overflow-y-auto rounded-xl border border-white/8 bg-[#07111d]/55 p-2.5"
      >
        {loading ? (
          <div className="flex h-full items-center justify-center text-xs text-[#7f98b2]">
            Loading chat…
          </div>
        ) : errorText ? (
          <div className="flex h-full items-center justify-center px-4 text-center text-xs text-[#f08b8b]">
            {errorText}
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-xs text-[#7f98b2]">
            <MessageCircle className="h-6 w-6 opacity-45" />
            <span>No messages in {country.name} yet. Be the first to say hi!</span>
          </div>
        ) : (
          messages.map((msg) => {
            const isMine = msg.playerId === currentPlayerId;
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl border px-3 py-1.5 ${
                    isMine
                      ? 'border-[#3fb593]/45 bg-[#3fb593]/18 text-[#e7fbf5]'
                      : 'border-white/10 bg-[#10243a]/90 text-[#edf4fc]'
                  }`}
                >
                  <div className="mb-0.5 flex items-baseline justify-between gap-2 text-[10px]">
                    <span
                      className={`truncate font-semibold ${
                        isMine ? 'text-[#7ce0c2]' : 'text-[#f4c152]'
                      }`}
                    >
                      {msg.authorName}
                    </span>
                    <span className="shrink-0 text-[#7f98b2] tabular-nums">
                      {formatMessageTime(msg.createdAtMs)}
                    </span>
                  </div>
                  <p className="break-words text-xs leading-relaxed whitespace-pre-wrap">
                    {msg.text}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      {localError && <div className="px-1 text-[11px] text-[#f08b8b]">{localError}</div>}

      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <div className="relative flex-1">
          <input
            type="text"
            value={draft}
            maxLength={MAX_CHAT_TEXT_LENGTH}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`Message ${country.name} chat…`}
            aria-label="Message text"
            className="w-full rounded-xl border border-white/12 bg-[#07111d]/85 py-2.5 pr-12 pl-3 text-sm text-[#edf4fc] placeholder-[#6c859e] outline-none transition focus:border-[#3fb593]/65"
          />
          {draft.length > MAX_CHAT_TEXT_LENGTH - 50 && (
            <span className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-[10px] text-[#92abc4] tabular-nums">
              {MAX_CHAT_TEXT_LENGTH - draft.length}
            </span>
          )}
        </div>
        <button
          type="submit"
          disabled={!sanitizeChatText(draft) || sending}
          aria-label="Send message"
          className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#3fb593] text-[#06141a] transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send className="h-4 w-4" />
        </button>
      </form>
    </div>
  );
}
