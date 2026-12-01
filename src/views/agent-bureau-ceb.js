export function renderAgentBureauCEB(state) {
  const profile = state.profile || {};
  return `
    <div class="role-layout">
      <div class="role-content">
        <header class="role-topbar">
          <div>
            <h1>🗂️ Agent de bureau — CEB de Bagré</h1>
            <p>Espace personnel de l'agent de bureau de la circonscription</p>
          </div>
          <div class="top-actions">
            <button type="button" class="btn-logout" onclick="window.logout()">🚪 Quitter</button>
          </div>
        </header>
        <main class="role-main">
          <div class="card">
            <h3>Mon profil</h3>
            <p><strong>Nom :</strong> ${escape(profile.full_name || profile.nom || '')}</p>
            <p><strong>Identifiant :</strong> ${escape(profile.identifiant || '')}</p>
            <p><strong>Fonction :</strong> Agent de bureau CEB</p>
            <p><strong>Structure :</strong> CEB de Bagré</p>
            <p style="color:#475569;font-size:13px;margin-top:12px">Votre compte est enregistré dans la liste du personnel de bureau de la CEB (Fiches A/B de présence).</p>
          </div>
        </main>
      </div>
    </div>`;
}
function escape(v){return String(v==null?'':v).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');}
export function setupAgentBureauCEB() {}