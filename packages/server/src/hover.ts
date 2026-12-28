import {
  type Labelled,
  type Binding,
  type Bound,
  type CalDocument,
  type Meaning,
  type PlatformFunction,
  type Type,
  formulaInWords,
  type ObjectDeclaration,
  OBJECT_KINDS,
  fold,
  members,
  textConstant,
  unproven,
  unquoted,
  inCode as quoted,
} from '@cal/core';

/** What a hover needs to know besides the name. */
export interface About {
  doc: CalDocument;
  /** False while the workspace is being read, or after the user stopped it (Q-PER-5). */
  complete: boolean;
  /** The user says that every object is here (F-WSP-8). */
  whole: boolean;
  /** The object that a type names, if it is known. */
  find(type: Type): ObjectDeclaration | undefined;
}
const MOST_OPTIONS = 40;

/** Names may hold any sign that Markdown takes for its own. */
const plain = (s: string) => s.replace(/[\\`*_{}[\]()<>#+!|~&-]/g, '\\$&').replace(/[\r\n]+/g, ' ');
const code = (...lines: string[]) => `\`\`\`cal\n${lines.join('\n').replaceAll('```', '` ` `')}\n\`\`\``;
const object = (o: { type: string; id: number; name: string }) =>
  `${o.type.toLowerCase()} ${o.id} **${plain(o.name)}**`;

/** The text of a hover, or nothing when there is nothing to say. */
export function hover(b: Binding, about: About): string | undefined {
  const parts = describe(b, about);
  if (!parts) {
    return undefined;
  }
  const why = reason(b);
  if (why && !b.declares) {
    parts.splice(1, 0, why);
  }
  if (b.hides) {
    parts.push(hides(b, /^\s*\(/.test(about.doc.text.slice(b.end, b.end + 20))));
  }
  if (b.unsure) {
    parts.push(
      b.unsure.is === 'unknown' && b.unsure.why === 'rule'
        ? 'Another record around this code has this name too. Whether that one counts here is not proven.'
        : `${missing(b.unsure, about)} It comes first here, so this name could also mean something of it.`,
    );
  }
  if (!about.complete) {
    parts.push('*The workspace has not been read completely, so something may be missing here.*');
  }
  return parts.join('\n\n');
}

/** Why the name means this and not something else (F-HOV-4). */
function reason({ reason: r, meaning: m }: Bound): string | undefined {
  if (m.is === 'unknown' || m.is === 'no member' || m.is === 'word') {
    return undefined;
  }
  if (r === 'with') {
    return 'Found through the `WITH` around it.';
  }
  if (r === 'implicit record') {
    return m.is === 'column' ? undefined : 'Found through the record that needs no name here.';
  }
  if (r === 'argument' && m.is === 'field') {
    return 'This argument is the field itself, not its value: it is looked up in the record before the dot.';
  }
  return undefined;
}
function hides(b: Bound, /** Parentheses follow. */ called: boolean): string {
  const what = short(b.hides!.meaning);
  return unproven(b, called)
    ? `There is also ${what}. We take the one above, but which of the two NAV uses is not proven.`
    : `Hides ${what}.`;
}
function short(m: Meaning): string {
  switch (m.is) {
    case 'variable':
      return `the ${SCOPES[m.variable.scope]} \`${m.variable.name}\``;
    case 'field':
      return `the field \`${m.field.name}\` of ${object(m.table)}`;
    case 'function':
      return `the function \`${m.function.name}\` of ${object(m.object)}`;
    case 'platform function':
      return `the platform function \`${m.function.name}\``;
    case 'column':
    case 'control':
      return `the ${m.is} \`${m.name}\``;
    default:
      return 'something else of this name';
  }
}
const SCOPES = {
  local: 'local variable',
  parameter: 'parameter',
  'return value': 'return value',
  global: 'global variable',
  'data item': 'data item',
  element: 'element',
  system: 'system variable',
};

function describe(b: Binding, about: About): string[] | undefined {
  const { meaning: m } = b;
  switch (m.is) {
    case 'word':
      return undefined;
    case 'variable': {
      const { variable: v } = m;
      const type = v.written ?? written(v.type);
      if (v.constant) {
        return [code(`${quoted(v.name)} : TextConst`), ...texts(about.doc, v)];
      }
      const parts = [code(`${v.byReference ? 'VAR ' : ''}${quoted(v.name)}${type ? ` : ${type}` : ''}`)];
      // A copy or the original: the usual surprise with records (DCL-003).
      parts.push(
        v.scope === 'parameter'
          ? v.byReference
            ? 'Parameter by reference: changes reach the caller.'
            : 'Parameter by value: a copy, so changes are lost for the caller.'
          : v.scope === 'system'
            ? 'Provided by the platform.'
            : `${SCOPES[v.scope][0].toUpperCase()}${SCOPES[v.scope].slice(1)}.`,
      );
      const target = typeText(v.type, about, b);
      if (target) {
        parts.push(target);
      }
      if (v.type.temporary) {
        parts.push('Temporary: its records are only in memory.');
      }
      return parts;
    }
    case 'field': {
      const { field: f, table } = m;
      const type = f.type.trim();
      const parts = [
        code(`${quoted(f.name)} : ${type}`),
        `Field ${f.id} of ${object(table)}${table.at < 0 && !table.packed ? ', a table of the platform' : ''}`,
      ];
      if (f.class && f.class !== 'Normal') {
        parts.push(
          f.class === 'FlowField'
            ? 'FlowField: empty in code until `CALCFIELDS` or `SETAUTOCALCFIELDS` calculates it.'
            : f.class === 'FlowFilter'
              ? 'FlowFilter: holds a filter for FlowFields, never a value.'
              : plain(f.class),
        );
      }
      if (f.formula) {
        parts.push(...formulaInWords('CalcFormula', f.formula).map(plain), code(`CalcFormula=${f.formula}`));
      }
      const relation = f.relation ? formulaInWords('TableRelation', f.relation) : [];
      if (relation.length) {
        parts.push(
          relation.length === 1
            ? `Relates to ${plain(relation[0])}`
            : `Relates to\n${relation.map((r) => `- ${plain(r)}`).join('\n')}`,
        );
      }
      if (f.obsolete || table.obsolete) {
        parts.push(`${f.obsolete ? 'This field' : 'Its table'} is obsolete: ${f.obsolete ?? table.obsolete}.`);
      }
      if (f.captionClass) {
        parts.push('Its caption is made while the program runs (`CaptionClass`).');
      } else if (f.caption && f.caption !== f.name) {
        parts.push(`Caption: ${plain(f.caption)}`);
      }
      if (f.options) {
        parts.push(options(members(f.options)));
      }
      return parts;
    }
    case 'function': {
      const f = m.function;
      const params = f.parameters.map((p) => `${p.byReference ? 'VAR ' : ''}${quoted(p.name)} : ${p.type}`);
      const one = `${f.local ? 'LOCAL ' : ''}PROCEDURE ${quoted(f.name)}(${params.join('; ')})${f.returns ? ` : ${f.returns}` : ''}`;
      const several =
        params.length > 1 && one.length > 90
          ? [
              `${f.local ? 'LOCAL ' : ''}PROCEDURE ${quoted(f.name)}(`,
              ...params.map((p, i) => `  ${p}${i < params.length - 1 ? ';' : ''}`),
              `)${f.returns ? ` : ${f.returns}` : ''}`,
            ]
          : [one];
      return [code(...several), `Function of ${object(m.object)}`];
    }
    case 'platform function':
      return platform(m.function, m.owner);
    case 'option':
      return [
        code(`${m.name.trim() ? quoted(m.name) : '" "'} = ${m.ordinal}`),
        `Option ${m.ordinal}${b.type.options && b.type.options.length > 1 ? `\n\n${options(b.type.options, m.ordinal)}` : ''}`,
      ];
    case 'object': {
      if (!m.object) {
        return [missing({ is: 'unknown', why: 'object', missing: { kind: m.type, id: m.id, object: m.name } }, about)];
      }
      const o = m.object;
      const parts = [code(`${o.type} ${o.id} ${o.name}`)];
      if (o.obsolete) {
        parts.push(`Obsolete: ${o.obsolete}.`);
      }
      if (o.at < 0 && !o.packed) {
        parts.push('A table of the platform. Exports do not contain it.');
      }
      const counts = [
        [o.fields.length, 'field'],
        [o.functions.length, 'function'],
        [o.columns.length, 'column'],
      ] as const;
      const has = counts
        .filter(([n]) => n)
        .map(([n, what]) => `${n} ${what}${n === 1 ? '' : 's'}`)
        .join(', ');
      if (has) {
        parts.push(has);
      }
      return parts;
    }
    case 'trigger event': {
      const params = m.event.params.map((p) => `${p.byRef ? 'VAR ' : ''}${p.name} : ${p.type}`);
      return [
        code(`${m.event.name}(${params.join('; ')})`),
        `Published by every ${m.type.toLowerCase()}, without any source text.`,
      ];
    }
    case 'column':
      return [
        code(quoted(m.name)),
        m.object ? `Column of ${object(m.object)}` : m.label ? 'Label of this report' : 'Column of this report',
      ];
    case 'control':
      return [code(quoted(m.name)), 'Control of this page'];
    case 'unknown':
      return m.why === 'table' || m.why === 'object'
        ? [missing(m, about)]
        : m.why === 'rule'
          ? ['Which record this name belongs to here is not proven, so it is left open.']
          : undefined;
    case 'no member': {
      const name = about.doc.text.slice(b.start, b.end);
      return [
        `\`${unquoted(name).replaceAll('`', "'")}\` is not known here: ${m.of === 'Record' ? 'the table has no field or function of this name.' : m.of ? `a ${m.of} has nothing of this name.` : 'nothing of this name is declared.'}`,
      ];
    }
  }
}

/** Why something cannot be explained: it lies outside, and that is no mistake (F-HOV-7, RES-004, OBJ-081). */
function missing(m: Meaning, { whole, complete }: About): string {
  const t = m.is === 'unknown' ? m.missing : undefined;
  const what =
    !t || (!t.id && !t.object)
      ? undefined
      : `${t.kind === 'Record' ? 'Table' : t.kind} ${t.id ?? `"${plain(t.object!)}"`}`;
  if (!what) {
    return 'What this belongs to is not known, because an object it depends on is not in this workspace.';
  }
  return whole && complete
    ? `${what} does not exist in this workspace.`
    : `${what} is not in this workspace. It may exist in the database.`;
}
function typeText(type: Type, about: About, b: Binding): string | undefined {
  if (!type.id && !type.object) {
    return type.options?.length && type.options.some((o) => o.trim()) && b.meaning.is === 'variable'
      ? options(type.options)
      : undefined;
  }
  const found = about.find(type);
  return found
    ? `${found.type} ${found.id} **${plain(found.name)}**`
    : OBJECT_KINDS[fold(type.kind)]
      ? missing({ is: 'unknown', why: 'object', missing: type }, about)
      : undefined;
}

const written = (t: Type): string =>
  t.kind === 'CurrPage'
    ? 'Page'
    : `${t.temporary ? 'TEMPORARY ' : ''}${t.kind}${t.id !== undefined ? ` ${t.id}` : t.object ? ` "${t.object}"` : ''}`;
const options = (list: string[], chosen = -1) => {
  const from = chosen >= MOST_OPTIONS ? chosen - MOST_OPTIONS + 1 : 0;
  const shown = list.slice(from, from + MOST_OPTIONS);
  return (
    shown
      .map((o, i) => {
        const n = from + i;
        const text = `${n} ${plain(o.trim() || '(blank)')}`;
        return n === chosen ? `**${text}**` : text;
      })
      .join(' · ') + (list.length > from + MOST_OPTIONS ? ' · …' : '')
  );
};
function texts(doc: CalDocument, v: { constant?: Parameters<typeof textConstant>[1] }): string[] {
  const all = textConstant(doc, v.constant!);
  const note = all.find((t) => t.language === '@@@');
  const lines = all.filter((t) => t !== note).map((t) => `${t.language ? `\`${t.language}\` ` : ''}${plain(t.text)}`);
  return [
    ...(lines.length ? [lines.join('  \n')] : ['Has no text.']),
    ...(note ? [`Note for translators: ${plain(note.text)}`] : []),
  ];
}
function platform(f: PlatformFunction, owner: string): string[] {
  const lines = f.signatures.slice(0, 4).map((s) => {
    let optional = 0;
    const params = s.params.map((p, i) => {
      const one = `${p.optional ? '[' : ''}${i ? ', ' : ''}${p.byRef ? 'VAR ' : ''}${p.name}${p.type && p.type !== 'Any' ? ` : ${p.type}` : ''}${p.repeats ? ', …' : ''}`;
      if (p.optional) {
        optional++;
      }
      return one;
    });
    return `${s.returns ? (s.returns.optional ? '[Ok := ] ' : '') : ''}${f.form === 'static' ? `${f.owners[0]}.` : f.form === 'method' && owner ? `${owner}.` : ''}${f.name}(${params.join('')}${']'.repeat(optional)})${s.returns?.type ? ` : ${s.returns.type}` : ''}`;
  });
  const parts = [code(...lines)];
  if (f.description) {
    parts.push(plain(f.description));
  }
  if (f.stops) {
    parts.push(
      'If you do not use its result, a failure stops the code with an error. If you use it, the code goes on.',
    );
  }
  if (f.undocumented) {
    parts.push('Known to C/SIDE, but Microsoft does not describe it.');
  }
  if (f.docs) {
    parts.push(`[Microsoft's documentation](${f.docs})`);
  }
  return parts;
}

/** Properties, triggers and attributes: what they are for and what they take (F-HOV-6). */
export function labelHover(l: Labelled): string {
  const link = (docs?: string) => (docs ? [`[Microsoft's documentation](${docs})`] : []);
  if (l.is === 'attribute') {
    return [code(`[${l.name}]`), l.text].join('\n\n');
  }
  if (l.is === 'trigger') {
    return [
      code(
        l.trigger.params?.length
          ? `${l.name}(${l.trigger.params.map((p) => `${p.byRef ? 'VAR ' : ''}${p.name}${p.type ? ` : ${p.type}` : ''}`).join('; ')})`
          : l.name,
      ),
      'Trigger: the platform calls it.',
      ...link(l.trigger.docs),
    ].join('\n\n');
  }
  return propertyText(l.property, l.values);
}
export function propertyText(p: { name: string; description?: string; docs?: string }, values: string[]): string {
  const shown = values
    .slice(0, MOST_OPTIONS)
    .map((v) => `\`${v}\``)
    .join(' · ');
  return [
    code(p.name),
    ...(p.description ? [plain(p.description)] : []),
    ...(shown ? [`Values: ${shown}${values.length > MOST_OPTIONS ? ' · …' : ''}`] : []),
    ...(p.docs ? [`[Microsoft's documentation](${p.docs})`] : []),
  ].join('\n\n');
}
