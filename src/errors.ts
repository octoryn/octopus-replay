/** Errors raised by the harness. */

/**
 * Thrown when a handler asks the frozen context for more nondeterminism than the
 * recording captured — e.g. it calls `now()` more times on replay than it did
 * when recorded, or requests an IO key that was never taped. This means the
 * handler's behavior changed in a way that escapes the recording, which is
 * exactly the kind of drift the harness exists to surface.
 */
export class DeterminismError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DeterminismError";
  }
}

/** Thrown when a recording/scenario on disk is malformed. */
export class RecordingFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RecordingFormatError";
  }
}
