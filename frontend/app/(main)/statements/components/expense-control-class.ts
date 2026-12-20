/** The class of a field of the expense drawer, marked when it is wrong. */
export function controlClass(invalid: boolean, button = false): string {
  return [
    'seneca-expense-drawer__control',
    button ? 'seneca-expense-drawer__control--button' : '',
    invalid ? 'seneca-expense-drawer__control--invalid' : '',
  ]
    .filter(Boolean)
    .join(' ');
}
