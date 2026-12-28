import { inCode } from './completion.ts';
import type { FunctionDeclaration, ObjectDeclaration } from './declarations.ts';
import { typeWord } from './declaring.ts';
import { triggerEvents } from './platform.ts';

/** A piece of code with gaps, in the notation of editors: `$1`, `${1:name}`, `$0` for the end (F-CMP-7). */
export interface Snippet {
  label: string;
  text: string;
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
const safe = (s: string) => s.replace(/[\\$}]/g, '\\$&');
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
interface Given {
  name: string;
  byReference?: boolean;
  type: string;
}
const signature = (params: Given[]) =>
  `(${params.map((p, i) => `${p.byReference ? 'VAR ' : ''}${inCode(p.name)}@${1000 + i} : ${p.type}`).join(';')})`;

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
  for (const e of triggerEvents()) {
    const element = /ValidateEvent$/.test(e.name) ? ',${2:Field}' : /ActionEvent$/.test(e.name) ? ',${2:Action}' : '';
    const table = e.publisher === 'Table' ? '${1:18}' : '${3:18}';
    const params = signature(
      e.params.map((p) => ({
        name: p.name,
        byReference: p.byRef,
        type: p.type === 'Record' ? `Record ${table}` : (p.type ?? ''),
      })),
    );
    yield {
      label: `[EventSubscriber] ${e.name}`,
      from: `every ${e.publisher.toLowerCase()}`,
      text: `[EventSubscriber(${e.publisher},\${1:${e.publisher === 'Table' ? 18 : 21}},${e.name}${element})]\nLOCAL PROCEDURE \${4:${e.name}}@${number}${params};\n${BODY}`,
    };
  }
}
/** A subscriber with exactly the parameters of its publisher (DCL-041), and the publisher itself where it sends that (DCL-042). */
export function subscriber(publisher: ObjectDeclaration, event: FunctionDeclaration, number: number): Snippet {
  const params: Given[] = event.parameters.map((p) => ({ name: p.name, byReference: p.byReference, type: p.type }));
  if (event.publishes?.sender) {
    params.unshift({ name: 'Sender', byReference: true, type: `${typeWord(publisher)} ${publisher.id}` });
  }
  return {
    label: `[EventSubscriber] ${event.name}`,
    from: `${publisher.type} ${publisher.id} ${publisher.name}`,
    text: `[EventSubscriber(${publisher.type},${publisher.id},${safe(inCode(event.name))})]\nLOCAL PROCEDURE \${1:${safe(inCode(event.name))}}@${number}${safe(signature(params))};\n${BODY}`,
  };
}
