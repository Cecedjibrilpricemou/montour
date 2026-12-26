/** Relit un flux ESC/POS en texte (outil de développement : imprimante simulée). */

const CP858_REVERSE: Record<number, string> = {};
{
  const map: Record<string, number> = {
    Ç: 0x80, ü: 0x81, é: 0x82, â: 0x83, ä: 0x84, à: 0x85, å: 0x86, ç: 0x87, ê: 0x88, ë: 0x89, è: 0x8a, ï: 0x8b,
    î: 0x8c, ì: 0x8d, Ä: 0x8e, Å: 0x8f, É: 0x90, æ: 0x91, Æ: 0x92, ô: 0x93, ö: 0x94, ò: 0x95, û: 0x96, ù: 0x97,
    ÿ: 0x98, Ö: 0x99, Ü: 0x9a, ø: 0x9b, '£': 0x9c, Ø: 0x9d, '×': 0x9e, á: 0xa0, í: 0xa1, ó: 0xa2, ú: 0xa3,
    ñ: 0xa4, Ñ: 0xa5, '«': 0xae, '»': 0xaf, Á: 0xb5, Â: 0xb6, À: 0xb7, Ê: 0xd2, Ë: 0xd3, È: 0xd4, '€': 0xd5,
    Î: 0xd7, Ï: 0xd8, Ô: 0xe2, Ù: 0xeb, '°': 0xf8,
  };
  for (const [ch, b] of Object.entries(map)) CP858_REVERSE[b] = ch;
}

export interface Decoded {
  text: string;
  cut: boolean;
}

/** Texte imprimé ; les lignes agrandies sont préfixées de leur taille, ex. « [4x] C-045 ». */
export function decodeEscPos(bytes: ArrayLike<number>): Decoded {
  const b = Array.from(bytes);
  const lines: string[] = [];
  let line = '';
  let size = 1;
  let cut = false;
  const flush = () => {
    lines.push(size > 1 && line ? `[${size}x] ${line}` : line);
    line = '';
  };
  for (let i = 0; i < b.length; i++) {
    const c = b[i];
    if (c === 0x1b) {
      const cmd = b[i + 1];
      i += cmd === 0x40 ? 1 : 2; // ESC @ ; ESC t/a/E n
    } else if (c === 0x1d) {
      const cmd = b[i + 1];
      if (cmd === 0x21) size = (b[i + 2] & 0x0f) + 1;
      if (cmd === 0x56) {
        cut = true;
        i += b[i + 2] >= 65 ? 3 : 2;
        continue;
      }
      i += 2;
    } else if (c === 0x10 && b[i + 1] === 0x04) {
      i += 2; // DLE EOT n
    } else if (c === 0x0a) {
      flush();
    } else if (c >= 0x20 && c < 0x7f) {
      line += String.fromCharCode(c);
    } else {
      line += CP858_REVERSE[c] ?? '?';
    }
  }
  if (line) flush();
  return { text: lines.join('\n'), cut };
}
