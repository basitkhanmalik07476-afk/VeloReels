import { useEffect, useState } from 'react';
import { Calendar, Clock, FileText, Trash2, X, CheckCircle2, Info } from 'lucide-react';
import {
  deleteDraft,
  listDrafts,
  listScheduledPosts,
  updateScheduledPost,
  fetchIntegrationStatus,
} from '../lib/expansionDb.ts';
import type { DraftRecord, ScheduledPostRecord } from '../lib/expansionTypes.ts';
import { useAuth } from '../contexts/AuthContext.tsx';
import { useToast } from '../contexts/ToastContext.tsx';

interface DraftsSchedulerPanelProps {
  open: boolean;
  onClose: () => void;
  onResumeDraft?: (draft: DraftRecord) => void;
}

export function DraftsSchedulerPanel({ open, onClose, onResumeDraft }: DraftsSchedulerPanelProps) {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [tab, setTab] = useState<'drafts' | 'scheduled'>('drafts');
  const [drafts, setDrafts] = useState<DraftRecord[]>([]);
  const [scheduled, setScheduled] = useState<ScheduledPostRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [schedulerNote, setSchedulerNote] = useState('');

  const loadAll = async () => {
    if (!profile?.uid) return;
    setLoading(true);
    try {
      const [d, s, status] = await Promise.all([
        listDrafts(profile.uid),
        listScheduledPosts(profile.uid),
        fetchIntegrationStatus().catch(() => null),
      ]);
      setDrafts(d);
      setScheduled(s.sort((a, b) => a.scheduledForIso.localeCompare(b.scheduledForIso)));
      if (status?.notes?.scheduler) setSchedulerNote(status.notes.scheduler);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) void loadAll();
  }, [open, profile?.uid]);

  if (!open) return null;

  const handleDeleteDraft = async (id: string) => {
    await deleteDraft(id);
    setDrafts((prev) => prev.filter((d) => d.id !== id));
    showToast('Draft deleted', 'info');
  };

  const handleCancelSchedule = async (item: ScheduledPostRecord) => {
    await updateScheduledPost(item.id, { status: 'cancelled' });
    setScheduled((prev) => prev.map((s) => (s.id === item.id ? { ...s, status: 'cancelled' } : s)));
    showToast('Schedule cancelled', 'info');
  };

  const handleMarkPublished = async (item: ScheduledPostRecord) => {
    await updateScheduledPost(item.id, { status: 'published' });
    setScheduled((prev) => prev.map((s) => (s.id === item.id ? { ...s, status: 'published' } : s)));
    showToast('Marked as published', 'success');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-[#022C22]/60 p-0 backdrop-blur-sm sm:items-center sm:p-4" role="dialog" aria-modal="true" aria-label="Drafts and Content Scheduler">
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[#DCE5DF] bg-white shadow-2xl sm:rounded-2xl">
        <div className="flex items-center justify-between border-b border-[#DCE5DF] bg-[#064E3B] px-5 py-4 text-white">
          <div>
            <h2 className="font-display text-lg font-semibold">Drafts & Content Scheduler</h2>
            <p className="text-xs text-[#D8EAE0]">Private to your creator account</p>
          </div>
          <button type="button" onClick={onClose} className="flex h-9 w-9 items-center justify-center rounded-full bg-white/10 hover:bg-white/20">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-2 border-b border-[#DCE5DF] bg-[#F5F7F5] px-5 py-2.5">
          <button
            type="button"
            onClick={() => setTab('drafts')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
              tab === 'drafts' ? 'bg-[#064E3B] text-white' : 'text-[#68756E] hover:bg-white'
            }`}
          >
            <FileText className="h-3.5 w-3.5" /> Drafts ({drafts.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('scheduled')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold ${
              tab === 'scheduled' ? 'bg-[#064E3B] text-white' : 'text-[#68756E] hover:bg-white'
            }`}
          >
            <Calendar className="h-3.5 w-3.5" /> Scheduled ({scheduled.length})
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5">
          {tab === 'scheduled' && schedulerNote && (
            <div className="mb-4 flex items-start gap-2 rounded-xl border border-blue-200 bg-blue-50 p-3 text-xs text-blue-900">
              <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
              <span>{schedulerNote}</span>
            </div>
          )}

          {loading ? (
            <p className="py-10 text-center text-xs text-[#68756E]">Loading...</p>
          ) : tab === 'drafts' ? (
            drafts.length === 0 ? (
              <p className="py-10 text-center text-sm text-[#68756E]">No saved drafts yet. Save unfinished posts from Create Studio.</p>
            ) : (
              <div className="space-y-3">
                {drafts.map((d) => (
                  <div key={d.id} className="flex items-start justify-between gap-3 rounded-xl border border-[#DCE5DF] p-3.5">
                    <div className="min-w-0 flex-1">
                      <span className="inline-block rounded-md bg-[#EAF2ED] px-2 py-0.5 text-[10px] font-semibold uppercase text-[#064E3B]">
                        {d.mediaType}
                      </span>
                      <p className="mt-1.5 line-clamp-2 text-xs font-medium text-[#17251F]">
                        {d.caption || 'Untitled draft'}
                      </p>
                      {d.hashtags?.length > 0 && (
                        <p className="mt-1 text-[11px] text-[#1769E8]">{d.hashtags.map((h) => `#${h}`).join(' ')}</p>
                      )}
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {onResumeDraft && (
                        <button
                          type="button"
                          onClick={() => {
                            onResumeDraft(d);
                            onClose();
                          }}
                          className="rounded-lg bg-[#064E3B] px-3 py-1.5 text-[11px] font-semibold text-white"
                        >
                          Resume
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => handleDeleteDraft(d.id)}
                        className="rounded-lg border border-red-200 p-1.5 text-red-600 hover:bg-red-50"
                        aria-label="Delete draft"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )
          ) : scheduled.length === 0 ? (
            <p className="py-10 text-center text-sm text-[#68756E]">No scheduled posts yet.</p>
          ) : (
            <div className="space-y-3">
              {scheduled.map((item) => (
                <div key={item.id} className="rounded-xl border border-[#DCE5DF] p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-[#064E3B]">
                      <Clock className="h-3.5 w-3.5 text-[#D4AF37]" />
                      {new Date(item.scheduledForIso).toLocaleString()}
                    </span>
                    <span className={`rounded-md px-2 py-0.5 text-[10px] font-semibold uppercase ${
                      item.status === 'published' ? 'bg-emerald-100 text-emerald-800' :
                      item.status === 'cancelled' ? 'bg-slate-100 text-slate-600' :
                      'bg-amber-100 text-amber-800'
                    }`}>
                      {item.status}
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs text-[#17251F]">{item.caption || 'Scheduled post'}</p>
                  {item.status === 'scheduled' && (
                    <div className="mt-2.5 flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleMarkPublished(item)}
                        className="inline-flex items-center gap-1 rounded-lg bg-[#064E3B] px-2.5 py-1 text-[11px] font-semibold text-white"
                      >
                        <CheckCircle2 className="h-3 w-3" /> Publish Note
                      </button>
                      <button
                        type="button"
                        onClick={() => handleCancelSchedule(item)}
                        className="rounded-lg border border-[#DCE5DF] px-2.5 py-1 text-[11px] font-medium text-[#68756E]"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
