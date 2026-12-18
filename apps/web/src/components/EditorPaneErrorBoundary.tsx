import React, { type ErrorInfo, type ReactNode } from "react";
import { copyTextToClipboard } from "@/lib/clipboard";
import { errorScreenText as t } from "@/lib/error-screen-copy";
import { buildErrorDetailsText, formatErrorSummary, isChunkLoadError } from "@/lib/lazy-with-retry";
import { clearRendererRecoveryRequired, markRendererRecoveryRequired } from "@/lib/renderer-recovery";

type Props = {
  children: ReactNode;
  resetKey: string | null;
  onBackToList: () => void;
};

type State = {
  error: Error | null;
  componentStack: string;
  retryNonce: number;
  copied: boolean;
};

const PRIMARY_BUTTON_CLASS =
  "rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20";
const SECONDARY_BUTTON_CLASS =
  "rounded-lg border border-slate-300 bg-card px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-900/20";

export class EditorPaneErrorBoundary extends React.Component<Props, State> {
  override state: State = { error: null, componentStack: "", retryNonce: 0, copied: false };

  static getDerivedStateFromError(error: unknown): Pick<State, "error"> {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  override componentDidCatch(error: Error, info: ErrorInfo) {
    markRendererRecoveryRequired();
    const componentStack = info.componentStack ?? "";
    const details = {
      kind: "react-error" as const,
      message: error.message,
      stack: error.stack ?? "",
      componentStack,
    };
    this.setState({ componentStack });
    console.error("Caught note editor error", error, info.componentStack);
    void window.edgeeverDesktop?.recordRendererError(details).catch(() => undefined);
  }

  override componentDidUpdate(previousProps: Props) {
    if (previousProps.resetKey !== this.props.resetKey && (this.state.error || this.state.copied)) {
      clearRendererRecoveryRequired();
      this.setState({ error: null, componentStack: "", copied: false });
    }
  }

  private retry = () => {
    clearRendererRecoveryRequired();
    this.setState((current) => ({
      error: null,
      componentStack: "",
      copied: false,
      retryNonce: current.retryNonce + 1,
    }));
  };

  private reloadPage = () => {
    if (isChunkLoadError(this.state.error)) {
      clearRendererRecoveryRequired();
    }
    window.location.reload();
  };

  private copyErrorDetails = async () => {
    if (!this.state.error) return;
    const text = buildErrorDetailsText(this.state.error, {
      componentStack: this.state.componentStack,
    });
    const copied = await copyTextToClipboard(text);
    if (copied) {
      this.setState({ copied: true });
    }
  };

  override render() {
    if (!this.state.error) {
      return <React.Fragment key={this.state.retryNonce}>{this.props.children}</React.Fragment>;
    }

    const resourceLoadError = isChunkLoadError(this.state.error);
    const summary = formatErrorSummary(this.state.error);

    return (
      <main className="flex h-full min-h-0 items-center justify-center bg-workspace-canvas p-6 text-slate-900">
        <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-card p-6 shadow-sm" role="alert">
          <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-amber-50 text-xl text-amber-700">!</div>
          <h1 className="text-lg font-semibold">{t("noteTitle")}</h1>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            {resourceLoadError ? t("noteResourceLoadBody") : t("noteRenderErrorBody")}
          </p>
          <div className="mt-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-700">
            <div className="font-medium text-slate-500">{t("noteErrorSummaryLabel")}</div>
            <p className="mt-1 break-words font-mono text-[11px] leading-5 text-slate-800">{summary}</p>
          </div>
          <div className="mt-5 flex flex-wrap gap-3">
            {resourceLoadError ? (
              <>
                <button className={PRIMARY_BUTTON_CLASS} type="button" onClick={this.reloadPage}>
                  {t("reloadPage")}
                </button>
                <button className={SECONDARY_BUTTON_CLASS} type="button" onClick={this.retry}>
                  {t("retryNote")}
                </button>
                <button className={SECONDARY_BUTTON_CLASS} type="button" onClick={this.props.onBackToList}>
                  {t("backToNoteList")}
                </button>
              </>
            ) : (
              <>
                <button className={PRIMARY_BUTTON_CLASS} type="button" onClick={this.props.onBackToList}>
                  {t("backToNoteList")}
                </button>
                <button className={SECONDARY_BUTTON_CLASS} type="button" onClick={this.retry}>
                  {t("retryNote")}
                </button>
                <button className={SECONDARY_BUTTON_CLASS} type="button" onClick={this.reloadPage}>
                  {t("reloadPage")}
                </button>
              </>
            )}
            <button className={SECONDARY_BUTTON_CLASS} type="button" onClick={() => void this.copyErrorDetails()}>
              {this.state.copied ? t("copiedErrorDetails") : t("copyErrorDetails")}
            </button>
          </div>
        </section>
      </main>
    );
  }
}

export const EditorRecoveryPane = ({ onOpenList }: { onOpenList?: () => void }) => {
  return (
    <main className="flex h-full min-h-0 items-center justify-center bg-workspace-canvas p-6 text-slate-900">
      <section className="w-full max-w-lg rounded-2xl border border-slate-200 bg-card p-6 shadow-sm" role="status">
        <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-full bg-slate-100 text-xl text-slate-800">✓</div>
        <h1 className="text-lg font-semibold">{t("safeModeTitle")}</h1>
        <p className="mt-2 text-sm leading-6 text-slate-600">
          {t("safeModeBody")}
        </p>
        {onOpenList ? (
          <div className="mt-5 flex flex-wrap gap-3">
            <button className={PRIMARY_BUTTON_CLASS} type="button" onClick={onOpenList}>
              {t("backToNoteList")}
            </button>
          </div>
        ) : null}
      </section>
    </main>
  );
};
