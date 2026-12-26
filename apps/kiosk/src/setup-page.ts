/** Page du premier démarrage, chargée en data: (aucun fichier à copier, aucun accès réseau). */
export const SETUP_PAGE = `<!DOCTYPE html>
<html lang="fr"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<title>Configurer la borne</title>
<style>
  :root { --ink:#13233f; --ink2:#45536d; --ink3:#6f7b91; --line:#c2cad6; --paper:#f2f4f7; --signal:#ffc72c; --alert:#c0122c; --focus:#1f6feb; }
  * { box-sizing: border-box; }
  body { margin:0; font: 16px/1.5 "Segoe UI", system-ui, sans-serif; color: var(--ink); background: var(--paper); }
  header { background: var(--ink); color:#fff; padding: 22px 32px; display:flex; align-items:center; gap:14px; }
  .mark { width:36px; height:36px; border-radius:8px; background:var(--signal); color:#3a2c00; display:grid; place-items:center; font-weight:900; font-size:20px; }
  header h1 { margin:0; font-size:20px; }
  header p { margin:0; opacity:.75; font-size:14px; }
  main { padding: 24px 32px 32px; display:grid; gap:20px; max-width: 760px; }
  section { background:#fff; border:1px solid #dde2e9; border-radius:10px; padding:18px 20px; display:grid; gap:12px; }
  h2 { margin:0; font-size:16px; display:flex; gap:10px; align-items:center; }
  h2 span { display:inline-grid; place-items:center; width:24px; height:24px; border-radius:50%; background:var(--ink); color:#fff; font-size:13px; }
  label { font-weight:600; font-size:14px; display:grid; gap:6px; }
  .hint { color: var(--ink3); font-size:13px; font-weight:400; }
  input[type=text], textarea { font: inherit; padding:10px 12px; border:1px solid var(--line); border-radius:6px; width:100%; }
  textarea { min-height:72px; resize:vertical; font-family: Consolas, monospace; font-size:13px; }
  input:focus-visible, textarea:focus-visible, button:focus-visible { outline:3px solid var(--focus); outline-offset:2px; }
  .choices { display:grid; grid-template-columns: repeat(3, 1fr); gap:8px; }
  .choice { border:1px solid var(--line); border-radius:8px; padding:10px 12px; display:flex; gap:8px; align-items:flex-start; cursor:pointer; font-weight:600; }
  .choice small { display:block; font-weight:400; color:var(--ink3); }
  .choice:has(input:checked) { border-color: var(--ink); box-shadow: inset 0 0 0 1px var(--ink); }
  .row { display:grid; grid-template-columns: 2fr 1fr; gap:10px; }
  [hidden] { display:none !important; }
  .error { background:#fbe8eb; color:#8a0c20; border:1px solid #f0c2ca; border-radius:6px; padding:10px 12px; font-size:14px; }
  button { font: inherit; font-weight:700; background: var(--ink); color:#fff; border:0; border-radius:8px; padding:14px 20px; cursor:pointer; }
  button:disabled { opacity:.5; cursor:wait; }
</style></head>
<body>
<header><div class="mark">Q</div><div><h1>Configurer la borne</h1><p>À faire une fois, à l'installation. Relancer avec le raccourci « Configurer la borne » pour modifier.</p></div></header>
<main>
<form id="f" novalidate>
<section>
  <h2><span>1</span> Lien d'appairage</h2>
  <label for="link">Lien de la borne<span class="hint">Dans l'administration : Équipements → Enregistrer un équipement → « Borne tactile ». Copiez le lien affiché (il n'est montré qu'une fois).</span></label>
  <textarea id="link" name="link" required placeholder="https://192.168.1.10/borne/…?jeton=…"></textarea>
</section>
<section>
  <h2><span>2</span> Imprimante de tickets</h2>
  <div class="choices" role="radiogroup" aria-label="Imprimante">
    <label class="choice"><input type="radio" name="printer" value="tcp" checked> <span>Réseau<small>Recommandé : état du papier en direct</small></span></label>
    <label class="choice"><input type="radio" name="printer" value="file"> <span>Partagée Windows<small>USB partagée ou port COM</small></span></label>
    <label class="choice"><input type="radio" name="printer" value="none"> <span>Aucune<small>Numéro à l'écran seulement</small></span></label>
  </div>
  <div class="row" id="tcp">
    <label>Adresse IP de l'imprimante<input type="text" name="printerHost" placeholder="192.168.1.50"></label>
    <label>Port<input type="text" name="printerPort" value="9100" inputmode="numeric"></label>
  </div>
  <label id="file" hidden>Nom de partage ou port<input type="text" name="printerPath" placeholder="\\\\localhost\\TM-T20"></label>
</section>
<section id="tls" hidden>
  <h2><span>3</span> Certificat de l'agence</h2>
  <label>Chemin du fichier ca.crt<span class="hint">Seulement si l'autorité de l'agence n'est pas installée dans Windows.</span><input type="text" name="caFile" placeholder="C:\\QMS\\ca.crt"></label>
</section>
<p class="error" id="err" role="alert" hidden></p>
<button id="go" type="submit">Enregistrer et démarrer la borne</button>
</form>
</main>
<script>
  const f = document.getElementById('f');
  const sync = () => {
    const p = f.printer.value;
    document.getElementById('tcp').hidden = p !== 'tcp';
    document.getElementById('file').hidden = p !== 'file';
    document.getElementById('tls').hidden = !f.link.value.trim().startsWith('https:');
  };
  f.addEventListener('input', sync);
  f.addEventListener('change', sync);
  window.qmsSetup.current().then((c) => {
    if (!c) return;
    for (const [k, v] of Object.entries(c)) if (f.elements[k] && v) f.elements[k].value = v;
    sync();
  });
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const err = document.getElementById('err');
    const go = document.getElementById('go');
    err.hidden = true;
    go.disabled = true;
    go.textContent = 'Enregistrement…';
    const data = Object.fromEntries(new FormData(f).entries());
    const res = await window.qmsSetup.save(data);
    if (!res.ok) {
      err.textContent = res.error;
      err.hidden = false;
      go.disabled = false;
      go.textContent = 'Enregistrer et démarrer la borne';
    }
  });
  sync();
</script>
</body></html>`;
