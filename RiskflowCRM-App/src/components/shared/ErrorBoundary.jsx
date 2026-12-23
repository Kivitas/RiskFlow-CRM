import { Component } from 'react';
import { AlertTriangle } from 'lucide-react';

export default class ErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.handleReset = this.handleReset.bind(this);
    this.handleReload = this.handleReload.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('ErrorBoundary caught an error:', error, info?.componentStack);
  }

  handleReset() {
    this.setState({ error: null });
  }

  handleReload() {
    window.location.reload();
  }

  render() {
    const { error } = this.state;

    if (!error) {
      return this.props.children;
    }

    const message = error?.message || String(error);

    return (
      <div
        role="alert"
        className="mx-auto mt-10 w-full max-w-lg rounded-2xl border border-border bg-card p-6 text-card-foreground shadow-sm"
      >
        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl border border-destructive/20 bg-destructive/10 text-destructive">
          <AlertTriangle className="h-5 w-5" aria-hidden="true" />
        </div>
        <h2 className="text-lg font-semibold text-foreground">Something went wrong</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          This section ran into an unexpected problem. You can try again or reload the page.
        </p>

        <details className="mt-4 rounded-xl border border-border bg-muted/50 p-3 text-sm text-muted-foreground">
          <summary className="cursor-pointer font-medium text-foreground">Error details</summary>
          <pre className="mt-2 whitespace-pre-wrap break-words font-mono text-xs text-muted-foreground">{message}</pre>
        </details>

        <div className="mt-5 flex flex-wrap gap-3">
          <button
            type="button"
            onClick={this.handleReset}
            className="rounded-xl bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Try again
          </button>
          <button
            type="button"
            onClick={this.handleReload}
            className="rounded-xl border border-border bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            Reload page
          </button>
        </div>
      </div>
    );
  }
}
