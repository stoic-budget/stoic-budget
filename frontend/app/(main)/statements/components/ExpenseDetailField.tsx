/**
 * One field of the "Confirm details" form: a label above a flat control, and a
 * validation message under it. Picker fields render a button styled as the same
 * control; its chevron marks that it opens a sub-drawer.
 */
export function DetailField({
  id,
  label,
  error,
  children,
}: {
  id: string;
  label: string;
  error?: string | null;
  children: React.ReactNode;
}): React.ReactElement {
  return (
    <div className="seneca-expense-drawer__field">
      <label id={`${id}-label`} htmlFor={id} className="seneca-expense-drawer__label">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${id}-error`} className="seneca-expense-drawer__error">
          {error}
        </p>
      ) : null}
    </div>
  );
}
