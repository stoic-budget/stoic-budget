const colours = new Map<string, string>();

/**
 * jsdom resolves var() as a browser does, and no theme stylesheet is loaded in
 * tests: gives the token a colour no component writes by hand and returns it,
 * so an element matches only when it is coloured from that very token. Call it
 * before reading a computed style, not as the argument compared with one.
 */
export function tokenColor(token: `--${string}`): string {
  const colour = colours.get(token) ?? `rgb(1, 2, ${colours.size + 3})`;
  colours.set(token, colour);
  document.documentElement.style.setProperty(token, colour);
  return colour;
}
