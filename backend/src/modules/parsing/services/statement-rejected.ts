import { Data } from 'effect';

/**
 * A statement no retry can parse: the row or its file is gone, the PDF is
 * locked with a password, or no parser accepts the file. The queue gives up on
 * it instead of trying again.
 */
export class StatementRejected extends Data.TaggedError('StatementRejected')<{
  readonly message: string;
}> {}
