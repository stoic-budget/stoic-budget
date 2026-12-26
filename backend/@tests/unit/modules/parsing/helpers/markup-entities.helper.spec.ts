import { decodeEntities } from '@/modules/parsing/helpers/markup-entities.helper';

describe('decodeEntities', () => {
  it('decodes the five named references in one pass', () => {
    expect(decodeEntities('ACME &amp; Co &lt;b&gt; &quot;x&quot; &apos;y&apos;')).toBe(
      `ACME & Co <b> "x" 'y'`,
    );
    expect(decodeEntities('&amp;lt;')).toBe('&lt;');
  });

  it('decodes decimal and hex references, past U+FFFF too (#2106)', () => {
    expect(decodeEntities('M&#252;ller &amp; M&#xFC;ller &#X26;')).toBe('Müller & Müller &');
    expect(decodeEntities('A&#128512;B')).toBe('A😀B');
  });

  it('leaves a number that is no XML character as written (#2106)', () => {
    expect(decodeEntities('A&#0;B &#99999999; &#x1;')).toBe('A&#0;B &#99999999; &#x1;');
  });

  it('leaves an entity a file defines itself as written', () => {
    expect(decodeEntities('&e; &nbsp;')).toBe('&e; &nbsp;');
  });
});
