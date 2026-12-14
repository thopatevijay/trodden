import { useId, useState } from "react";
import { isNotFound, type Api } from "../../api";
import { t } from "../../i18n/t";
import { copyText, downloadText } from "./copyText";

/**
 * "Download skill.md" on the procedure header (M2-11; draft-review.md, "Agent surfaces"). On click
 * it asks `procedure.skillMd` (audited as a skill.md read), saves the `slug-vN.skill.md` file through a
 * Blob, and offers the same text to copy, because a download the iframe blocks fails silently.
 */
type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "none" }
  | { kind: "paused" }
  | { kind: "ready"; fileName: string; text: string; version: number };

export function SkillMdDownload({
  api,
  procedureId,
  version,
}: {
  api: Required<Pick<Api, "skillMd">>;
  procedureId: string;
  version: number;
}) {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [showCopy, setShowCopy] = useState(false);
  const [copied, setCopied] = useState<boolean | null>(null);
  const id = useId();
  const load = (): void => {
    setState({ kind: "loading" });
    setCopied(null);
    api.skillMd(procedureId).then(
      (v) => {
        if (isNotFound(v) || v.status !== "ok")
          return setState({
            kind: !isNotFound(v) && v.status === "paused" ? "paused" : "none",
          });
        downloadText(v.fileName, v.text);
        setState({
          kind: "ready",
          fileName: v.fileName,
          text: v.text,
          version: v.version,
        });
      },
      () => setState({ kind: "error" }),
    );
  };
  const copy = (text: string): void => {
    void copyText(text).then(setCopied, () => setCopied(false));
  };
  return (
    <>
      <button
        type="button"
        className="button"
        onClick={load}
        disabled={state.kind === "loading"}
        aria-busy={state.kind === "loading"}
        aria-label={
          state.kind === "loading"
            ? undefined
            : t("skill.downloadAria", { version })
        }
      >
        {state.kind === "loading" ? t("skill.preparing") : t("skill.download")}
      </button>
      <div className="skill-md">
        <div role="status" aria-live="polite" className="skill-md-status">
          {state.kind === "ready" && (
            <p className="muted">
              {t("skill.downloaded", {
                fileName: state.fileName,
                version: state.version,
              })}
            </p>
          )}
          {state.kind === "none" && (
            <p className="message message-information">{t("skill.none")}</p>
          )}
          {state.kind === "paused" && (
            <p className="message message-information">{t("skill.paused")}</p>
          )}
        </div>
        {state.kind === "error" && (
          <div className="message message-danger" role="alert">
            <h2>{t("skill.error.title")}</h2>
            <p>{t("skill.error.body")}</p>
            <p className="actions">
              <button type="button" className="button" onClick={load}>
                {t("common.retry")}
              </button>
            </p>
          </div>
        )}
        {state.kind === "ready" && (
          <>
            <button
              type="button"
              className="link-button"
              aria-expanded={showCopy}
              aria-controls={`${id}-copy`}
              onClick={() => setShowCopy((s) => !s)}
            >
              {showCopy ? t("skill.hideCopy") : t("skill.showCopy")}
            </button>
            {showCopy && (
              <div id={`${id}-copy`} className="skill-md-copy">
                <label className="field-label" htmlFor={`${id}-text`}>
                  {t("skill.copyLabel", { version: state.version })}
                </label>
                <textarea
                  id={`${id}-text`}
                  className="code-block"
                  readOnly
                  value={state.text}
                  rows={12}
                  onFocus={(e) => e.currentTarget.select()}
                />
                <p className="actions">
                  <button
                    type="button"
                    className="button"
                    onClick={() => copy(state.text)}
                  >
                    {t("skill.copy")}
                  </button>
                </p>
                <p role="status" className="muted">
                  {copied === true
                    ? t("skill.copied")
                    : copied === false
                      ? t("skill.copyFailed")
                      : ""}
                </p>
              </div>
            )}
          </>
        )}
      </div>
    </>
  );
}
