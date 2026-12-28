// The signature of the call that is being written, through the protocol (specs/003-writing.md: C10; F-SIG-1, F-SIG-2).
import { expect, test } from 'vitest';
import { signatureInCode } from './completion-editor.ts';

test('C10, F-SIG-1: the parameters of a function of another object, in an empty call too', async () => {
  expect(await signatureInCode('Post.Sample(│);')).toBe(
    'Sample(‹SampleText : Text›; VAR Lines : Integer; Codepage : Integer) : Boolean',
  );
  expect(await signatureInCode("Post.Sample('a,b',│")).toBe(
    'Sample(SampleText : Text; ‹VAR Lines : Integer›; Codepage : Integer) : Boolean',
  );
  expect(await signatureInCode("Post.Sample('a',Total,FORMAT((1 + 2),0),│")).toBe(
    'Sample(SampleText : Text; VAR Lines : Integer; Codepage : Integer) : Boolean',
  ); // one too many
  expect(await signatureInCode('IF Launch(Boats[1,2],│) THEN')).toBe(
    'Launch(VAR Boat : Record 50000; ‹Depth : Integer›) : Boolean',
  );
});

test('F-SIG-1: the innermost call counts; outside of calls there is nothing', async () => {
  expect(await signatureInCode('Post.Sample(COPYSTR(Name,│')).toMatch(/^COPYSTR\(.*‹Position/);
  expect(await signatureInCode('Post.Sample(COPYSTR(Name,1),│')).toContain('‹VAR Lines');
  for (const line of [
    'Post.Sample(1);│',
    'Post.Sample(1│;\n        Total := 1; │'.replace('│', ''),
    'Total := (1 + │',
    '// Post.Sample(│',
    'Ghost.Sail(│',
  ]) {
    expect(await signatureInCode(line), line).toBeNull();
  }
});

test('C10: values that may be repeated', async () => {
  expect(await signatureInCode('IF Boat.GET(Name,│) THEN')).toMatch(/^GET\(.*‹.*…\]?›\)/);
});

test('C10, F-SIG-2, DCL-012, DCL-016: one parameter for each placeholder, named by the note', async () => {
  expect(await signatureInCode('Name := STRSUBSTNO(Text001,│')).toMatch(/‹%1 = customer name›; %2 = the date\)/);
  expect(await signatureInCode('MESSAGE(Text001,Name,│')).toContain('‹%2 = the date›');
  expect(await signatureInCode("ERROR('%1 of %2',│")).toContain('‹%1›; %2)');
  expect(await signatureInCode('ERROR(Text002,│')).not.toMatch(/Value|%1|‹/); // the text takes no value
  const placeholders = Array.from({ length: 12 }, (_, i) => `%${i + 1}`).join('|');
  expect(await signatureInCode(`Name := STRSUBSTNO('${placeholders}',${'1,'.repeat(10)}│`)).toContain(
    '%10; ‹%11›; %12)',
  );
  expect(await signatureInCode("MESSAGE('a%20b',│")).toContain('‹%1›; %2)');
  expect(await signatureInCode('IF CONFIRM(Text001,TRUE,│')).toMatch(/Default : Boolean\]; ‹%1 = customer name›/);
});
