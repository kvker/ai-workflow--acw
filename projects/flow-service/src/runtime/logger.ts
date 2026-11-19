export type LogSink = (line: string) => void;

/**
 * Log-only runtime recorder.
 * Each event is one JSON line; the mock and tests assert on these lines.
 */
export class RunLogger {
  constructor(private readonly sink: LogSink = (line) => console.log(line)) {}

  event(type: string, fields: Record<string, unknown> = {}): void {
    this.sink(JSON.stringify({
      ts: new Date().toISOString(),
      event: type,
      ...fields,
    }));
  }
}
