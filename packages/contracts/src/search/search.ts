import * as Schema from 'effect/Schema';
import { DateOnly, type Wire } from '../common/wire';

/** `GET /search` and `GET /search/recent`, for the command palette. */
export const SearchResponse = Schema.Struct({
  query: Schema.String,
  results: Schema.Array(
    Schema.Struct({
      kind: Schema.Literals(['category', 'transaction', 'statement', 'payable', 'receivable']),
      id: Schema.String,
      title: Schema.String,
      subtitle: Schema.NullOr(Schema.String),
      href: Schema.String,
      /** The file holding Space over the result previews: a scan's receipt or the statement. */
      document: Schema.NullOr(
        Schema.Struct({
          source: Schema.Literals(['statement', 'receipt']),
          id: Schema.String,
          fileName: Schema.String,
        }),
      ),
      /**
       * A found row's day, signed amount (income up, spending down) and account,
       * so rows with one name can be told apart; null for every other kind.
       */
      transaction: Schema.NullOr(
        Schema.Struct({
          date: DateOnly,
          amount: Schema.Number,
          currency: Schema.String,
          account: Schema.NullOr(Schema.String),
        }),
      ),
    }),
  ),
});
export type SearchResponse = Wire<typeof SearchResponse>;
