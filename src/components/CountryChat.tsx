import { Check, Link2, MessageCircle, Send } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { CountryDef } from '../data/countries.ts';
import type { ChatMessage } from '../data/santaService.ts';
import {
  buildCountryInviteUrl,
  MAX_CHAT_MESSAGES,
  MAX_CHAT_TEXT_LENGTH,
  sanitizeChatText,
} from '../utils/gameLogic.ts';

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
  const [inviteCopied, setInviteCopied] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);
  const stickBottomRef = useRef(true);

  useEffect(() => {
    stickBottomRef.current = true;
    setLocalError(null);
    setInviteCopied(false);
  }, [country.id]);

  const handleCopyInvite = async () => {
    const origin = typeof window !== 'undefined' ? window.location.origin : 'https://xclaus.com';
    const url = buildCountryInviteUrl(origin, country.id);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = url;
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      document.body.removeChild(ta);
    }
    setInviteCopied(true);
    window.setTimeout(() => setInviteCopied(false), 1800);
  };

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
      <div className="flex items-center justify-between rounded-2xl border-2 border-white/12 bg-[#081829]/75 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-lg leading-none">{country.flag}</span>
          <div className="min-w-0">
            <div className="font-display truncate text-sm font-bold text-[#fffaf0]">
              {country.name} Chat
            </div>
            <div className="text-[11px] font-semibold text-[#88a8c7]">
              Latest {MAX_CHAT_MESSAGES} messages kept
            </div>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            onClick={handleCopyInvite}
            aria-label={`Copy invite link for ${country.name}`}
            className="font-display inline-flex items-center gap-1 rounded-xl border border-[#2ec492]/50 bg-[#2ec492]/15 px-2.5 py-1 text-[11px] font-bold text-[#7ce0c2] transition hover:bg-[#2ec492]/25"
          >
            {inviteCopied ? <Check className="h-3 w-3" /> : <Link2 className="h-3 w-3" />}
            <span>{inviteCopied ? 'Copied!' : 'Invite'}</span>
          </button>
          <span className="font-display shrink-0 text-xs font-bold text-[#ffca45] tabular-nums">
            {messages.length}/{MAX_CHAT_MESSAGES}
          </span>
        </div>
      </div>

      <div
        ref={listRef}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 64;
        }}
        className="thin-scroll min-h-0 flex-1 space-y-2 overflow-y-auto rounded-2xl border-2 border-white/10 bg-[#081829]/60 p-3"
      >
        {loading ? (
          <div className="flex h-full items-center justify-center text-xs font-semibold text-[#88a8c7]">
            Loading chat…
          </div>
        ) : errorText ? (
          <div className="flex h-full items-center justify-center px-4 text-center text-xs font-semibold text-[#f08b8b]">
            {errorText}
          </div>
        ) : messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 px-4 text-center text-xs font-semibold text-[#88a8c7]">
            <MessageCircle className="h-7 w-7 text-[#ffca45] opacity-65" />
            <span>No messages in {country.name} yet. Say hi to fellow elves!</span>
          </div>
        ) : (
          messages.map((msg) => {
            const isSystem =
              msg.authorName === 'Santa Sleigh' || msg.text.startsWith('🎉 Santa just arrived');
            const isMine = !isSystem && msg.playerId === currentPlayerId;
            if (isSystem) {
              return (
                <div key={msg.id} className="flex justify-center">
                  <div className="w-full rounded-2xl border-2 border-[#ffca45]/50 bg-[#ffca45]/12 px-3 py-2 text-center">
                    <div className="font-display text-[11px] font-bold text-[#ffe88d]">
                      {msg.text}
                    </div>
                  </div>
                </div>
              );
            }
            return (
              <div
                key={msg.id}
                className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl border-2 px-3 py-2 ${
                    isMine
                      ? 'border-[#2ec492]/60 bg-[#2ec492]/20 text-[#e7fbf5]'
                      : 'border-white/12 bg-[#142d49]/95 text-[#fffaf0]'
                  }`}
                >
                  <div className="mb-0.5 flex items-baseline justify-between gap-2 text-[11px]">
                    <span
                      className={`truncate font-bold ${
                        isMine ? 'text-[#7ce0c2]' : 'text-[#ffca45]'
                      }`}
                    >
                      {msg.authorName}
                    </span>
                    <span className="shrink-0 font-semibold text-[#88a8c7] tabular-nums">
                      {formatMessageTime(msg.createdAtMs)}
                    </span>
                  </div>
                  <p className="break-words text-xs font-semibold leading-relaxed whitespace-pre-wrap">
                    {msg.text}
                  </p>
                </div>
              </div>
            );
          })
        )}
      </div>

      {localError && <div className="px-1 text-xs font-bold text-[#f08b8b]">{localError}</div>}

      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <div className="relative flex-1">
          <input
            type="text"
            value={draft}
            maxLength={MAX_CHAT_TEXT_LENGTH}
            onChange={(e) => setDraft(e.target.value)}
            placeholder={`Message ${country.name} chat…`}
            aria-label="Message text"
            className="w-full rounded-2xl border-2 border-white/15 bg-[#081829]/90 py-2.5 pr-12 pl-3.5 text-sm font-semibold text-[#fffaf0] placeholder-[#6c859e] outline-none transition focus:border-[#2ec492]"
          />
          {draft.length > MAX_CHAT_TEXT_LENGTH - 50 && (
            <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[11px] font-bold text-[#a6c1db] tabular-nums">
              {MAX_CHAT_TEXT_LENGTH - draft.length}
            </span>
          )}
        </div>
        <button
          type="submit"
          disabled={!sanitizeChatText(draft) || sending}
          aria-label="Send message"
          className="cartoon-btn-green flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Send className="h-4 w-4 stroke-[2.5]" />
        </button>
      </form>
    </div>
  );
}
