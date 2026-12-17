import type { ComponentType, ReactNode } from 'react';
import type { NewCoreIconProps } from '@atlaskit/icon/types';
import AiSummaryIcon from '@atlaskit/icon/core/ai-generative-text-summary';
import BranchIcon from '@atlaskit/icon/core/branch';
import ChartBarIcon from '@atlaskit/icon/core/chart-bar';
import CheckCircleIcon from '@atlaskit/icon/core/check-circle';
import ChevronDownIcon from '@atlaskit/icon/core/chevron-down';
import ChevronRightIcon from '@atlaskit/icon/core/chevron-right';
import ClipboardIcon from '@atlaskit/icon/core/clipboard';
import CrossIcon from '@atlaskit/icon/core/cross';
import CrossCircleIcon from '@atlaskit/icon/core/cross-circle';
import DataFlowIcon from '@atlaskit/icon/core/data-flow';
import DatabaseIcon from '@atlaskit/icon/core/database';
import EditIcon from '@atlaskit/icon/core/edit';
import ErrorIcon from '@atlaskit/icon/core/error';
import FlagIcon from '@atlaskit/icon/core/flag';
import InformationIcon from '@atlaskit/icon/core/information';
import LinkIcon from '@atlaskit/icon/core/link';
import LinkBrokenIcon from '@atlaskit/icon/core/link-broken';
import PageIcon from '@atlaskit/icon/core/page';
import PowerPlugIcon from '@atlaskit/icon/core/power-plug';
import QuestionCircleIcon from '@atlaskit/icon/core/question-circle';
import RefreshIcon from '@atlaskit/icon/core/refresh';
import StatusDiscoveryIcon from '@atlaskit/icon/core/status-discovery';
import StatusErrorIcon from '@atlaskit/icon/core/status-error';
import StatusInformationIcon from '@atlaskit/icon/core/status-information';
import StatusSuccessIcon from '@atlaskit/icon/core/status-success';
import StatusWarningIcon from '@atlaskit/icon/core/status-warning';
import WarningIcon from '@atlaskit/icon/core/warning';

/**
 * The core icons the design uses (docs/design/tokens.md §4, components.md). `@atlaskit/icon` ships
 * its styles as extracted CSS (`*.compiled.css`), bundled by Vite, so it needs no inline `<style>`
 * under the Forge Custom UI CSP (M4-07). Next to visible text an icon is decorative (`label=""`).
 */
const GLYPHS = {
  'ai-generative-text-summary': AiSummaryIcon,
  branch: BranchIcon,
  'chart-bar': ChartBarIcon,
  'check-circle': CheckCircleIcon,
  'chevron-down': ChevronDownIcon,
  'chevron-right': ChevronRightIcon,
  clipboard: ClipboardIcon,
  cross: CrossIcon,
  'cross-circle': CrossCircleIcon,
  'data-flow': DataFlowIcon,
  database: DatabaseIcon,
  edit: EditIcon,
  error: ErrorIcon,
  flag: FlagIcon,
  information: InformationIcon,
  link: LinkIcon,
  'link-broken': LinkBrokenIcon,
  page: PageIcon,
  'power-plug': PowerPlugIcon,
  'question-circle': QuestionCircleIcon,
  refresh: RefreshIcon,
  'status-discovery': StatusDiscoveryIcon,
  'status-error': StatusErrorIcon,
  'status-information': StatusInformationIcon,
  'status-success': StatusSuccessIcon,
  'status-warning': StatusWarningIcon,
  warning: WarningIcon,
} satisfies Record<string, ComponentType<NewCoreIconProps>>;

export type GlyphName = keyof typeof GLYPHS;

type IconComponent = ComponentType<NewCoreIconProps>;

/**
 * The `core/*` entry points are CommonJS (`exports.default`). Vite's dev pre-bundler can hand the
 * whole `module.exports` object to a default import, so take its `default` when that is what arrived.
 */
export function iconComponent(m: IconComponent | { readonly default: IconComponent }): IconComponent {
  return typeof m === 'object' && 'default' in m ? m.default : m;
}

/** One core icon; decorative unless `label` is given (an icon-only button). */
export function Glyph({ name, label = '', size = 'small' }: { name: GlyphName; label?: string; size?: 'small' | 'medium' }) {
  const G = iconComponent(GLYPHS[name] as IconComponent | { readonly default: IconComponent });
  return (
    <span className={`glyph glyph-${size}`} data-glyph={name}>
      <G label={label} size={size} />
    </span>
  );
}

export type Family = 'success' | 'information' | 'warning' | 'danger' | 'neutral' | 'discovery';

/** The status pattern (tokens.md §4): icon + visible label + colour family. */
export function Badge({ family, icon, children, className = '' }: { family: Family; icon: GlyphName; children: ReactNode; className?: string }) {
  return (
    <span className={`badge badge-${family}${className === '' ? '' : ` ${className}`}`}>
      <Glyph name={icon} />
      <span>{children}</span>
    </span>
  );
}
