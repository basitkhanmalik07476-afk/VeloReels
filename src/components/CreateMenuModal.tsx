import {
  FileText,
  Film,
  Image as ImageIcon,
  Video,
  PlusCircle,
  X,
} from 'lucide-react';
import type { CreateLaunchOption } from '../types.ts';

interface CreateMenuModalProps {
  open: boolean;
  onClose: () => void;
  onSelect: (option: CreateLaunchOption) => void;
}

const CREATE_OPTIONS: Array<{
  id: CreateLaunchOption;
  label: string;
  description: string;
  icon: typeof FileText;
}> = [
  {
    id: 'post',
    label: 'Create Post',
    description: 'Share a heading, story, photo, or video to Home.',
    icon: FileText,
  },
  {
    id: 'reel',
    label: 'Create Reel',
    description: 'Record or edit a 15–45s vertical video reel.',
    icon: Film,
  },
  {
    id: 'photo',
    label: 'Upload Photo',
    description: 'Publish an image post with filters and title.',
    icon: ImageIcon,
  },
  {
    id: 'video',
    label: 'Upload Video',
    description: 'Upload a video clip directly to the Home feed.',
    icon: Video,
  },
  {
    id: 'story',
    label: 'Create Story',
    description: 'Share a 24-hour photo or video moment.',
    icon: PlusCircle,
  },
];

export function CreateMenuModal({ open, onClose, onSelect }: CreateMenuModalProps) {
  if (!open) return null;

  const iconAccent = (id: CreateLaunchOption) => {
    switch (id) {
      case 'post':
        return 'bg-[#D4AF37]/14 text-[#F3D986] border-[#D4AF37]/40';
      case 'reel':
      case 'video':
        return 'bg-[#2563EB]/16 text-[#60A5FA] border-[#2563EB]/25';
      case 'photo':
      case 'story':
      default:
        return 'bg-[#172B23] text-[#34D399] border-[#10B981]/25';
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-[#0B1A16]/65 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Create content"
    >
      <div
        className="animate-sheet-up vr-shadow-modal w-full overflow-hidden rounded-t-2xl border border-[#244438] bg-[#12221B]/90 text-[#F0FDF4] sm:max-w-md sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#244438] px-5 py-4">
          <h2 className="text-sm font-semibold tracking-tight text-[#F8FAFC]">Create</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close create menu"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#244438] text-[#94A3B8] transition-colors hover:bg-[#162821] hover:text-[#F8FAFC]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="divide-y divide-[#244438]">
          {CREATE_OPTIONS.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  onClose();
                  onSelect(item.id);
                }}
                className="flex w-full items-center gap-3.5 px-5 py-3.5 text-left transition-colors hover:bg-[#0B1411]"
              >
                <span className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${iconAccent(item.id)}`}>
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold text-[#F8FAFC]">
                    {item.label}
                  </span>
                  <span className="block text-xs text-[#94A3B8]">
                    {item.description}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
