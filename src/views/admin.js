// Point d'entrée Admin Principal (alias de `views/admin-principal.js`).
// Le routeur principal monte déjà l'assistant sur toutes les vues ; ce wrapper
// garantit également sa disponibilité lorsque ce module est importé
// directement par une autre surface d'administration.

import { mountAssistantChat } from '../components/assistant-chat.js';
import {
  renderAdminPrincipal,
  setupAdminPrincipal as setupPrincipalOnly
} from './admin-principal.js';

export { renderAdminPrincipal };

export function setupAdminPrincipal(container, state, render, supabase) {
  setupPrincipalOnly(container, state, render, supabase);
  try {
    mountAssistantChat({ appRoot: container, state, supabase });
  } catch (error) {
    console.warn('Assistant non monté dans la vue Admin :', error);
  }
}
