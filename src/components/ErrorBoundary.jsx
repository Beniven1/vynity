import React from 'react';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, showAdvanced: false };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[ErrorBoundary] Caught render error:', error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  handleReload = () => {
    this.setState({ hasError: false, error: null });
    window.location.reload();
  };

  handleClearEverything = async () => {
    if (!window.confirm('Clear all local data, caches, and service workers, then reload?')) {
      return;
    }
    try {
      localStorage.clear();
      sessionStorage.clear();
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k)));
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations();
        await Promise.all(regs.map((r) => r.unregister()));
      }
    } catch (e) {
      console.error('[ErrorBoundary] Failed to clear everything:', e);
    }
    window.location.href = '/';
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      return (
        <div className="flex flex-col items-center justify-center p-8 w-full bg-[#0c0d10] text-neutral-300 text-center select-none rounded-xl my-auto">
          <p className="text-base font-semibold text-neutral-200 mb-1">
            There was an error
          </p>
          {this.state.error?.message && (
            <p className="text-xs text-neutral-500 font-mono mb-4 max-w-md truncate">
              {this.state.error.message}
            </p>
          )}
          <div className="flex items-center gap-3">
            <button
              onClick={this.handleReset}
              className="px-4 py-1.5 rounded-full bg-white hover:bg-neutral-200 text-black font-bold text-xs transition-transform hover:scale-105 cursor-pointer shadow-md"
            >
              Try Again
            </button>
            <button
              onClick={() => {
                this.setState({ hasError: false, error: null });
                window.location.href = '/';
              }}
              className="px-4 py-1.5 rounded-full bg-white/10 hover:bg-white/20 text-xs text-white transition-colors cursor-pointer border border-white/10"
            >
              Go Home
            </button>
          </div>
          <button
            onClick={() => this.setState((s) => ({ showAdvanced: !s.showAdvanced }))}
            className="mt-4 text-[11px] text-neutral-500 hover:text-neutral-300 transition-colors cursor-pointer"
          >
            {this.state.showAdvanced ? 'Hide Advanced' : 'Advanced'}
          </button>
          {this.state.showAdvanced && (
            <div className="mt-3 p-3 rounded-lg bg-white/5 border border-white/10 flex flex-col items-center gap-2 max-w-xs">
              <p className="text-[11px] text-neutral-400">
                Clears local storage, session storage, caches, and service workers.
              </p>
              <button
                onClick={this.handleClearEverything}
                className="px-3 py-1 rounded-full bg-red-500/20 hover:bg-red-500/30 text-red-300 text-xs font-medium transition-colors cursor-pointer border border-red-500/30"
              >
                Clear Everything &amp; Reload
              </button>
            </div>
          )}
        </div>
      );
    }

    return this.props.children;
  }
}
