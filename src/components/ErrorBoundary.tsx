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
        <div className="flex min-h-screen items-center justify-center bg-[#F5F7F5] p-6 text-[#17251F]">
          <div className="vr-shadow w-full max-w-md rounded-2xl border border-[#DCE5DF] bg-white p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#C94A4A]/10 text-[#C94A4A]">
              <AlertTriangle className="h-6 w-6" />
            </div>
            <h1 className="mt-4 font-display text-xl font-semibold text-[#123C32]">Something went wrong</h1>
            <p className="mt-2 text-sm text-[#68756E]">{this.state.message}</p>
            <button
              type="button"
              onClick={this.handleReload}
              className="mt-6 inline-flex items-center justify-center gap-2 rounded-xl bg-[#123C32] px-5 py-2.5 text-sm font-medium text-white transition-colors hover:bg-[#164B3D]"
            >
              <RotateCcw className="h-4 w-4" />
              Reload App
            </button>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
