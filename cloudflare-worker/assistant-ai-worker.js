export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const method = request.method;

    // CORS headers
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type',
    };

    // Handle OPTIONS
    if (method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    // POST /transcribe: Audio -> Texte via Whisper
    if (method === 'POST' && url.pathname === '/transcribe') {
      try {
        const data = await request.formData();
        const audioFile = data.get('audio');
        if (!audioFile) {
          return new Response(JSON.stringify({ error: 'No audio file' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json', ...corsHeaders },
          });
        }
        const buffer = await audioFile.arrayBuffer();
        const uint8 = new Uint8Array(buffer);
        const aiResult = await env.AI.run('@cf/openai/whisper', { audio: Array.from(uint8) });
        return new Response(JSON.stringify({ type: 'transcribe', text: aiResult.text || '' }), {
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      } catch (e) {
        return new Response(JSON.stringify({ error: e && e.message ? e.message : e })), {
          status: 500,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }
    }

    // POST /understand: Langage libre + État écran → JSON Tool Call via Llama 3.3
    if (method === 'POST' && url.pathname === '/understand') {
      try {
        const body = await request.json();
        const { text, role, screenSnapshot, availableTools } = body || {};
        if (!text) {
          return new Response(JSON.stringify({ error: 'No text provided' }), {
            status: 400,
            headers: { 'Content-Type': 'application/json', ...corsHeaders },
          });
        }
        // Build the prompt for Llama 3.3
        const toolsList = availableTools ? availableTools.map(t => `${t.name}: ${t.description}`).join(', ') : '';
        const systemPrompt = `Tu es un assistant pour l'application Educ CEB Bagré. Analyse la demande et renvoie UNIQUEMENT un JSON valide avec les champs suivants :
type: "pointer_absence" | "cloturer_mois" | "saisir_note" | "compter_eleves" | "consulter_absences" | "classement" | "notes_manquantes" | "consulter_pai" | "ajouter_eleve" | "gerer_acces_compte" | autre
target: nom de la cible (eleve, classe, matiere, etc.) ou null
params: objet avec les paramètres nécessaires
reply: réponse textuelle en français
` + `
Outils disponibles : ${toolsList || 'Liste non fournie'}.

Demande de l'utilisateur : "${text}"
Rôle : ${role || 'non défini'}
État écran : ${screenSnapshot && JSON.stringify(screenSnapshot).substring(0, 500) || 'non fourni'}
`.trim();

        const aiResult = await env.AI.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', {
          prompt: systemPrompt,
          response_format: { type: 'json_object' },
        });

        const parsed = JSON.parse(aiResult.text || '{}');
        return new Response(JSON.stringify({
          type: parsed.type || 'autre',
          target: parsed.target || null,
          params: parsed.params || {},
          reply: parsed.reply || 'Non compris.',
        }), {
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      } catch (e) {
        return new Response(JSON.stringify({ error: e && e.message ? e.message : e })), {
          status: 500,
          headers: { 'Content-Type': 'application/json', ...corsHeaders },
        });
      }
    }

    // Default 404
    return new Response(JSON.stringify({ error: 'Not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json', ...corsHeaders },
    });
  },
};