import { useEffect, useState } from 'react';
import { AlertTriangle, Heart, Plus, Radio, Send, X } from 'lucide-react';
import {
  createLiveSession,
  endLiveSession,
  fetchIntegrationStatus,
  listLiveComments,
  listLiveSessions,
  postLiveComment,
  reactLiveSession,
} from '../lib/expansionDb.ts';
import type { LiveComment, LiveSession } from '../lib/expansionTypes.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';

export function LiveStreamView() {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [sessions, setSessions] = useState<LiveSession[]>([]);
  const [active, setActive] = useState<LiveSession | null>(null);
  const [comments, setComments] = useState<LiveComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [liveConfigured, setLiveConfigured] = useState(false);
  const [liveNote, setLiveNote] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Q&A');

  useEffect(() => {
    listLiveSessions().then(setSessions).catch(() => {});
    fetchIntegrationStatus()
      .then((res) => {
        setLiveConfigured(res.integrations.liveStreamConfigured);
        setLiveNote(res.notes.live || '');
      })
      .catch(() => {});
  }, []);

  const openSession = async (s: LiveSession) => {
    setActive(s);
    setComments(await listLiveComments(s.id).catch(() => []));
  };

  const handleCreate = async () => {
    if (!profile) {
      showToast('Sign in to host a live room', 'info');
      return;
    }
    if (!title.trim()) return;
    try {
      const session = await createLiveSession(profile, { title, category, liveConfigured });
      setSessions((prev) => [session, ...prev]);
      setCreateOpen(false);
      setTitle('');
      showToast(
        liveConfigured ? 'Live session created' : 'Live room created (Provider Setup Required)',
        liveConfigured ? 'success' : 'info',
        liveConfigured ? 'Ready to broadcast.' : 'Real video broadcast requires LIVEKIT_* or CLOUDFLARE_STREAM_* credentials.'
      );
      await openSession(session);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not create live session.';
      showToast(msg, 'error');
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#064E3B]/20 bg-[#064E3B] p-6 text-white shadow-sm">
        <div>
          <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#D4AF37]">
            <Radio className="h-4 w-4 text-rose-400" />
            VeloReels Live Hub
          </div>
          <h1 className="mt-1 font-display text-2xl font-bold text-white">Real-Time Live Sessions</h1>
          <p className="mt-1 text-xs text-[#E2F3EC]">Schedule sessions, interact with live chat, and send real-time reactions.</p>
        </div>
        <button
          type="button"
          onClick={() => setCreateOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#D4AF37] px-4 py-2.5 text-xs font-bold text-[#0F172A] shadow-sm transition-opacity hover:opacity-95"
        >
          <Plus className="h-4 w-4" /> Start / Schedule Live
        </button>
      </div>

      {!liveConfigured && (
        <div className="mb-5 flex items-start gap-3 rounded-2xl border border-[#D97706]/30 bg-[#FFFBEB] p-4 text-xs text-[#92400E]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#D97706]" />
          <div>
            <p className="font-semibold text-[#92400E]">Live Video Provider Not Configured</p>
            <p className="mt-0.5 leading-relaxed text-[#78350F]">
              {liveNote || 'VeloReels never simulates live video with uploaded clips. Configure LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET or CLOUDFLARE_STREAM_* on the server to enable live video broadcasts. Live room chat, schedules, and reactions are active now.'}
            </p>
          </div>
        </div>
      )}

      {active && (
        <div className="mb-6 overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white text-[#0F172A] shadow-sm">
          <div className="flex items-center justify-between border-b border-white/10 bg-[#064E3B] px-5 py-3 text-white">
            <div>
              <p className="text-sm font-semibold text-white">{active.title}</p>
              <p className="text-[11px] text-[#E2F3EC]">Hosted by @{active.hostUsername} · {active.status.replace('_', ' ')}</p>
            </div>
            <div className="flex items-center gap-2">
              {profile?.uid === active.hostUid && active.status !== 'ended' && (
                <button
                  type="button"
                  onClick={async () => {
                    await endLiveSession(active.id);
                    setActive({ ...active, status: 'ended' });
                    setSessions((prev) => prev.map((x) => (x.id === active.id ? { ...x, status: 'ended' } : x)));
                  }}
                  className="rounded-full bg-rose-600 px-3 py-1 text-[11px] font-semibold"
                >
                  End Session
                </button>
              )}
              <button type="button" onClick={() => setActive(null)} className="rounded-full bg-white/10 p-1.5">
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid gap-4 p-5 lg:grid-cols-3">
            <div className="flex min-h-[220px] flex-col items-center justify-center rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-6 text-center lg:col-span-2">
              <Radio className={`h-10 w-10 ${active.status === 'live' ? 'text-rose-500 animate-pulse' : 'text-[#64748B]'}`} />
              <p className="mt-3 text-sm font-semibold text-[#0F172A]">
                {active.providerMode === 'unconfigured'
                  ? 'External Broadcast Stream Awaits Provider Setup'
                  : active.status === 'ended'
                  ? 'This live session has ended'
                  : 'Live stream room active'}
              </p>
              <p className="mt-1 max-w-md text-xs text-[#64748B]">
                {active.providerMode === 'unconfigured'
                  ? 'Real audio/video ingest is gated behind LiveKit or Cloudflare Stream credentials so users never see fake prerecorded streams.'
                  : 'Connected via configured streaming provider.'}
              </p>
              <button
                type="button"
                onClick={async () => {
                  await reactLiveSession(active.id);
                  setActive({ ...active, reactionsCount: (active.reactionsCount || 0) + 1 });
                }}
                className="mt-4 inline-flex items-center gap-1.5 rounded-full border border-[#10B981]/30 bg-[#ECFDF5] px-4 py-2 text-xs font-semibold text-[#064E3B] hover:bg-[#D1FAE5]"
              >
                <Heart className="h-4 w-4 fill-[#10B981] text-[#10B981]" /> React ({active.reactionsCount || 0})
              </button>
            </div>

            <div className="flex flex-col rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              <p className="mb-2 text-xs font-semibold text-[#92400E]">Live Room Chat</p>
              <div className="mb-2 max-h-56 flex-1 space-y-1.5 overflow-y-auto text-xs text-[#334155]">
                {comments.length === 0 ? (
                  <p className="text-[#64748B]">No messages yet.</p>
                ) : (
                  comments.map((c) => (
                    <p key={c.id} className="leading-snug">
                      <span className="font-semibold text-[#064E3B]">@{c.authorUsername}:</span> {c.body}
                    </p>
                  ))
                )}
              </div>
              {profile && active.status !== 'ended' && (
                <div className="flex gap-1.5">
                  <input
                    value={commentText}
                    onChange={(e) => setCommentText(e.target.value)}
                    placeholder="Say hello..."
                    className="flex-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 py-1.5 text-xs text-[#0F172A] placeholder:text-[#94A3B8] focus:border-[#10B981] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={async () => {
                      if (!commentText.trim()) return;
                      await postLiveComment(active.id, profile, commentText);
                      setComments((prev) => [...prev, { id: String(Date.now()), sessionId: active.id, authorUid: profile.uid, authorUsername: profile.username, body: commentText }]);
                      setCommentText('');
                    }}
                    className="rounded-lg bg-[#064E3B] p-2 text-white hover:bg-[#053E2F]"
                  >
                    <Send className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {sessions.length === 0 ? (
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-12 text-center text-sm text-[#64748B]">
          No live sessions scheduled yet.
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {sessions.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => openSession(s)}
              className="rounded-2xl border border-[#E2E8F0] bg-white p-4 text-left transition-all hover:border-[#10B981]"
            >
              <div className="flex items-center justify-between text-[10px] font-semibold uppercase">
                <span className={`rounded-full px-2 py-0.5 ${s.status === 'live' ? 'bg-rose-500/20 text-rose-200' : 'bg-[#F1F5F9] text-[#064E3B]'}`}>
                  {s.status.replace('_', ' ')}
                </span>
                <span className="text-[#64748B]">{s.category}</span>
              </div>
              <p className="mt-2.5 font-display text-sm font-bold text-[#064E3B]">{s.title}</p>
              <p className="mt-1 text-xs text-[#64748B]">@{s.hostUsername} · {s.reactionsCount || 0} reactions</p>
            </button>
          ))}
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#0F172A]/45 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true">
          <div className="w-full max-w-md rounded-t-2xl border border-[#E2E8F0] bg-white p-5 sm:rounded-2xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-display text-base font-bold text-[#064E3B]">Create Live Session</h2>
              <button type="button" onClick={() => setCreateOpen(false)}><X className="h-4 w-4" /></button>
            </div>
            <div className="space-y-3">
              <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Session title" className="vr-input w-full px-3 py-2 text-xs" />
              <input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category (Q&A, Music, Behind the Scenes...)" className="vr-input w-full px-3 py-2 text-xs" />
              <button type="button" onClick={handleCreate} className="w-full rounded-full bg-[#064E3B] py-2.5 text-xs font-semibold text-white">
                Launch Live Room
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
