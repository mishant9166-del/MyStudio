import React, { useEffect, useRef, useState } from 'react';
import { ShieldCheck, Send, KeyRound, RefreshCw, Activity, Square, Wrench, RotateCcw, LifeBuoy } from 'lucide-react';
import { fetchServerAiUsage, getDesktopAuthToken, getDesktopServerBaseUrl, openAiHelpWebSocket, type ServerAiQuota } from './serverAiClient';
import { useAiCopilot } from './useAiCopilot';
import { executeAllowedFixAction, type FixExecutionResult, type ProposedFixAction } from './aiFixExecutor';
import { useRecording } from '../context/RecordingContext';
import { useStreaming } from '../context/StreamingContext';

interface HelpMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
}

export const AiHelpDiagnosticsPanel: React.FC = () => {
  const { hasApiKey, apiKeySource, saveApiKey } = useAiCopilot();
  const { isRecording } = useRecording();
  const { isStreaming } = useStreaming();
  const [quota, setQuota] = useState<ServerAiQuota | null>(null);
  const [quotaError, setQuotaError] = useState('');
  const [consentGiven, setConsentGiven] = useState(false);
  const [connected, setConnected] = useState(false);
  const [includeDiag, setIncludeDiag] = useState(true);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [messages, setMessages] = useState<HelpMessage[]>([]);
  const [pendingFix, setPendingFix] = useState<ProposedFixAction | null>(null);
  const [lastFixResult, setLastFixResult] = useState<{ action: ProposedFixAction; result: FixExecutionResult } | null>(null);
  const [ticketStatus, setTicketStatus] = useState('');
  const [ownKeyInput, setOwnKeyInput] = useState('');
  const [ownKeyStatus, setOwnKeyStatus] = useState('');
  const [showOwnKeyBox, setShowOwnKeyBox] = useState(false);
  const wsRef = useRef<WebSocket | null>(null);

  const loadUsage = async () => {
    const res = await fetchServerAiUsage();
    if (res.ok && res.quota) {
      setQuota(res.quota);
      setQuotaError('');
    } else {
      setQuotaError(res.error || 'Could not load AI quota.');
    }
  };

  useEffect(() => {
    loadUsage();
    return () => {
      if (wsRef.current) {
        try { wsRef.current.close(); } catch {}
        wsRef.current = null;
      }
    };
  }, []);

  const handleStopSession = () => {
    if (wsRef.current) {
      try { wsRef.current.close(); } catch {}
      wsRef.current = null;
    }
    setConnected(false);
    setSending(false);
    setPendingFix(null);
    setConsentGiven(false);
    setMessages((prev) => [
      ...prev,
      { id: String(Date.now()), role: 'system', text: 'AI help session stopped.' },
    ]);
  };

  const handleConsentAndConnect = () => {
    if (wsRef.current) {
      try { wsRef.current.close(); } catch {}
    }
    const ws = openAiHelpWebSocket({
      onMessage: (msg) => {
        if (msg.type === 'welcome') {
          if (msg.quota) setQuota(msg.quota);
          ws?.send(JSON.stringify({ type: 'consent', accepted: true }));
        } else if (msg.type === 'consent_ack' && msg.accepted) {
          setConsentGiven(true);
          setConnected(true);
          setMessages((prev) => [
            ...prev,
            {
              id: String(Date.now()),
              role: 'system',
              text: 'Connected (15-min limit). Safe fixes are covered by session consent; sensitive changes ask every time.',
            },
          ]);
        } else if (msg.type === 'reply') {
          setSending(false);
          if (msg.quota) setQuota(msg.quota);
          setMessages((prev) => [
            ...prev,
            { id: String(Date.now()), role: 'assistant', text: msg.reply || '' },
          ]);
          if (msg.proposed_fix) {
            setPendingFix(msg.proposed_fix);
          } else if (msg.fix_policy_error) {
            setMessages((prev) => [
              ...prev,
              { id: String(Date.now() + 1), role: 'system', text: `Fix blocked by policy: ${msg.fix_policy_error}` },
            ]);
          }
        } else if (msg.type === 'error') {
          setSending(false);
          if (msg.quota) setQuota(msg.quota);
          if (msg.code === 'SESSION_TIME_LIMIT') {
            setConnected(false);
            setConsentGiven(false);
          }
          if (msg.code === 'QUOTA_EXCEEDED' || msg.code === 'SELF_SIGNUP_AI_DISABLED' || msg.code === 'AI_NOT_INCLUDED_IN_PLAN') {
            setShowOwnKeyBox(true);
          }
          setMessages((prev) => [
            ...prev,
            { id: String(Date.now()), role: 'system', text: `${msg.code || 'Error'}: ${msg.error || 'Request failed.'}` },
          ]);
        }
      },
      onError: (err) => {
        setSending(false);
        setConnected(false);
        setMessages((prev) => [...prev, { id: String(Date.now()), role: 'system', text: err }]);
      },
      onClose: () => {
        setConnected(false);
      },
    });
    wsRef.current = ws;
  };

  const handleSendHelp = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    setSending(true);
    setMessages((prev) => [...prev, { id: String(Date.now()), role: 'user', text: trimmed }]);
    setInput('');

    let diagnostics: any = undefined;
    if (includeDiag) {
      diagnostics = await (window.electronAPI as any)?.aiGetReadOnlyDiagnostics?.().catch(() => undefined);
    }
    wsRef.current.send(JSON.stringify({
      type: includeDiag ? 'diagnostics' : 'chat',
      message: trimmed,
      diagnostics,
    }));
  };

  const handleApplyFix = async (confirmedAsk: boolean) => {
    if (!pendingFix) return;
    const action = pendingFix;
    let confirmInterruptLive = false;
    if (isRecording || isStreaming) {
      confirmInterruptLive = window.confirm(
        `Recording or streaming is active. Applying "${action.description}" may interrupt it. Continue?`
      );
      if (!confirmInterruptLive) {
        wsRef.current?.send(JSON.stringify({
          type: 'fix_audit',
          event: 'fix_rejected',
          action_id: action.action_id,
          action_type: action.type,
          summary: 'User declined interrupting active recording/stream.',
        }));
        setPendingFix(null);
        return;
      }
    }

    if (confirmedAsk) {
      wsRef.current?.send(JSON.stringify({
        type: 'fix_audit',
        event: 'fix_confirmed',
        action_id: action.action_id,
        action_type: action.type,
        params: action.params,
        summary: `User confirmed ${action.type}`,
      }));
    }

    const result = await executeAllowedFixAction(action, {
      aiTier: quota?.ai_tier,
      isRecording,
      isStreaming,
      confirmInterruptLive,
      userConfirmedAsk: action.risk === 'safe' || confirmedAsk,
    });

    setPendingFix(null);
    setLastFixResult({ action, result });
    wsRef.current?.send(JSON.stringify({
      type: 'fix_audit',
      event: result.ok ? 'fix_applied' : 'fix_rejected',
      action_id: action.action_id,
      action_type: action.type,
      params: action.params,
      summary: result.summary,
    }));
    setMessages((prev) => [
      ...prev,
      {
        id: String(Date.now()),
        role: 'system',
        text: `${result.ok ? 'Applied' : 'Failed'}: ${result.summary} (${result.undoNote})`,
      },
    ]);
  };

  const handleRejectFix = () => {
    if (!pendingFix) return;
    wsRef.current?.send(JSON.stringify({
      type: 'fix_audit',
      event: 'fix_rejected',
      action_id: pendingFix.action_id,
      action_type: pendingFix.type,
      summary: 'User declined proposed fix.',
    }));
    setPendingFix(null);
  };

  const handleUndoLastFix = async () => {
    if (!lastFixResult?.result.undoable || !lastFixResult.result.undoFn) return;
    const ok = await lastFixResult.result.undoFn();
    if (ok) {
      wsRef.current?.send(JSON.stringify({
        type: 'fix_audit',
        event: 'fix_undone',
        action_id: lastFixResult.action.action_id,
        action_type: lastFixResult.action.type,
        summary: `Undid ${lastFixResult.action.type}`,
      }));
      setMessages((prev) => [
        ...prev,
        { id: String(Date.now()), role: 'system', text: `Undid: ${lastFixResult.action.description}` },
      ]);
      setLastFixResult(null);
    }
  };

  const handleCreateTicketWithLog = async () => {
    const diag = await (window.electronAPI as any)?.aiGetReadOnlyDiagnostics?.().catch(() => ({}));
    const transcript = messages.slice(-10).map((m) => `[${m.role}] ${m.text}`).join('\n');
    const body = `Issue not resolved by AI Help.\n\nSession Transcript:\n${transcript}\n\nRedacted Diagnostics:\n${JSON.stringify(diag || {}, null, 2)}`;
    const token = getDesktopAuthToken();
    if (!token) {
      setTicketStatus('Please sign in to submit a support ticket.');
      return;
    }
    try {
      const res = await fetch(`${getDesktopServerBaseUrl()}/api/business/tickets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          subject: 'AI Help Escalation (Desktop)',
          category: 'Technical',
          body,
          talk_to_person: true,
        }),
      });
      if (res.ok) {
        setTicketStatus('Support ticket created with redacted diagnostics log.');
      } else {
        const j = await res.json().catch(() => ({}));
        setTicketStatus(j.error || 'Could not submit ticket automatically; please copy the log into Help Center.');
      }
    } catch {
      setTicketStatus('Server unreachable while submitting support ticket.');
    }
  };

  const handleSaveOwnKey = async () => {
    if (!ownKeyInput.trim()) return;
    const ok = await saveApiKey(ownKeyInput.trim());
    if (ok) {
      setOwnKeyInput('');
      setOwnKeyStatus('Saved encrypted in local safeStorage (never sent to our server).');
    } else {
      setOwnKeyStatus('Failed to save key locally.');
    }
  };

  return (
    <div className="flex flex-col flex-1 min-h-0 p-3 gap-3 text-xs text-slate-800 dark:text-slate-200 overflow-y-auto">
      {/* Usage & Reset Summary */}
      <div className="rounded-xl border border-slate-200 dark:border-[#323642] bg-slate-50 dark:bg-[#1B1E24] p-2.5 space-y-1">
        <div className="flex items-center justify-between">
          <span className="font-semibold flex items-center gap-1.5">
            <Activity className="w-3.5 h-3.5 text-blue-500" />
            AI Quota ({quota?.plan || 'Checking...'} · {quota?.ai_tier || '-'})
          </span>
          <div className="flex items-center gap-1">
            {connected && (
              <button
                type="button"
                onClick={handleStopSession}
                className="px-2 py-0.5 rounded bg-red-600 text-white text-[10.5px] font-semibold flex items-center gap-1 cursor-pointer"
                title="Stop AI Help Session"
              >
                <Square className="w-2.5 h-2.5 fill-current" /> Stop
              </button>
            )}
            <button type="button" onClick={loadUsage} className="p-1 rounded hover:bg-slate-200 dark:hover:bg-[#2A2E38]" title="Refresh quota">
              <RefreshCw className="w-3 h-3" />
            </button>
          </div>
        </div>
        {quotaError && <div className="text-red-500">{quotaError}</div>}
        {quota?.remaining && (
          <div className="grid grid-cols-3 gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 pt-1">
            <div>Daily: <b>{quota.remaining.daily_requests}</b> reqs / <b>{quota.remaining.daily_tokens}</b> tok</div>
            <div>Weekly: <b>{quota.remaining.weekly_requests}</b> reqs</div>
            <div>Monthly: <b>{quota.remaining.monthly_requests}</b> reqs</div>
          </div>
        )}
        {quota?.reset_times?.daily && (
          <div className="text-[10px] text-slate-500">
            Daily resets: {new Date(quota.reset_times.daily).toLocaleString()}
          </div>
        )}
      </div>

      {/* Consent Screen */}
      {!consentGiven ? (
        <div className="rounded-xl border border-blue-200 dark:border-blue-900/50 bg-blue-50/70 dark:bg-blue-950/30 p-3 space-y-2.5">
          <div className="flex items-center gap-2 font-semibold text-blue-900 dark:text-blue-200">
            <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0" />
            <span>Diagnostics Disclosure & Consent</span>
          </div>
          <p className="text-[11.5px] leading-relaxed text-slate-700 dark:text-slate-300">
            {quota?.diagnostics_disclosure || 'Diagnostics (app state and logs, redacted for secrets) are sent to our AI provider for troubleshooting.'}
            {' '}Safe fixes (restarting camera/audio/vcam, switching input, reloading virtual background, clearing HTTP cache) are covered by this consent; settings changes, reset, and app restart ask every time. 15-minute session limit.
          </p>
          <button
            type="button"
            onClick={handleConsentAndConnect}
            className="w-full py-2 px-3 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold cursor-pointer"
          >
            I Consent & Start Help Chat
          </button>
        </div>
      ) : (
        <>
          <div className="flex-1 min-h-[150px] overflow-y-auto space-y-2 rounded-xl border border-slate-200 dark:border-[#323642] p-2.5 bg-white dark:bg-[#14171C]">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`p-2 rounded-lg whitespace-pre-wrap ${
                  m.role === 'user'
                    ? 'bg-blue-600 text-white ml-6'
                    : m.role === 'system'
                      ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-900/40'
                      : 'bg-slate-100 dark:bg-[#22252C] mr-4'
                }`}
              >
                {m.text}
              </div>
            ))}
          </div>

          {/* Proposed Fix Card */}
          {pendingFix && (
            <div className="rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 p-2.5 space-y-2">
              <div className="font-semibold flex items-center gap-1.5 text-emerald-900 dark:text-emerald-200">
                <Wrench className="w-3.5 h-3.5" />
                Proposed Fix: {pendingFix.description}
              </div>
              <div className="text-[11px] text-slate-700 dark:text-slate-300">
                Type: <code>{pendingFix.type}</code> · {pendingFix.risk === 'safe' ? 'Safe (covered by session consent)' : 'Ask every time'} · {pendingFix.undoNote}
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleApplyFix(pendingFix.risk === 'ask')}
                  className="flex-1 py-1.5 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold cursor-pointer"
                >
                  {pendingFix.risk === 'ask' ? 'Confirm & Apply' : 'Apply Safe Fix'}
                </button>
                <button
                  type="button"
                  onClick={handleRejectFix}
                  className="py-1.5 px-2.5 rounded-lg border border-slate-300 dark:border-[#323642] cursor-pointer"
                >
                  Decline
                </button>
              </div>
            </div>
          )}

          {/* Undo + Escalate */}
          <div className="flex flex-wrap gap-2 items-center">
            {lastFixResult?.result.undoable && (
              <button
                type="button"
                onClick={handleUndoLastFix}
                className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#323642] flex items-center gap-1 font-medium cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" /> Undo Last Fix
              </button>
            )}
            <button
              type="button"
              onClick={handleCreateTicketWithLog}
              className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-[#323642] flex items-center gap-1 font-medium cursor-pointer"
            >
              <LifeBuoy className="w-3 h-3" /> Not Fixed? Create Ticket with Log
            </button>
          </div>
          {ticketStatus && <div className="text-[11px] text-blue-600 dark:text-blue-400">{ticketStatus}</div>}

          <form onSubmit={handleSendHelp} className="space-y-2">
            <label className="flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-400 cursor-pointer">
              <input type="checkbox" checked={includeDiag} onChange={(e) => setIncludeDiag(e.target.checked)} />
              Include diagnostics (secrets redacted)
            </label>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={connected ? 'Describe your issue...' : 'Disconnected'}
                disabled={!connected || sending}
                className="flex-1 px-2.5 py-2 rounded-lg border border-slate-300 dark:border-[#323642] bg-white dark:bg-[#14171C]"
              />
              <button
                type="submit"
                disabled={!connected || sending || !input.trim()}
                className="px-3 py-2 rounded-lg bg-blue-600 text-white disabled:opacity-50 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        </>
      )}

      {/* Own-key local safeStorage fallback */}
      {(showOwnKeyBox || quota?.allow_own_key || hasApiKey) && (
        <div className="rounded-xl border border-slate-200 dark:border-[#323642] p-2.5 space-y-2 bg-slate-50 dark:bg-[#1B1E24]">
          <div className="flex items-center justify-between">
            <span className="font-semibold flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5" />
              Own Gemini Key Fallback (Local safeStorage)
            </span>
            {hasApiKey && apiKeySource === 'saved' && (
              <span className="text-[10px] text-emerald-600 font-semibold">Saved Locally</span>
            )}
          </div>
          <div className="flex gap-1.5">
            <input
              type="password"
              value={ownKeyInput}
              onChange={(e) => setOwnKeyInput(e.target.value)}
              placeholder="Paste your Gemini API key (stays on your PC)..."
              className="flex-1 px-2 py-1.5 rounded-lg border border-slate-300 dark:border-[#323642] bg-white dark:bg-[#14171C]"
            />
            <button
              type="button"
              onClick={handleSaveOwnKey}
              className="px-2.5 py-1.5 rounded-lg bg-slate-800 dark:bg-slate-700 text-white font-medium cursor-pointer"
            >
              Save Key
            </button>
          </div>
          {ownKeyStatus && <div className="text-[10.5px] text-emerald-600">{ownKeyStatus}</div>}
        </div>
      )}
    </div>
  );
};
