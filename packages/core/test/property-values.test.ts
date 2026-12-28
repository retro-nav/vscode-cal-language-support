import { expect, test } from 'vitest';
import { CalDocument, Meanings, type Workspace, labelAt } from '../src/index.ts';

const EMPTY_WORKSPACE: Workspace = { object: () => undefined, named: () => undefined };
const boats = (link: string) => `OBJECT Table 50000 Boats
{
  FIELDS
  {
    { 1   ;   ;Kind                ;Option        ;OptionString=Motor,Sail }
    { 2   ;   ;Fee                 ;Decimal       ;FieldClass=FlowField;
                                                   CalcFormula=Lookup(Boats.Fee WHERE (${link})) }
  }
}
`;
function optionsIn(link: string): string[] {
  const text = boats(link);
  const names = [...new Meanings(new CalDocument(text), EMPTY_WORKSPACE).between(0, text.length)];
  return names
    .filter(({ meaning, declares }) => meaning.is === 'option' && !declares)
    .map(({ start, end }) => text.slice(start, end));
}

test('PRP-055: a constant belongs to the option left of its own equals sign, not to the one before', () => {
  expect(optionsIn('Kind=CONST(Motor)')).toEqual(['Motor']);
  expect(optionsIn('Kind=CONST(Motor),=CONST(Sail)')).toEqual(['Motor']);
});

test('F-HOV-6: an attribute with a name from JavaScript is unknown', () => {
  const text = `OBJECT Codeunit 50000 Boats
{
  CODE
  {
    [constructor]
    PROCEDURE Sail@1();
    BEGIN
    END;

    BEGIN
    END.
  }
}
`;
  expect(labelAt(new CalDocument(text), text.indexOf('constructor') + 2)).toBeUndefined();
  const known = text.replace('constructor', 'TryFunction');
  expect(labelAt(new CalDocument(known), known.indexOf('TryFunction') + 2)?.name).toBe('TryFunction');
});
