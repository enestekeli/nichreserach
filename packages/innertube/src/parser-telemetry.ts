import { Parser } from 'youtubei.js';

export interface ParserWarning {
  errorType: string;
  className: string;
}

/** First event and then one per key per minute; keep suppressed counts. */
export function createParserWarningLimiter(
  emit: (warning: ParserWarning, suppressed: number) => void,
  now: () => number = Date.now,
) {
  const entries = new Map<string, { at: number; suppressed: number }>();
  return (warning: ParserWarning): void => {
    const key = JSON.stringify([warning.errorType, warning.className]);
    const time = now();
    const previous = entries.get(key);
    if (previous && time - previous.at < 60_000) {
      previous.suppressed += 1;
      return;
    }
    // Bound memory even if upstream emits many unknown class names.
    if (!previous && entries.size >= 256) {
      const oldest = entries.keys().next().value;
      if (oldest !== undefined) entries.delete(oldest);
    }
    entries.delete(key);
    entries.set(key, { at: time, suppressed: 0 });
    emit(warning, previous?.suppressed ?? 0);
  };
}

/**
 * YouTube arayüz değişikliklerinin erken uyarı sistemi.
 *
 * Kütüphane bilmediği bir düğüm sınıfıyla karşılaştığında sessizce atlar.
 * Bu bizim için kritik bir sinyal: "class_not_found" akışı, YouTube'un şema
 * değiştirdiği ve tarama sonuçlarının eksik olabileceği anlamına gelir.
 * Kullanıcıya bir banner olarak gösterilir, sessizce yutulmaz.
 */
export function installParserTelemetry(onWarning: (warning: ParserWarning) => void): void {
  Parser.setParserErrorHandler((error) => {
    const record = error as unknown as Record<string, unknown>;
    const errorType = typeof record.type === 'string' ? record.type : 'unknown';
    const className =
      typeof record.classname === 'string'
        ? record.classname
        : typeof record.class_name === 'string'
          ? record.class_name
          : 'unknown';
    onWarning({ errorType, className });
  });
}
