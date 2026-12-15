// =============================================================
//  FABRICATION DES CLÉS D'ENVOI DES ALERTES (VAPID) — étape 5.4
// =============================================================
//  Fabrique une paire de clés (courbe P-256) dans le navigateur :
//   - la clé PUBLIQUE : identifie l'app auprès d'Apple ; elle ira
//     dans core/config.js (faite pour être publique) ;
//   - la clé PRIVÉE : prouve que c'est bien l'app qui envoie ;
//     elle va UNIQUEMENT dans les secrets de Supabase.
//
//  Rien n'est enregistré (ni mémoire du navigateur, ni réseau :
//  la page l'interdit dans cles-vapid.html).
// =============================================================

function enBase64Url(octets) {
  let texte = '';
  for (const o of octets) texte += String.fromCharCode(o);
  return btoa(texte).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

function deBase64Url(texte) {
  const b64 = texte.replaceAll('-', '+').replaceAll('_', '/').padEnd(Math.ceil(texte.length / 4) * 4, '=');
  return Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
}

/** Fabrique la paire et vérifie qu'elle fonctionne (signature puis contrôle). */
export async function fabriquerCles() {
  const paire = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const publique = enBase64Url(new Uint8Array(await crypto.subtle.exportKey('raw', paire.publicKey)));
  const jwk = await crypto.subtle.exportKey('jwk', paire.privateKey);
  const privee = jwk.d;

  // Contrôle : on repart des deux TEXTES (comme le fera le serveur)
  // et on vérifie qu'une signature faite avec la privée est acceptée par la publique.
  const brute = deBase64Url(publique);
  const x = enBase64Url(brute.slice(1, 33));
  const y = enBase64Url(brute.slice(33, 65));
  const clePrivee = await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x, y, d: privee, ext: true },
    { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const clePublique = await crypto.subtle.importKey('raw', brute, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
  const defi = crypto.getRandomValues(new Uint8Array(32));
  const signature = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, clePrivee, defi);
  const ok = brute.length === 65 && brute[0] === 4 && deBase64Url(privee).length === 32
    && await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, clePublique, signature, defi);

  return { publique, privee, ok };
}

// ---------- Écran (seulement dans un navigateur) ------------------
if (typeof document !== 'undefined') {
  const bouton = document.getElementById('fabriquer');
  const verification = document.getElementById('verification');
  const resultat = document.getElementById('resultat');

  bouton.addEventListener('click', async () => {
    bouton.disabled = true;
    try {
      const cles = await fabriquerCles();
      if (!cles.ok) throw new Error('Le contrôle des clés a échoué.');
      document.getElementById('v-prive').value = cles.privee;
      document.getElementById('v-public').value = cles.publique;
      // Adresse du site = dossier parent de « outils/ » (aucune donnée personnelle).
      document.getElementById('v-contact').value = new URL('../', location.href).href;
      resultat.hidden = false;
      verification.textContent = '✅ Clés fabriquées et vérifiées. Si tu en refabriques, les précédentes sont perdues.';
      bouton.textContent = 'Refabriquer des clés';
    } catch (e) {
      verification.textContent = `❌ ${e.message}`;
    } finally {
      bouton.disabled = false;
    }
  });

  for (const b of document.querySelectorAll('[data-copier]')) {
    b.addEventListener('click', async () => {
      const champ = document.getElementById(b.dataset.copier);
      try {
        await navigator.clipboard.writeText(champ.value);
        b.textContent = '✅ Copié';
      } catch (_) {
        // Copie refusée : on montre le texte pour le sélectionner à la main.
        champ.type = 'text';
        champ.select();
        b.textContent = 'Copie refusée : sélectionne le texte du champ';
      }
    });
  }
}
