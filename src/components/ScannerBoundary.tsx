import { Component, type ErrorInfo, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { RefreshCw } from "lucide-react";
import { reportLovableError } from "@/lib/lovable-error-reporting";

export class ScannerBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error(error);
    reportLovableError(error, { boundary: "scanner", componentStack: info.componentStack ?? "" });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <section role="alert" className="space-y-3 border border-border bg-panel p-5">
      <h2 className="text-base font-semibold">This scanner could not display its results</h2>
      <p className="text-sm text-muted-foreground">Retry this scanner or open another module. Your saved setups have not been deleted.</p>
      <Button variant="outline" onClick={() => this.setState({ failed: false })}><RefreshCw className="mr-2 h-4 w-4" />Retry scanner</Button>
    </section>;
  }
}