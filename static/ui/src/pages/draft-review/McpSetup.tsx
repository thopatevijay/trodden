import { useId, useState } from 'react';
import { Notice } from '../../components/Message';
import { t } from '../../i18n/t';
import { copyText } from './copyText';

/**
 * "Use with MCP clients" (M2-11; draft-review.md, "Agent surfaces"): the rovo:mcp server URL with the
 * app ID, and the admin step an MCP client needs first (Expose tools, then OAuth: BL-01 7654904778).
 */
export function McpSetup({ url }: { url: string | null }) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const id = useId();
  return (
    <section className="mcp-setup" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{t('mcp.title')}</h2>
      <p>{t('mcp.body')}</p>
      {url === null ? (
        <Notice tone="information"><p>{t('mcp.unavailable')}</p></Notice>
      ) : (
        <>
          <label className="field-label" htmlFor={`${id}-url`}>{t('mcp.urlLabel')}</label>
          <div className="mcp-url">
            <input id={`${id}-url`} className="text-input code-input" readOnly value={url} onFocus={(e) => e.currentTarget.select()} />
            <button type="button" className="button" onClick={() => void copyText(url).then(setCopied, () => setCopied(false))}>{t('mcp.copyUrl')}</button>
          </div>
          <p role="status" className="muted">{copied === true ? t('mcp.copied') : copied === false ? t('mcp.copyFailed') : ''}</p>
        </>
      )}
      <ol className="mcp-steps">
        <li>{t('mcp.adminNote')}</li>
        <li>{t('mcp.clientNote')}</li>
      </ol>
    </section>
  );
}
