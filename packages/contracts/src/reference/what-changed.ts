import * as Schema from 'effect/Schema';
import type { Wire } from '../common/wire';

const WhatChangedItem = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  /** What the category came to in `month`. */
  amount: Schema.Number,
  /** The category's usual month: the average of its category page. */
  usual: Schema.Number,
});

/**
 * `GET /categories/what-changed`: the spending categories furthest above and
 * below their usual month, in the last full month. A category counts as the
 * category page counts it (subcategories included, refunds netted), and its
 * usual month is that page's average, the one the budget form shows.
 */
export const WhatChanged = Schema.Struct({
  currency: Schema.String,
  /** The month compared, `YYYY-MM`: the last full one. */
  month: Schema.String,
  /** First month of the averages, `YYYY-MM`; null when no category had enough months. */
  from: Schema.NullOr(Schema.String),
  /** False when no category has two full months to compare against yet. */
  enough: Schema.Boolean,
  up: Schema.Array(WhatChangedItem),
  down: Schema.Array(WhatChangedItem),
});
export type WhatChanged = Wire<typeof WhatChanged>;
