import { t } from '../../i18n/t';
import type { ActorDisplay } from './procedureTypes';

export { trapKeys } from '../../components/focus';

/** A person as the privacy setting allows (ADR-0026): you, a name, a team, or a role. */
export function actorText(a: ActorDisplay): string {
  switch (a.kind) {
    case 'you':
      return t('common.you');
    case 'name':
      return a.name;
    case 'team':
      return a.team;
    case 'erased':
      return t('owner.erased');
    case 'role':
      return a.role === 'owner' ? t('common.roleOwner') : t('common.roleAdmin');
  }
}
