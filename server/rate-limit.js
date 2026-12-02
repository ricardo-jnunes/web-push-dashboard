/**
 * Rate limit simples em memória (janela fixa por IP), sem dependências.
 * Adequado para instância única — o mesmo pressuposto do armazenamento em memória.
 */
export function rateLimit({ windowMs, max, message = 'Muitas requisições. Tente novamente em instantes.' }) {
  const hits = new Map(); // ip -> { count, resetAt }

  // Limpeza periódica para o próprio mapa não crescer sem limite.
  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [ip, h] of hits) if (h.resetAt <= now) hits.delete(ip);
  }, windowMs);
  sweep.unref();

  return function rateLimitMiddleware(req, res, next) {
    const now = Date.now();
    const ip = req.ip || 'unknown';
    let h = hits.get(ip);
    if (!h || h.resetAt <= now) {
      h = { count: 0, resetAt: now + windowMs };
      hits.set(ip, h);
    }
    h.count += 1;
    if (h.count > max) {
      res.set('Retry-After', String(Math.ceil((h.resetAt - now) / 1000)));
      return res.status(429).json({ error: message });
    }
    next();
  };
}
