import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  public state: State = {
    hasError: false,
    message: '',
  };

  public static getDerivedStateFromError(error: Error): State {
    let displayMsg = 'An unexpected error occurred while rendering this view.';
    try {
      const parsed = JSON.parse(error.message) as { error?: string };
      if (parsed?.error) displayMsg = parsed.error;
    } catch {
      if (error.message) displayMsg = error.message;
    }
    return { hasError: true, message: displayMsg };
  }

  public componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uncaught UI error:', error, info);
  }

  private handleReload = () => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  public render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#0B1411] p-6 text-[#F0FDF4]">
          <div className="animate-modal-pop vr-shadow-modal w-full max-w-md rounded-2xl border border-[#244438] bg-[#12221B]/90 p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-[#C94A4A]/20 bg-[#EF4444]/14 text-[#FCA5A5]">
              <AlertTriangle className="h-6 w-6" strokeWidth={1.9} />
            </div>
            <h1 className="mt-4 font-display text-xl font-bold text-[#F8FAFC]">Something went wrong</h1>
            <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">{this.state.message}</p>
            <button
              type="button"
              onClick={this.handleReload}
              className="vr-btn-primary vr-focus mt-6 inline-flex min-h-[42px] items-center justify-center gap-2 px-5 text-sm font-semibold"
            >
              <RotateCcw className="h-4 w-4" strokeWidth={1.9} />
              Reload App
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
