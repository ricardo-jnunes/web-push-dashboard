// Gera os ícones PNG da notificação sem dependências externas (desenho vetorial simples + zlib).
//   public/icons/icon-192.png  → ícone colorido (sino branco sobre fundo índigo)
//   public/icons/badge-96.png  → badge monocromático (sino branco, fundo transparente) p/ barra de status do Android
import { mkdirSync, writeFileSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, pixel) {
  const raw = Buffer.alloc(size * (size * 4 + 1));
  const SS = 4; // supersampling p/ antialias
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let acc = [0, 0, 0, 0];
      for (let sy = 0; sy < SS; sy++)
        for (let sx = 0; sx < SS; sx++) {
          const p = pixel((x + (sx + 0.5) / SS) / size, (y + (sy + 0.5) / SS) / size);
          acc = acc.map((v, i) => v + p[i]);
        }
      const o = y * (size * 4 + 1) + 1 + x * 4;
      acc.forEach((v, i) => (raw[o + i] = Math.round(v / (SS * SS))));
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr.set([8, 6, 0, 0, 0], 8); // 8 bits, RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

// Sino em coordenadas normalizadas (0..1), centrado.
function inBell(x, y) {
  const cx = 0.5;
  const dome = y >= 0.22 && y <= 0.5 && (x - cx) ** 2 + ((y - 0.5) / 1.15) ** 2 <= 0.24 ** 2;
  const t = (y - 0.5) / 0.2; // corpo alargando até a borda
  const body = y >= 0.5 && y <= 0.7 && Math.abs(x - cx) <= 0.24 + t * 0.06;
  const rim = y >= 0.68 && y <= 0.74 && Math.abs(x - cx) <= 0.33;
  const clapper = (x - cx) ** 2 + (y - 0.79) ** 2 <= 0.065 ** 2;
  const knob = (x - cx) ** 2 + (y - 0.2) ** 2 <= 0.045 ** 2;
  return dome || body || rim || clapper || knob;
}

const WHITE = [255, 255, 255, 255];
const CLEAR = [0, 0, 0, 0];
const INDIGO = [79, 70, 229, 255];

function roundedSquare(x, y, r = 0.22) {
  const dx = Math.max(Math.abs(x - 0.5) - (0.5 - r), 0);
  const dy = Math.max(Math.abs(y - 0.5) - (0.5 - r), 0);
  return dx * dx + dy * dy <= r * r;
}

// Ícone: escala o sino para 72% e centraliza sobre fundo índigo.
const scale = (f, s) => (x, y) => f(0.5 + (x - 0.5) / s, 0.5 + (y - 0.5) / s);
const bellIcon = scale(inBell, 0.72);

mkdirSync('public/icons', { recursive: true });
writeFileSync('public/icons/icon-192.png', png(192, (x, y) => (!roundedSquare(x, y) ? CLEAR : bellIcon(x, y) ? WHITE : INDIGO)));
writeFileSync('public/icons/badge-96.png', png(96, (x, y) => (inBell(x, y) ? WHITE : CLEAR)));
console.log('Ícones gerados em public/icons/');
