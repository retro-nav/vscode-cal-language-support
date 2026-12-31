import { asWrittenInCode } from '../../declarations/names.ts';
import type { FunctionDeclaration, ObjectDeclaration } from '../../declarations/declarations.ts';
import { typeWord } from './declaring.ts';
import { type TriggerEvent, triggerEvents } from '../../platform/platform.ts';

/** A piece of code with gaps, in the notation of editors: `$1`, `${1:name}`, `$0` for the end (F-CMP-7). */
export interface Snippet {
  label: string;
  text: string;
  /** What raises the event of a subscriber. */
  from?: string;
}

/** Ours, in the layout of C/SIDE. */
export const STATEMENTS: Snippet[] = [
  { label: 'IF … THEN', text: 'IF $1 THEN\n\t$0' },
  { label: 'IF … THEN BEGIN … END', text: 'IF $1 THEN BEGIN\n\t$0\nEND;' },
  { label: 'IF … THEN … ELSE', text: 'IF $1 THEN\n\t$2\nELSE\n\t$0' },
  { label: 'IF FINDSET … REPEAT', text: 'IF ${1:Rec}.FINDSET THEN\n\tREPEAT\n\t\t$0\n\tUNTIL ${1:Rec}.NEXT = 0;' },
  { label: 'CASE … OF', text: 'CASE $1 OF\n\t$2:\n\t\t$0;\nEND;' },
  { label: 'FOR … TO', text: 'FOR ${1:i} := ${2:1} TO $3 DO\n\t$0' },
  { label: 'WHILE … DO', text: 'WHILE $1 DO\n\t$0' },
  { label: 'REPEAT … UNTIL', text: 'REPEAT\n\t$0\nUNTIL $1;' },
  { label: 'WITH … DO BEGIN … END', text: 'WITH $1 DO BEGIN\n\t$0\nEND;' },
  { label: 'BEGIN … END', text: 'BEGIN\n\t$0\nEND;' },
];
/** Signs that mean something in the notation. */
const escaped = (text: string) => text.replace(/[\\$}]/g, '\\$&');
const BODY = 'BEGIN\n\t$0\nEND;\n';
/** Names of the parameters are free (DCL-048). */
const HANDLERS: [attribute: string, signature: string][] = [
  ['MessageHandler', '(Message@1000 : Text[1024])'],
  ['ConfirmHandler', '(Question@1000 : Text[1024];VAR Reply@1001 : Boolean)'],
  ['StrMenuHandler', '(Options@1000 : Text[1024];VAR Choice@1001 : Integer;Instruction@1002 : Text[1024])'],
  ['PageHandler', '(VAR ${2:TestPage}@1000 : TestPage ${3:21})'],
  ['ModalPageHandler', '(VAR ${2:TestPage}@1000 : TestPage ${3:21})'],
  ['ReportHandler', '(VAR ${2:Report}@1000 : Report ${3:206})'],
  ['RequestPageHandler', '(VAR ${2:RequestPage}@1000 : TestRequestPage ${3:206})'],
  ['FilterPageHandler', '(VAR ${2:RecRef}@1000 : RecordRef) : Boolean'],
  ['HyperlinkHandler', '(Message@1000 : Text[1024])'],
  ['SendNotificationHandler', '(VAR TheNotification@1000 : Notification) : Boolean'],
  ['RecallNotificationHandler', '(VAR TheNotification@1000 : Notification) : Boolean'],
  ['SessionSettingsHandler', '(VAR TheSessionSettings@1000 : SessionSettings) : Boolean'],
];
interface Parameter {
  name: string;
  byReference?: boolean;
  type: string;
}
/** C/SIDE numbers parameters and local variables from here (DCL-004). */
const FIRST_NUMBER = 1000;
const signature = (params: Parameter[]) =>
  `(${params.map(({ name, byReference, type }, i) => `${byReference ? 'VAR ' : ''}${asWrittenInCode(name)}@${FIRST_NUMBER + i} : ${type}`).join(';')})`;

/** What can stand between the functions of an object; `number` is free. */
export function* functionSnippets(object: string, number: number): Generator<Snippet> {
  yield { label: 'PROCEDURE', text: `PROCEDURE \${1:Name}@${number}($2);\n${BODY}` };
  yield { label: 'LOCAL PROCEDURE', text: `LOCAL PROCEDURE \${1:Name}@${number}($2);\n${BODY}` };
  yield {
    label: '[Integration]',
    text: `[Integration]\nLOCAL PROCEDURE \${1:OnAfter}@${number}($2);\nBEGIN\nEND;\n$0`,
  };
  if (object !== 'Codeunit') {
    return;
  }
  yield { label: '[TryFunction]', text: `[TryFunction]\nLOCAL PROCEDURE \${1:Name}@${number}($2);\n${BODY}` };
  yield { label: '[Test]', text: `[Test]\nPROCEDURE \${1:Name}@${number}();\n${BODY}` };
  for (const [name, params] of HANDLERS) {
    yield { label: `[${name}]`, text: `[${name}]\nPROCEDURE \${1:${name}}@${number}${params};\n${BODY}` };
  }
  for (const event of triggerEvents()) {
    yield triggerSubscriber(event, number);
  }
}

/** A subscriber to an event that tables or pages raise by themselves (DCL-043). */
function triggerSubscriber({ name, publisher, params }: TriggerEvent, number: number): Snippet {
  const isTable = publisher === 'Table';
  // The first gap is the publisher; on a page the record is another object, with a gap of its own.
  const record = isTable ? 'Record ${1:18}' : 'Record ${3:18}';
  const parameters = signature(
    params.map(({ name, byRef, type = '' }) => ({
      name,
      byReference: byRef,
      type: type === 'Record' ? record : type,
    })),
  );
  return {
    label: `[EventSubscriber] ${name}`,
    from: `every ${publisher.toLowerCase()}`,
    text: `[EventSubscriber(${publisher},\${1:${isTable ? 18 : 21}},${name}${elementGap(name)})]\nLOCAL PROCEDURE \${4:${name}}@${number}${parameters};\n${BODY}`,
  };
}
/** The field or action that some events are about. */
function elementGap(event: string): string {
  if (event.endsWith('ValidateEvent')) {
    return ',${2:Field}';
  }
  return event.endsWith('ActionEvent') ? ',${2:Action}' : '';
}

/** A subscriber with exactly the parameters of its publisher (DCL-041), and the publisher itself where it sends that (DCL-042). */
export function subscriber(publisher: ObjectDeclaration, event: FunctionDeclaration, number: number): Snippet {
  const params: Parameter[] = [...event.parameters];
  if (event.publishes?.sender) {
    params.unshift({ name: 'Sender', byReference: true, type: `${typeWord(publisher)} ${publisher.id}` });
  }
  const name = escaped(asWrittenInCode(event.name));
  return {
    label: `[EventSubscriber] ${event.name}`,
    from: `${publisher.type} ${publisher.id} ${publisher.name}`,
    text: `[EventSubscriber(${publisher.type},${publisher.id},${name})]\nLOCAL PROCEDURE \${1:${name}}@${number}${escaped(signature(params))};\n${BODY}`,
  };
}
