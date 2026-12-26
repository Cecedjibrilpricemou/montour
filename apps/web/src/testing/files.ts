/** Page montée par renderPage : ce dont les aides aux fichiers ont besoin. */
interface Page {
  el: HTMLElement;
  flush: () => Promise<void>;
}

export const pdf = (name: string) => new File(['%PDF-1.4\n%%EOF\n'], name, { type: 'application/pdf' });

/** La lecture d'un fichier choisi est asynchrone : on la laisse finir. */
export async function settle(p: Page): Promise<void> {
  for (let i = 0; i < 6; i++) {
    await new Promise((r) => setTimeout(r, 0));
    await p.flush();
  }
}

/** Choisit un fichier dans un champ, comme l'explorateur de fichiers du navigateur. */
export async function choose(p: Page, selector: string, file: File, root?: ParentNode | null): Promise<void> {
  const input = (root ?? p.el).querySelector<HTMLInputElement>(selector)!;
  if (!input) throw new Error(`Champ fichier ${selector} introuvable`);
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  input.dispatchEvent(new Event('change'));
  await settle(p);
}
