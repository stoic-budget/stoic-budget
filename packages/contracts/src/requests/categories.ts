import * as Schema from 'effect/Schema';
import * as Struct from 'effect/Struct';
import { BooleanInput, optionalNullable } from '../common/requests';
import type { Wire } from '../common/wire';

export const CreateCategoryBody = Schema.Struct({
  name: Schema.String,
  type: Schema.Literals(['income', 'expense']),
  parentId: optionalNullable(Schema.String.check(Schema.isUUID())),
  color: optionalNullable(Schema.String),
  icon: optionalNullable(Schema.String),
  isEnabled: optionalNullable(Schema.Boolean),
  /** Null clears the user's choice and returns the category to the suggestion
   * (IsOptional lets null through). */
  stoicClass: optionalNullable(Schema.Literals(['necessity', 'work', 'virtue', 'leisure'])),
  /** Null returns the category to the name-based guess. */
  helpsOthers: optionalNullable(Schema.Boolean),
  /** Spending here matters for the tax return: shown in the tax-year report and the tax pack. */
  taxRelevant: optionalNullable(Schema.Boolean),
});
export type CreateCategoryBody = Wire<typeof CreateCategoryBody>;

export const UpdateCategoryBody = CreateCategoryBody.mapFields(Struct.map(optionalNullable));
export type UpdateCategoryBody = Wire<typeof UpdateCategoryBody>;

/** `/categories/:id…`: a category's uuid. */
export const CategoryParams = Schema.Struct({ id: Schema.String.check(Schema.isUUID()) });
export type CategoryParams = Wire<typeof CategoryParams>;

/** `GET /categories/:id/summary`. `netRefunds` is accepted and ignored: refunds are always netted. */
export const CategorySummaryQuery = Schema.Struct({
  netRefunds: Schema.optional(BooleanInput),
});
export type CategorySummaryQuery = Wire<typeof CategorySummaryQuery>;

/** `GET /categories`. */
export const CategoriesQuery = Schema.Struct({
  type: Schema.optional(Schema.Literals(['income', 'expense'])),
});
export type CategoriesQuery = Wire<typeof CategoriesQuery>;
