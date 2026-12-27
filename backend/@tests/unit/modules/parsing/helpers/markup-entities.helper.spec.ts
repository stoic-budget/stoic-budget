import { decodeEntities, decodeXmlText } from '@/modules/parsing/helpers/markup-entities.helper';

describe('decodeXmlText', () => {
  it('decodes the five named references in one pass', () => {
    expect(decodeXmlText('ACME &amp; Co &lt;b&gt; &quot;x&quot; &apos;y&apos;')).toBe(
      `ACME & Co <b> "x" 'y'`,
    );
    expect(decodeXmlText('&amp;lt;')).toBe('&lt;');
  });

  it('decodes decimal and hex references, past U+FFFF too (#2106)', () => {
    expect(decodeXmlText('M&#252;ller &amp; M&#xFC;ller &#X26;')).toBe('Müller & Müller &');
    expect(decodeXmlText('A&#128512;B')).toBe('A😀B');
  });

  it('leaves a number that is no XML character as written (#2106)', () => {
    expect(decodeXmlText('A&#0;B &#99999999; &#x1; &#55357;')).toBe('A&#0;B &#99999999; &#x1; &#55357;');
  });

  it('leaves an entity a file defines itself as written', () => {
    expect(decodeXmlText('&e; &nbsp;')).toBe('&e; &nbsp;');
  });
});

describe('decodeEntities', () => {
  it('reads a bank statement the way it always has, so a re-import matches its rows (#2106)', () => {
    expect(decodeEntities('M&#252;ller &amp; Co &#xFC;')).toBe('Müller & Co &#xFC;');
    expect(decodeEntities('Pizza &#55357;&#56832;')).toBe('Pizza 😀');
  });
});
