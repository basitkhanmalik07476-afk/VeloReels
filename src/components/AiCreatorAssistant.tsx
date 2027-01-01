import { useState } from 'react';
import { Sparkles, Hash, Lightbulb, Copy, Check, Wand2, AlertCircle } from 'lucide-react';
import { callAiCaption, callAiHashtags, callAiIdeas } from '../lib/expansionDb.ts';
import { useToast } from '../contexts/ToastContext.tsx';

interface AiCreatorAssistantProps {
  mediaType?: 'reel' | 'photo' | 'post' | 'story';
  currentCaption?: string;
  onApplyCaption?: (caption: string) => void;
  onApplyHashtags?: (hashtags: string[]) => void;
}

export function AiCreatorAssistant({
  mediaType = 'reel',
  currentCaption = '',
  onApplyCaption,
  onApplyHashtags,
}: AiCreatorAssistantProps) {
  const { showToast } = useToast();
  const [tab, setTab] = useState<'caption' | 'hashtags' | 'ideas'>('caption');
  const [topic, setTopic] = useState('');
  const [details, setDetails] = useState(currentCaption);
  const [length, setLength] = useState<'short' | 'medium' | 'long'>('medium');
  const [tone, setTone] = useState<'engaging' | 'professional' | 'funny' | 'inspiring' | 'casual' | 'urdu_english'>('engaging');
  const [language, setLanguage] = useState('English');
  const [category, setCategory] = useState('lifestyle');
  const [ideaMode, setIdeaMode] = useState<'daily_ideas' | 'reel_ideas' | 'topics' | 'improve_caption' | 'titles' | 'script_outline'>('reel_ideas');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [captions, setCaptions] = useState<string[]>([]);
  const [hashtags, setHashtags] = useState<string[]>([]);
  const [selectedTags, setSelectedTags] = useState<Set<string>>(new Set());
  const [tagDisclaimer, setTagDisclaimer] = useState('');
  const [ideas, setIdeas] = useState<Array<{ title: string; detail: string }>>([]);
  const [audienceTip, setAudienceTip] = useState('');
  const [copiedIdx, setCopiedIdx] = useState<string | null>(null);

  const handleCopy = async (text: string, key: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedIdx(key);
      setTimeout(() => setCopiedIdx(null), 1600);
    } catch {
      showToast('Copy failed', 'error', 'Could not access clipboard.');
    }
  };

  const runCaption = async () => {
    if (!topic.trim()) {
      setError('Enter a short topic first.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await callAiCaption({
        topic: topic.trim(),
        description: details.trim(),
        length,
        tone,
        language,
        mediaType,
      });
      setCaptions(res.captions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI generation failed.');
    } finally {
      setLoading(false);
    }
  };

  const runHashtags = async () => {
    const source = (details || topic || currentCaption).trim();
    if (!source) {
      setError('Describe your post or enter a topic.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await callAiHashtags({
        description: source,
        category,
        language,
        count: 12,
      });
      setHashtags(res.hashtags);
      setSelectedTags(new Set(res.hashtags));
      setTagDisclaimer(res.disclaimer || '');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI hashtag generation failed.');
    } finally {
      setLoading(false);
    }
  };

  const runIdeas = async () => {
    const input = (ideaMode === 'improve_caption' ? currentCaption || details || topic : topic || details).trim();
    if (!input) {
      setError(ideaMode === 'improve_caption' ? 'Enter a draft caption to improve.' : 'Enter your niche or topic.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await callAiIdeas({
        mode: ideaMode,
        topic: input,
        tone,
        language,
      });
      setIdeas(res.items);
      setAudienceTip(res.audienceTip);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'AI ideas generation failed.');
    } finally {
      setLoading(false);
    }
  };

  const toggleTag = (tag: string) => {
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) next.delete(tag);
      else next.add(tag);
      return next;
    });
  };

  return (
    <div className="rounded-2xl border border-[#244438] bg-[#12221B]/90 p-4 shadow-xs">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#064E3B] text-[#D4AF37]">
            <Sparkles className="h-4 w-4" />
          </span>
          <div>
            <h3 className="text-sm font-semibold text-[#064E3B]">AI Creator Assistant</h3>
            <p className="text-[11px] text-[#94A3B8]">Powered by server-side Gemini</p>
          </div>
        </div>
        <div className="flex gap-1 rounded-xl bg-[#0B1411] p-1">
          {[
            { id: 'caption' as const, label: 'Captions', Icon: Wand2 },
            { id: 'hashtags' as const, label: 'Hashtags', Icon: Hash },
            { id: 'ideas' as const, label: 'Ideas', Icon: Lightbulb },
          ].map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                setTab(id);
                setError(null);
              }}
              className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                tab === id ? 'bg-[#064E3B] text-white' : 'text-[#94A3B8] hover:text-[#064E3B]'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
        <input
          type="text"
          value={topic}
          onChange={(e) => setTopic(e.target.value)}
          placeholder={tab === 'ideas' ? 'Your niche or draft (e.g. street food, tech)' : 'Topic (e.g. sunrise hike in Hunza)'}
          className="vr-input px-3 py-2 text-xs sm:col-span-2"
        />
        <textarea
          rows={2}
          value={details}
          onChange={(e) => setDetails(e.target.value)}
          placeholder="Optional details or draft caption..."
          className="vr-input resize-none px-3 py-2 text-xs sm:col-span-2"
        />
        <select
          value={language}
          onChange={(e) => setLanguage(e.target.value)}
          className="vr-input px-3 py-2 text-xs"
        >
          <option value="English">English</option>
          <option value="Urdu">Urdu</option>
          <option value="Roman Urdu">Roman Urdu</option>
          <option value="Hindi">Hindi</option>
          <option value="Arabic">Arabic</option>
          <option value="Spanish">Spanish</option>
        </select>

        {tab === 'caption' && (
          <>
            <select value={tone} onChange={(e) => setTone(e.target.value as typeof tone)} className="vr-input px-3 py-2 text-xs">
              <option value="engaging">Engaging</option>
              <option value="professional">Professional</option>
              <option value="funny">Funny</option>
              <option value="inspiring">Inspiring</option>
              <option value="casual">Casual</option>
              <option value="urdu_english">Urdu + English Mix</option>
            </select>
            <div className="flex gap-1 sm:col-span-2">
              {(['short', 'medium', 'long'] as const).map((len) => (
                <button
                  key={len}
                  type="button"
                  onClick={() => setLength(len)}
                  className={`flex-1 rounded-lg border py-1.5 text-[11px] font-semibold capitalize transition-colors ${
                    length === len ? 'border-[#064E3B] bg-[#064E3B]/10 text-[#064E3B]' : 'border-[#244438] text-[#94A3B8]'
                  }`}
                >
                  {len}
                </button>
              ))}
            </div>
          </>
        )}

        {tab === 'hashtags' && (
          <input
            type="text"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Category (travel, food, fitness...)"
            className="vr-input px-3 py-2 text-xs"
          />
        )}

        {tab === 'ideas' && (
          <select value={ideaMode} onChange={(e) => setIdeaMode(e.target.value as typeof ideaMode)} className="vr-input px-3 py-2 text-xs">
            <option value="reel_ideas">Reel Concepts</option>
            <option value="daily_ideas">Daily Post Ideas</option>
            <option value="topics">Topic Angles</option>
            <option value="improve_caption">Improve My Caption</option>
            <option value="titles">Short Titles / Hooks</option>
            <option value="script_outline">Short Script Outline</option>
          </select>
        )}
      </div>

      <button
        type="button"
        disabled={loading}
        onClick={tab === 'caption' ? runCaption : tab === 'hashtags' ? runHashtags : runIdeas}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-[#064E3B] py-2.5 text-xs font-semibold text-white transition-colors hover:bg-[#0B5D46] disabled:opacity-60"
      >
        <Sparkles className="h-3.5 w-3.5 text-[#D4AF37]" />
        {loading ? 'Generating with AI...' : tab === 'caption' ? 'Generate Captions' : tab === 'hashtags' ? 'Generate Relevant Hashtags' : 'Generate Ideas'}
      </button>

      {error && (
        <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/12 p-3 text-xs text-amber-900">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
          <span>{error}</span>
        </div>
      )}

      {tab === 'caption' && captions.length > 0 && (
        <div className="mt-3 space-y-2">
          {captions.map((cap, idx) => (
            <div key={idx} className="rounded-xl border border-[#244438] bg-[#0B1411] p-3 text-xs text-[#F0FDF4]">
              <p className="leading-relaxed">{cap}</p>
              <div className="mt-2 flex items-center gap-2">
                {onApplyCaption && (
                  <button
                    type="button"
                    onClick={() => {
                      onApplyCaption(cap);
                      showToast('Caption applied', 'success');
                    }}
                    className="rounded-lg bg-[#064E3B] px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-[#0B5D46]"
                  >
                    Use Caption
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleCopy(cap, `c${idx}`)}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#244438] bg-[#12221B]/90 px-2.5 py-1 text-[11px] font-medium text-[#F0FDF4]"
                >
                  {copiedIdx === `c${idx}` ? <Check className="h-3 w-3 text-[#10B981]" /> : <Copy className="h-3 w-3" />}
                  {copiedIdx === `c${idx}` ? 'Copied' : 'Copy'}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'hashtags' && hashtags.length > 0 && (
        <div className="mt-3 space-y-2.5">
          <div className="flex flex-wrap gap-1.5">
            {hashtags.map((tag) => {
              const active = selectedTags.has(tag);
              return (
                <button
                  key={tag}
                  type="button"
                  onClick={() => toggleTag(tag)}
                  className={`rounded-lg border px-2 py-1 text-[11px] font-medium transition-colors ${
                    active ? 'border-[#064E3B] bg-[#064E3B] text-white' : 'border-[#244438] bg-[#0B1411] text-[#94A3B8]'
                  }`}
                >
                  {tag}
                </button>
              );
            })}
          </div>
          {tagDisclaimer && <p className="text-[10px] text-[#94A3B8]">{tagDisclaimer}</p>}
          <div className="flex gap-2">
            {onApplyHashtags && (
              <button
                type="button"
                onClick={() => {
                  const list = Array.from(selectedTags).map((t) => t.replace(/^#/, ''));
                  onApplyHashtags(list);
                  showToast('Hashtags added', 'success', `${list.length} tags selected.`);
                }}
                className="rounded-lg bg-[#064E3B] px-3 py-1.5 text-[11px] font-semibold text-white"
              >
                Add Selected ({selectedTags.size})
              </button>
            )}
            <button
              type="button"
              onClick={() => handleCopy(Array.from(selectedTags).join(' '), 'tags')}
              className="rounded-lg border border-[#244438] bg-[#12221B]/90 px-3 py-1.5 text-[11px] font-medium text-[#F0FDF4]"
            >
              {copiedIdx === 'tags' ? 'Copied!' : 'Copy Selected'}
            </button>
          </div>
        </div>
      )}

      {tab === 'ideas' && ideas.length > 0 && (
        <div className="mt-3 space-y-2">
          {ideas.map((item, idx) => (
            <div key={idx} className="rounded-xl border border-[#244438] bg-[#0B1411] p-3">
              <div className="flex items-start justify-between gap-2">
                <p className="text-xs font-semibold text-[#064E3B]">{item.title}</p>
                {onApplyCaption && (
                  <button
                    type="button"
                    onClick={() => onApplyCaption(item.detail)}
                    className="shrink-0 text-[10px] font-semibold text-[#60A5FA] hover:underline"
                  >
                    Use
                  </button>
                )}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-[#4E5C55]">{item.detail}</p>
            </div>
          ))}
          {audienceTip && (
            <p className="rounded-xl bg-[#172B23] px-3 py-2 text-[11px] text-[#064E3B]">
              <strong>Audience tip:</strong> {audienceTip}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
